using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence.Repositories;

namespace RenoTrack.Infrastructure.Tests.Persistence;

/// <summary>
/// <c>InvoiceRepository</c> against real LocalDB (D40). The point of interest is CLAUDE.md §4's
/// "a repository returns the full aggregate": <c>GetByIdAsync</c> must eagerly load
/// <c>Payments</c>, and a mutation made on a loaded Invoice must persist through
/// <c>SaveChangesAsync</c> alone — there is no <c>UpdateAsync</c> anywhere in this project, so
/// <c>SendInvoiceCommand</c> depends entirely on the change tracker.
/// </summary>
[Collection("Infrastructure Database")]
public sealed class InvoiceRepositoryTests(RenoTrackDbContextFixture fixture)
{
    private async Task<(int ProjectId, int AdminId)> SeedProjectAsync()
    {
        var lead = Lead.Create("M. Klein", "0176 1234567", "m.klein@example.com", LeadSource.Phone);
        var user = new ApplicationUser { Name = "Test Admin" };

        await using var context = fixture.CreateContext();
        context.Leads.Add(lead);
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var customer = Customer.Create(lead.Id, "M. Klein", "m.klein@example.com", "0176 1234567");
        var angebot = Angebot.Create(lead.Id, null, $"ANG-{Guid.NewGuid():N}"[..18], user.Id);
        context.Customers.Add(customer);
        context.Angebote.Add(angebot);
        await context.SaveChangesAsync();

        var project = Project.Create(customer.Id, angebot.Id, Money.FromExact(AgreedTotal));
        context.Projects.Add(project);
        await context.SaveChangesAsync();

        return (project.Id, user.Id);
    }

    private static Invoice NewInvoice(int projectId, decimal gross = 8_000.00m) => TestInvoices.AtStandardRate(
        projectId,
        $"RE-{Guid.NewGuid():N}"[..17],
        DateTime.UtcNow.AddDays(14),
        gross);

    /// <summary>The agreed total <see cref="SeedProjectAsync"/> gives every Project.</summary>
    private const decimal AgreedTotal = 25_673.36m;

    [Fact]
    public async Task GetByIdAsync_ReturnsThePersistedInvoice()
    {
        var (projectId, _) = await SeedProjectAsync();
        var invoice = NewInvoice(projectId);

        await using (var writeContext = fixture.CreateContext())
        {
            writeContext.Invoices.Add(invoice);
            await writeContext.SaveChangesAsync();
        }

        await using var readContext = fixture.CreateContext();
        var loaded = await new InvoiceRepository(readContext).GetByIdAsync(invoice.Id, CancellationToken.None);

        Assert.NotNull(loaded);
        Assert.Equal(invoice.InvoiceNumber, loaded.InvoiceNumber);
        Assert.Equal(Money.FromExact(8_000.00m), loaded.GrossAmount);
    }

    [Fact]
    public async Task GetByIdAsync_ReturnsNullForAnUnknownId()
    {
        await using var context = fixture.CreateContext();

        Assert.Null(await new InvoiceRepository(context).GetByIdAsync(999_999_999, CancellationToken.None));
    }

    /// <summary>
    /// CLAUDE.md §4: there is no partial-load contract for an aggregate root. Nothing in Slice 4
    /// reads a Payment, but the contract is the contract — and Slice 5's mark-paid will depend on it.
    /// </summary>
    [Fact]
    public async Task GetByIdAsync_EagerlyLoadsPayments()
    {
        var (projectId, adminId) = await SeedProjectAsync();
        var invoice = NewInvoice(projectId);
        invoice.Send("invoices/1/archived.pdf");
        invoice.MarkPaid(PaymentMethod.BankTransfer, DateTime.UtcNow, adminId);

        await using (var writeContext = fixture.CreateContext())
        {
            writeContext.Invoices.Add(invoice);
            await writeContext.SaveChangesAsync();
        }

        await using var readContext = fixture.CreateContext();
        var loaded = await new InvoiceRepository(readContext).GetByIdAsync(invoice.Id, CancellationToken.None);

        var payment = Assert.Single(loaded!.Payments);
        Assert.Equal(Money.FromExact(8_000.00m), payment.Amount);
    }

    /// <summary>
    /// <c>Send()</c> on an Invoice loaded through this repository persists through
    /// <c>SaveChangesAsync</c> alone — the tracked result is what makes `SendInvoiceCommandHandler`
    /// work without an <c>UpdateAsync</c> that does not exist.
    /// </summary>
    [Fact]
    public async Task AMutationOnALoadedInvoicePersistsViaSaveChangesAlone()
    {
        var (projectId, _) = await SeedProjectAsync();
        var invoice = NewInvoice(projectId);

        await using (var writeContext = fixture.CreateContext())
        {
            writeContext.Invoices.Add(invoice);
            await writeContext.SaveChangesAsync();
        }

        await using (var mutateContext = fixture.CreateContext())
        {
            var loaded = await new InvoiceRepository(mutateContext).GetByIdAsync(invoice.Id, CancellationToken.None);
            loaded!.Send("invoices/1/archived.pdf");
            await mutateContext.SaveChangesAsync();
        }

        await using var readContext = fixture.CreateContext();
        var reloaded = await new InvoiceRepository(readContext).GetByIdAsync(invoice.Id, CancellationToken.None);

        Assert.Equal(InvoiceStatus.Sent, reloaded!.Status);
    }

    /// <summary>
    /// <c>AddAsync</c> never commits — that stays exclusively <c>IUnitOfWork</c>'s job, the same
    /// contract every other repository in this project holds.
    /// </summary>
    [Fact]
    public async Task AddAsync_DoesNotCommit()
    {
        var (projectId, _) = await SeedProjectAsync();

        await using (var context = fixture.CreateContext())
        {
            await new InvoiceRepository(context).AddAsync(NewInvoice(projectId), CancellationToken.None);
        }

        await using var readContext = fixture.CreateContext();
        Assert.Empty(readContext.Invoices.Where(i => i.ProjectId == projectId));
    }

    // ---- The completion blocking predicate (Phase 8 Slice 6) ----------------

    private async Task AddInvoiceAsync(int projectId, InvoiceStatus status, int adminId, decimal gross = 8_000.00m)
    {
        var invoice = NewInvoice(projectId, gross);

        switch (status)
        {
            case InvoiceStatus.Draft:
                break;
            case InvoiceStatus.Sent:
                invoice.Send("invoices/1/archived.pdf");
                break;
            case InvoiceStatus.Overdue:
                invoice.Send("invoices/1/archived.pdf");
                invoice.MarkOverdue(invoice.DueDate.AddDays(1));
                break;
            case InvoiceStatus.Paid:
                invoice.Send("invoices/1/archived.pdf");
                invoice.MarkPaid(PaymentMethod.BankTransfer, DateTime.UtcNow, adminId);
                break;
            case InvoiceStatus.Void:
                invoice.Void("Superseded.");
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(status));
        }

        await using var context = fixture.CreateContext();
        context.Invoices.Add(invoice);
        await context.SaveChangesAsync();
    }

    private async Task<bool> IsBlockedAsync(int projectId)
    {
        await using var context = fixture.CreateContext();
        return await new InvoiceRepository(context)
            .HasCompletionBlockingInvoicesForProjectAsync(projectId, CancellationToken.None);
    }

    /// <summary>
    /// I-2's clause, proved against real rows: "all Invoices are Paid or Void" is vacuously true
    /// over an empty set, so without this the never-invoiced Project would report itself settled.
    /// </summary>
    [Fact]
    public async Task AProjectWithNoInvoicesIsBlocked()
    {
        var (projectId, _) = await SeedProjectAsync();

        Assert.True(await IsBlockedAsync(projectId));
    }

    [Theory]
    [InlineData(InvoiceStatus.Draft)]
    [InlineData(InvoiceStatus.Sent)]
    [InlineData(InvoiceStatus.Overdue)]
    public async Task AnUnsettledInvoiceBlocks(InvoiceStatus status)
    {
        var (projectId, adminId) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, status, adminId);

        Assert.True(await IsBlockedAsync(projectId));
    }

    [Fact]
    public async Task APaidInvoiceForTheWholeTotalDoesNotBlock()
    {
        var (projectId, adminId) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, InvoiceStatus.Paid, adminId, AgreedTotal);

        Assert.False(await IsBlockedAsync(projectId));
    }

    /// <summary>A Void beside the full paid total changes nothing: voided invoices leave the math.</summary>
    [Fact]
    public async Task AVoidInvoiceBesideAFullyPaidTotalDoesNotBlock()
    {
        var (projectId, adminId) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, InvoiceStatus.Paid, adminId, AgreedTotal);
        await AddInvoiceAsync(projectId, InvoiceStatus.Void, adminId);

        Assert.False(await IsBlockedAsync(projectId));
    }

    /// <summary>
    /// Every invoice settled, but part of the agreed total never invoiced: still blocked, so a stray
    /// click cannot close a Project with money left unbilled.
    /// </summary>
    [Fact]
    public async Task MoneyLeftToInvoiceBlocksEvenWhenEveryInvoiceIsSettled()
    {
        var (projectId, adminId) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, InvoiceStatus.Paid, adminId);
        await AddInvoiceAsync(projectId, InvoiceStatus.Void, adminId, AgreedTotal - 8_000.00m);

        Assert.True(await IsBlockedAsync(projectId));
    }

    /// <summary>Over-invoicing (a negative remaining) is BR-3's warning, never a block.</summary>
    [Fact]
    public async Task InvoicingMoreThanTheAgreedTotalDoesNotBlock()
    {
        var (projectId, adminId) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, InvoiceStatus.Paid, adminId, AgreedTotal + 100.00m);

        Assert.False(await IsBlockedAsync(projectId));
    }

    /// <summary>One unsettled Invoice among many settled ones is still a block.</summary>
    [Fact]
    public async Task OneUnsettledInvoiceAmongSettledOnesStillBlocks()
    {
        var (projectId, adminId) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, InvoiceStatus.Paid, adminId);
        await AddInvoiceAsync(projectId, InvoiceStatus.Void, adminId);
        await AddInvoiceAsync(projectId, InvoiceStatus.Draft, adminId);

        Assert.True(await IsBlockedAsync(projectId));
    }

    /// <summary>
    /// The predicate is per Project. A neighbouring Project's unsettled Invoice must not block this
    /// one — the <c>WHERE</c> is what makes that true, and it is exactly what a missing filter
    /// would break.
    /// </summary>
    [Fact]
    public async Task AnotherProjectsUnsettledInvoiceDoesNotBlockThisOne()
    {
        var (mine, adminId) = await SeedProjectAsync();
        var (theirs, _) = await SeedProjectAsync();
        await AddInvoiceAsync(mine, InvoiceStatus.Paid, adminId, AgreedTotal);
        await AddInvoiceAsync(theirs, InvoiceStatus.Draft, adminId);

        Assert.False(await IsBlockedAsync(mine));
        Assert.True(await IsBlockedAsync(theirs));
    }
}
