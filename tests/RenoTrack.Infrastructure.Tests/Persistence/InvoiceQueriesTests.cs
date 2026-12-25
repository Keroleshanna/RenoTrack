using RenoTrack.Application.Invoices.Dtos;
using RenoTrack.Application.Invoices;
using RenoTrack.Application.Common;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence.Queries;

namespace RenoTrack.Infrastructure.Tests.Persistence;

/// <summary>
/// Proves the Phase 10 Invoice reads against real LocalDB.
/// </summary>
/// <remarks>
/// <para>
/// <b>This class exists because the receivables query is the riskiest SQL in the codebase.</b> It is
/// a set of conditional <c>SUM</c>/<c>COUNT</c> aggregates composed over a filtered sub-query inside
/// a <c>GroupBy</c> projection, and every amount goes through <c>MoneyConverter</c>. Whether EF Core
/// can translate that at all is a question only a real database answers — the InMemory provider
/// would happily evaluate the whole thing in C# and prove nothing (D40).
/// </para>
/// <para>
/// Every test seeds its own Project, so the shared database's other rows cannot affect a per-project
/// assertion. The whole-book receivables figures are asserted as <em>deltas</em> around the test's
/// own rows for the same reason.
/// </para>
/// </remarks>
[Collection("Infrastructure Database")]
public sealed class InvoiceQueriesTests(RenoTrackDbContextFixture fixture)
{
    private static string NextNumber() => $"RE-Q-{Guid.NewGuid():N}"[..17];

    private async Task<int> SeedAdminAsync()
    {
        var user = new ApplicationUser { Name = "Receivables Admin" };
        await using var context = fixture.CreateContext();
        context.Users.Add(user);
        await context.SaveChangesAsync();
        return user.Id;
    }

    /// <summary>Seeds Lead → Customer → Angebot → Project, the chain an Invoice hangs from.</summary>
    private async Task<(int ProjectId, string CustomerName)> SeedProjectAsync()
    {
        var inspectorId = await SeedAdminAsync();
        var customerName = $"Kunde {Guid.NewGuid():N}"[..14];

        await using var context = fixture.CreateContext();

        var lead = Lead.Create("Rechnungstest", "0221 000", "invoice@example.de", LeadSource.Website);
        context.Leads.Add(lead);
        await context.SaveChangesAsync();

        var customer = Customer.Create(lead.Id, customerName, "invoice@example.de", "0221 000");
        context.Customers.Add(customer);

        var angebot = Angebot.Create(lead.Id, null, NextNumber(), inspectorId);
        context.Angebote.Add(angebot);
        await context.SaveChangesAsync();

        var project = Project.Create(customer.Id, angebot.Id, Money.FromExact(100_000m));
        context.Projects.Add(project);
        await context.SaveChangesAsync();

        return (project.Id, customerName);
    }

    private async Task<Invoice> AddInvoiceAsync(
        int projectId,
        decimal gross,
        DateTime dueDate,
        Action<Invoice>? transition = null)
    {
        await using var context = fixture.CreateContext();

        var invoice = TestInvoices.AtStandardRate(projectId, NextNumber(), dueDate, gross);
        transition?.Invoke(invoice);

        context.Invoices.Add(invoice);
        await context.SaveChangesAsync();
        return invoice;
    }

    // ---- The list --------------------------------------------------------------------------------

    /// <summary>
    /// The join to Project → Customer has to survive translation, and the customer's name has to
    /// arrive — that name is the whole reason this DTO exists rather than reusing <c>InvoiceDto</c>.
    /// </summary>
    [Fact]
    public async Task Projects_the_customer_name_through_two_joins()
    {
        var (projectId, customerName) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, 1_190m, DateTime.UtcNow.Date.AddDays(14));

        await using var context = fixture.CreateContext();
        var result = await new InvoiceQueries(context)
            .GetPagedAsync(null, projectId, null, false, null, Today, 1, 25, default);

        var row = Assert.Single(result.Items);
        Assert.Equal(customerName, row.CustomerName);
        Assert.Equal(1_190m, row.GrossAmount);
        Assert.Equal(projectId, row.ProjectId);
    }

    /// <summary>
    /// <c>PaidAt</c> has no column — it is the latest <c>Payment</c>'s date. If that projection ever
    /// stops translating, this is where it surfaces.
    /// </summary>
    [Fact]
    public async Task Derives_the_paid_date_from_the_payment_child()
    {
        var (projectId, _) = await SeedProjectAsync();
        var adminId = await SeedAdminAsync();
        var paidAt = DateTime.UtcNow.Date.AddDays(-3);

        await AddInvoiceAsync(projectId, 2_380m, DateTime.UtcNow.Date.AddDays(7), invoice =>
        {
            invoice.Send("invoices/1/archived.pdf");
            invoice.MarkPaid(PaymentMethod.BankTransfer, paidAt, adminId);
        });

        await using var context = fixture.CreateContext();
        var result = await new InvoiceQueries(context)
            .GetPagedAsync(null, projectId, null, false, null, Today, 1, 25, default);

        var row = Assert.Single(result.Items);
        Assert.Equal(InvoiceStatus.Paid, row.Status);
        Assert.Equal(paidAt, row.PaidAt);
    }

    /// <summary>An unpaid invoice has no payment row, so the date must be null rather than default.</summary>
    [Fact]
    public async Task Leaves_the_paid_date_null_while_nothing_has_been_paid()
    {
        var (projectId, _) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, 500m, DateTime.UtcNow.Date.AddDays(30));

        await using var context = fixture.CreateContext();
        var result = await new InvoiceQueries(context)
            .GetPagedAsync(null, projectId, null, false, null, Today, 1, 25, default);

        Assert.Null(Assert.Single(result.Items).PaidAt);
    }

    [Fact]
    public async Task Orders_by_due_date_so_the_most_overdue_money_leads()
    {
        var (projectId, _) = await SeedProjectAsync();
        var today = DateTime.UtcNow.Date;

        await AddInvoiceAsync(projectId, 100m, today.AddDays(30));
        await AddInvoiceAsync(projectId, 200m, today.AddDays(-10));
        await AddInvoiceAsync(projectId, 300m, today.AddDays(5));

        await using var context = fixture.CreateContext();
        var result = await new InvoiceQueries(context)
            .GetPagedAsync(null, projectId, null, false, null, Today, 1, 25, default);

        Assert.Equal([200m, 300m, 100m], result.Items.Select(i => i.GrossAmount));
    }

    [Fact]
    public async Task Filters_by_status_and_by_due_date()
    {
        var (projectId, _) = await SeedProjectAsync();
        var today = DateTime.UtcNow.Date;

        await AddInvoiceAsync(projectId, 100m, today.AddDays(-5), invoice => invoice.Send("invoices/1/archived.pdf"));
        await AddInvoiceAsync(projectId, 200m, today.AddDays(60));

        await using var context = fixture.CreateContext();
        var queries = new InvoiceQueries(context);

        var sent = await queries.GetPagedAsync(InvoiceStatus.Sent, projectId, null, false, null, Today, 1, 25, default);
        Assert.Equal(100m, Assert.Single(sent.Items).GrossAmount);

        var dueSoon = await queries.GetPagedAsync(null, projectId, today, false, null, Today, 1, 25, default);
        Assert.Equal(100m, Assert.Single(dueSoon.Items).GrossAmount);
    }

    /// <summary>TotalCount describes the filtered set, not the page — the client pages on it.</summary>
    [Fact]
    public async Task Counts_the_whole_filtered_set_rather_than_the_page()
    {
        var (projectId, _) = await SeedProjectAsync();
        var today = DateTime.UtcNow.Date;

        for (var i = 0; i < 3; i++)
        {
            await AddInvoiceAsync(projectId, 100m + i, today.AddDays(i));
        }

        await using var context = fixture.CreateContext();
        var page = await new InvoiceQueries(context)
            .GetPagedAsync(null, projectId, null, false, null, Today, 1, 2, default);

        Assert.Equal(2, page.Items.Count);
        Assert.Equal(3, page.TotalCount);
    }

    // ---- Receivables -----------------------------------------------------------------------------

    private static DateTime Today => DateTime.UtcNow.Date;

    private static ReceivablesPeriod Period(DateTime today) =>
        ReceivablesPeriod.For(DateOnly.FromDateTime(today), InvoiceCalendar.ForEuropeBerlin());

    private async Task<ReceivablesSummaryDto> ReceivablesAsync(DateTime? today = null)
    {
        await using var context = fixture.CreateContext();
        return await new InvoiceQueries(context).GetReceivablesAsync(Period(today ?? Today), default);
    }

    /// <summary>
    /// The whole point of this class. Asserted as deltas, because the figures are company-wide and
    /// the database is shared across the collection.
    /// </summary>
    [Fact]
    public async Task Aggregates_paid_open_and_overdue_across_the_invoice_book()
    {
        var adminId = await SeedAdminAsync();
        var baseline = await ReceivablesAsync();
        var (projectId, _) = await SeedProjectAsync();

        // Paid: issued and paid, never open.
        await AddInvoiceAsync(projectId, 1_000m, Today.AddDays(-20), invoice =>
        {
            invoice.Send("invoices/1/archived.pdf");
            invoice.MarkPaid(PaymentMethod.BankTransfer, Today, adminId);
        });

        // Sent and past due: issued, open AND overdue.
        await AddInvoiceAsync(projectId, 400m, Today.AddDays(-1), invoice => invoice.Send("invoices/1/archived.pdf"));

        // Sent but not yet due: issued and open, never overdue. Due today is not overdue either.
        await AddInvoiceAsync(projectId, 250m, Today, invoice => invoice.Send("invoices/1/archived.pdf"));

        var actual = await ReceivablesAsync();

        Assert.Equal(1_650m, actual.IssuedGross - baseline.IssuedGross);
        Assert.Equal(3, actual.IssuedCount - baseline.IssuedCount);
        Assert.Equal(1_000m, actual.PaidGross - baseline.PaidGross);
        Assert.Equal(650m, actual.OpenGross - baseline.OpenGross);
        Assert.Equal(2, actual.OpenCount - baseline.OpenCount);
        Assert.Equal(400m, actual.OverdueGross - baseline.OverdueGross);
        Assert.Equal(1, actual.OverdueCount - baseline.OverdueCount);
    }

    /// <summary>
    /// C3: a draft nobody sent was counted as money customers owe, and as overdue once its date passed.
    /// </summary>
    [Fact]
    public async Task A_draft_is_never_owed_and_never_overdue()
    {
        var baseline = await ReceivablesAsync();
        var (projectId, _) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, 5_000m, Today.AddDays(-30));

        var actual = await ReceivablesAsync();

        Assert.Equal(5_000m, actual.DraftGross - baseline.DraftGross);
        Assert.Equal(1, actual.DraftCount - baseline.DraftCount);
        Assert.Equal(baseline.OpenGross, actual.OpenGross);
        Assert.Equal(baseline.OverdueGross, actual.OverdueGross);
        Assert.Equal(baseline.IssuedGross, actual.IssuedGross);

        await using var context = fixture.CreateContext();
        var overdue = await new InvoiceQueries(context)
            .GetPagedAsync(null, projectId, null, true, null, Today, 1, 25, default);
        Assert.Empty(overdue.Items);
    }

    /// <summary>
    /// BR-9 keeps a voided invoice for its number, not as money owed. Counting one as outstanding
    /// would invent a receivable the company has explicitly cancelled.
    /// </summary>
    [Fact]
    public async Task Excludes_voided_invoices_from_every_figure_but_their_own()
    {
        var baseline = await ReceivablesAsync();
        var (projectId, _) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, 900m, Today.AddDays(-30), invoice =>
        {
            invoice.Send("invoices/1/archived.pdf");
            invoice.Void("Doppelt erfasst");
        });

        var actual = await ReceivablesAsync();

        Assert.Equal(baseline with { VoidedGross = baseline.VoidedGross + 900m }, actual);
    }

    /// <summary>The yearly figures belong to one year; money still owed does not stop being owed on 1 January.</summary>
    [Fact]
    public async Task The_year_bounds_what_was_issued_and_paid_but_not_what_is_owed()
    {
        var nextYear = Today.AddYears(1);
        var baseline = await ReceivablesAsync(nextYear);
        var (projectId, _) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, 750m, Today.AddDays(5), invoice => invoice.Send("invoices/1/archived.pdf"));

        var actual = await ReceivablesAsync(nextYear);

        Assert.Equal(nextYear.Year, actual.Year);
        Assert.Equal(baseline.IssuedGross, actual.IssuedGross);
        Assert.Equal(750m, actual.OpenGross - baseline.OpenGross);
        Assert.Equal(750m, actual.OverdueGross - baseline.OverdueGross);
    }

    // ---- Overdue, search and export ----------------------------------------------------------------

    [Fact]
    public async Task The_overdue_filter_and_the_overdue_flag_agree()
    {
        var (projectId, _) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, 100m, Today.AddDays(-1), invoice => invoice.Send("invoices/1/archived.pdf"));
        await AddInvoiceAsync(projectId, 200m, Today, invoice => invoice.Send("invoices/1/archived.pdf"));

        await using var context = fixture.CreateContext();
        var queries = new InvoiceQueries(context);
        var all = await queries.GetPagedAsync(null, projectId, null, false, null, Today, 1, 25, default);
        var overdue = await queries.GetPagedAsync(null, projectId, null, true, null, Today, 1, 25, default);

        Assert.Equal([true, false], all.Items.Select(i => i.IsOverdue));
        Assert.Equal(100m, Assert.Single(overdue.Items).GrossAmount);
    }

    [Fact]
    public async Task Finds_an_invoice_by_number_or_customer_and_takes_wildcards_literally()
    {
        var (projectId, customerName) = await SeedProjectAsync();
        var invoice = await AddInvoiceAsync(projectId, 100m, Today);

        await using var context = fixture.CreateContext();
        var queries = new InvoiceQueries(context);

        Task<PagedResult<InvoiceListItemDto>> Search(string term) =>
            queries.GetPagedAsync(null, projectId, null, false, term, Today, 1, 25, default);

        Assert.Single((await Search(invoice.InvoiceNumber)).Items);
        Assert.Single((await Search($"  {customerName} ")).Items);
        Assert.Empty((await Search("%")).Items);
        Assert.Empty((await Search("_")).Items);
    }

    [Fact]
    public async Task The_export_lists_issued_and_voided_invoices_but_no_drafts()
    {
        var (projectId, _) = await SeedProjectAsync();
        await AddInvoiceAsync(projectId, 1m, Today);
        var sent = await AddInvoiceAsync(projectId, 2m, Today, i => i.Send("invoices/1/archived.pdf"));
        var voided = await AddInvoiceAsync(projectId, 3m, Today, i => i.Void("Test"));

        await using var context = fixture.CreateContext();
        var rows = await new InvoiceQueries(context)
            .GetIssuedBetweenAsync(DateTime.UtcNow.AddMinutes(-5), DateTime.UtcNow.AddMinutes(5), Today, default);

        Assert.Equal([sent.Id, voided.Id], rows.Where(r => r.ProjectId == projectId).Select(r => r.Id));
    }
}
