using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;
using RenoTrack.Infrastructure.FileStorage;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.Persistence.Entities;
using RenoTrack.Infrastructure.Retention;
using RenoTrack.Infrastructure.Tests.Persistence;

namespace RenoTrack.Infrastructure.Tests.Retention;

/// <summary>
/// BR-17 (<b>D165</b>) on a real database and a real folder: what goes, what stays, and that nothing is
/// half done. Every enquiry here is closed now, and the clock is what moves.
/// </summary>
[Collection("Infrastructure Database")]
public sealed class LeadErasureServiceTests(RenoTrackDbContextFixture fixture) : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), $"renotrack-erasure-{Guid.NewGuid():N}");

    public void Dispose()
    {
        if (Directory.Exists(_root))
        {
            Directory.Delete(_root, recursive: true);
        }
    }

    [Fact]
    public async Task A_rejected_enquiry_is_erased_with_everything_that_hangs_on_it()
    {
        var seeded = await SeedWithAngebotAsync(LeadStatus.Lost);

        await RunAsync(AfterOneMonth);

        await using var context = fixture.CreateContext();
        Assert.False(await context.Leads.AnyAsync(l => l.Id == seeded.LeadId));
        Assert.False(await context.Inspections.AnyAsync(i => i.LeadId == seeded.LeadId));
        Assert.False(await context.LeadNotebooks.AnyAsync(n => n.LeadId == seeded.LeadId));
        Assert.False(await context.Angebote.AnyAsync(a => a.LeadId == seeded.LeadId));
        Assert.False(await context.AngebotReviewComments.AnyAsync(c => c.AngebotId == seeded.AngebotId));
        Assert.False(await context.TokenLinks.AnyAsync(
            t => t.EntityType == TokenLinkEntityType.Angebot && t.EntityId == seeded.AngebotId));
        Assert.False(await context.NotificationDeliveries.AnyAsync(
            d => (d.EntityType == nameof(Lead) && d.EntityId == seeded.LeadId)
                || (d.EntityType == nameof(Angebot) && d.EntityId == seeded.AngebotId)));
        Assert.False(await context.AuditLogs.AnyAsync(
            a => a.EntityType == nameof(Angebot) && a.EntityId == seeded.AngebotId));
        Assert.Empty(StoredFiles());

        var trace = await context.AuditLogs.SingleAsync(a => a.EntityType == nameof(Lead) && a.EntityId == seeded.LeadId);
        Assert.Equal(AuditAction.LeadErased, trace.Action);
        Assert.Null(trace.PerformedByUserId);
        Assert.Null(trace.Details);
    }

    /// <summary>The Catalog belongs to the company. An entry saved from the erased quote loses only its origin.</summary>
    [Fact]
    public async Task A_Catalog_entry_saved_from_the_quote_stays()
    {
        var seeded = await SeedWithAngebotAsync(LeadStatus.Lost);
        var entry = CatalogItem.Create("Wände streichen", ItemUnit.FromCode("m²"), Money.FromExact(10m), null, seeded.ItemId);
        await using (var context = fixture.CreateContext())
        {
            context.CatalogItems.Add(entry);
            await context.SaveChangesAsync();
        }

        await RunAsync(AfterOneMonth);

        await using var read = fixture.CreateContext();
        Assert.False(await read.Leads.AnyAsync(l => l.Id == seeded.LeadId));
        Assert.Null((await read.CatalogItems.SingleAsync(c => c.Id == entry.Id)).CreatedFromAngebotItemId);
    }

    [Fact]
    public async Task Nothing_is_erased_before_the_month_is_over()
    {
        var seeded = await SeedWithAngebotAsync(LeadStatus.Lost);

        await RunAsync(DateTime.UtcNow.AddMonths(1).AddMinutes(-5));

        await AssertUntouchedAsync(seeded);
    }

    /// <summary>Ten years later: an open enquiry and a customer's one are never due.</summary>
    [Theory]
    [InlineData(LeadStatus.AngebotInProgress)]
    [InlineData(LeadStatus.AngebotSent)]
    [InlineData(LeadStatus.Won)]
    public async Task An_open_or_won_enquiry_is_never_erased(LeadStatus status)
    {
        var seeded = await SeedWithAngebotAsync(status);

        await RunAsync(DateTime.UtcNow.AddYears(10));

        await AssertUntouchedAsync(seeded);
    }

    [Fact]
    public async Task A_disqualified_enquiry_is_erased_and_another_one_is_not()
    {
        var disqualified = Lead.Create("Spam", "0", "spam@example.invalid", LeadSource.Website);
        disqualified.Disqualify(LeadDisqualificationReason.SpamOrInvalid, DateTime.UtcNow);
        var open = Lead.Create("Neu", "0", "neu@example.invalid", LeadSource.Website);
        await using (var context = fixture.CreateContext())
        {
            context.AddRange(disqualified, open);
            await context.SaveChangesAsync();
        }

        await RunAsync(AfterOneMonth);

        await using var read = fixture.CreateContext();
        Assert.False(await read.Leads.AnyAsync(l => l.Id == disqualified.Id));
        Assert.True(await read.Leads.AnyAsync(l => l.Id == open.Id));
    }

    /// <summary>Unreachable through the application. If it ever happens, the foreign key is the last guard.</summary>
    [Fact]
    public async Task A_closed_enquiry_that_has_a_Customer_after_all_stays_whole()
    {
        var seeded = await SeedWithAngebotAsync(LeadStatus.Lost);
        await using (var context = fixture.CreateContext())
        {
            context.Customers.Add(Customer.Create(seeded.LeadId, "Kunde", null, "0176 1"));
            await context.SaveChangesAsync();
        }

        await RunAsync(AfterOneMonth);

        await AssertUntouchedAsync(seeded);
        await using var cleanup = fixture.CreateContext();
        await cleanup.Customers.Where(c => c.LeadId == seeded.LeadId).ExecuteDeleteAsync();
    }

    [Fact]
    public async Task A_file_that_cannot_be_deleted_keeps_the_rows_and_the_next_run_finishes()
    {
        var seeded = await SeedWithAngebotAsync(LeadStatus.Lost);

        await RunAsync(AfterOneMonth, new RefusingFiles(Files()));
        await AssertUntouchedAsync(seeded);

        await RunAsync(AfterOneMonth);
        await using var context = fixture.CreateContext();
        Assert.False(await context.Leads.AnyAsync(l => l.Id == seeded.LeadId));
        Assert.Empty(StoredFiles());
    }

    /// <summary>
    /// The enquiry is revived while it is being erased: the Admin's transaction has written the Lead and not
    /// yet committed. The erasure has to wait for it, and then leave the enquiry and its photos alone.
    /// </summary>
    [Theory]
    [InlineData("ON")]
    [InlineData("OFF")]
    public async Task An_enquiry_that_is_being_revived_keeps_everything(string snapshot)
    {
        await SetSnapshotAsync(snapshot);
        try
        {
            var seeded = await SeedWithAngebotAsync(LeadStatus.Lost);

            await using var revising = fixture.CreateContext();
            await using var transaction = await revising.Database.BeginTransactionAsync();
            (await revising.Leads.SingleAsync(l => l.Id == seeded.LeadId)).ReopenForRevisedAngebot();
            await revising.SaveChangesAsync();

            var run = RunAsync(AfterOneMonth);
            Assert.NotSame(run, await Task.WhenAny(run, Task.Delay(TimeSpan.FromSeconds(1))));

            await transaction.CommitAsync();
            await run;

            await AssertUntouchedAsync(seeded);
        }
        finally
        {
            await SetSnapshotAsync("ON");
        }
    }

    // ---- Helpers --------------------------------------------------------------------------------

    private static DateTime AfterOneMonth => DateTime.UtcNow.AddMonths(1).AddMinutes(5);

    private sealed record Seeded(int LeadId, int AngebotId, int ItemId);

    private LocalDiskFileStorage Files() => new(new FileStorageOptions { RootPath = _root });

    private string[] StoredFiles() =>
        Directory.Exists(_root) ? Directory.GetFiles(_root, "*", SearchOption.AllDirectories) : [];

    private async Task RunAsync(DateTime now, IFileStorage? files = null)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddScoped(_ => fixture.CreateContext());
        services.AddSingleton(files ?? Files());
        services.AddSingleton<TimeProvider>(new FixedClock(now));
        services.AddScoped<LeadErasureService>();
        await using var provider = services.BuildServiceProvider();
        await using var scope = provider.CreateAsyncScope();

        await scope.ServiceProvider.GetRequiredService<LeadErasureService>().EraseDueAsync(default);
    }

    private async Task AssertUntouchedAsync(Seeded seeded)
    {
        await using var context = fixture.CreateContext();
        Assert.True(await context.Leads.AnyAsync(l => l.Id == seeded.LeadId));
        Assert.True(await context.Angebote.AnyAsync(a => a.Id == seeded.AngebotId));
        Assert.Equal(1, await context.Inspections.Where(i => i.LeadId == seeded.LeadId).SelectMany(i => i.Photos).CountAsync());
        Assert.Equal(1, await context.LeadNotebooks.Where(n => n.LeadId == seeded.LeadId).SelectMany(n => n.Photos).CountAsync());
        Assert.Equal(1, await context.AngebotReviewComments.CountAsync(c => c.AngebotId == seeded.AngebotId));
        Assert.Equal(1, await context.TokenLinks.CountAsync(t => t.EntityId == seeded.AngebotId));
        Assert.False(await context.AuditLogs.AnyAsync(
            a => a.EntityType == nameof(Lead) && a.EntityId == seeded.LeadId && a.Action == AuditAction.LeadErased));
        Assert.Equal(4, StoredFiles().Length);
    }

    /// <summary>An enquiry with a visit, a notebook, a photo and a preview in each, and a quote that was sent.</summary>
    private async Task<Seeded> SeedWithAngebotAsync(LeadStatus status)
    {
        await using var context = fixture.CreateContext();
        var user = new ApplicationUser { Name = "Erasure Inspector" };
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var lead = Lead.Create("M. Klein", "0176 1234567", "m.klein@example.invalid", LeadSource.Website);
        context.Leads.Add(lead);
        await context.SaveChangesAsync();

        var visitPhoto = $"inspections/{lead.Id}/{Guid.NewGuid()}.jpg";
        var notebookPhoto = $"notebooks/{lead.Id}/{Guid.NewGuid()}.png";
        var inspection = Inspection.Schedule(lead.Id, DateTime.UtcNow, user.Id);
        inspection.AddPhoto(visitPhoto);
        inspection.Complete();
        var notebook = LeadNotebook.Create(lead.Id);
        notebook.Write("Altbau, 3. Stock", DateTime.UtcNow);
        notebook.AddPhoto(notebookPhoto, null, DateTime.UtcNow);
        context.AddRange(inspection, notebook);
        await context.SaveChangesAsync();

        var angebot = Angebot.Create(lead.Id, inspection.Id, $"ANG-T-{Guid.NewGuid():N}"[..30], user.Id);
        var item = angebot.AddItemToSection(
            angebot.AddSection("Bad", 1), "Fliesen", 2m, ItemUnit.FromCode("m²"), Money.FromExact(50m), VatRate.Standard);
        lead.MarkInspectionScheduled();
        lead.MarkInspectionDone();
        lead.MarkAngebotInProgress();

        if (status != LeadStatus.AngebotInProgress)
        {
            angebot.SubmitForReview();
            angebot.Approve(user.Id);
            angebot.Send();
            lead.MarkAngebotSent();
        }

        if (status == LeadStatus.Lost)
        {
            angebot.RecordCustomerRejection("Zu teuer");
            lead.MarkLost();
        }
        else if (status == LeadStatus.Won)
        {
            angebot.RecordCustomerApproval();
            lead.MarkWon();
        }

        Assert.Equal(status, lead.Status);
        context.Angebote.Add(angebot);
        await context.SaveChangesAsync();

        context.AngebotReviewComments.Add(AngebotReviewComment.Create(angebot.Id, user.Id, "Bitte prüfen"));
        context.TokenLinks.Add(TokenLink.Create(
            TokenLinkEntityType.Angebot, angebot.Id, Guid.NewGuid().ToString("N"), DateTime.UtcNow.AddDays(30)));
        context.NotificationDeliveries.Add(new NotificationDelivery(NotificationType.NewWebsiteLead, nameof(Lead), lead.Id));
        context.NotificationDeliveries.Add(new NotificationDelivery(NotificationType.AngebotReady, nameof(Angebot), angebot.Id));
        context.AuditLogs.Add(new AuditLog(nameof(Lead), lead.Id, AuditAction.LeadCreated, null, null));
        context.AuditLogs.Add(new AuditLog(nameof(Angebot), angebot.Id, AuditAction.AngebotSent, user.Id, null));
        await context.SaveChangesAsync();

        foreach (var url in new[] { visitPhoto, notebookPhoto })
        {
            await Files().SaveAsync(new MemoryStream([1]), url, default);
            await Files().SaveAsync(new MemoryStream([1]), StoredPhotoReader.ThumbnailUrlOf(url), default);
        }

        return new Seeded(lead.Id, angebot.Id, item.Id);
    }

    private async Task SetSnapshotAsync(string setting)
    {
        // The setting needs the database to itself, so pooled connections are dropped on both sides.
        SqlConnection.ClearAllPools();
        await using var context = fixture.CreateContext();
        await context.Database.ExecuteSqlRawAsync(setting == "ON"
            ? "ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE"
            : "ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT OFF WITH ROLLBACK IMMEDIATE");
        SqlConnection.ClearAllPools();
    }

    private sealed class FixedClock(DateTime now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(now, TimeSpan.Zero);
    }

    private sealed class RefusingFiles(IFileStorage inner) : IFileStorage
    {
        public Task SaveAsync(Stream content, string fileUrl, CancellationToken cancellationToken) =>
            inner.SaveAsync(content, fileUrl, cancellationToken);

        public Task<Stream> OpenReadAsync(string fileUrl, CancellationToken cancellationToken) =>
            inner.OpenReadAsync(fileUrl, cancellationToken);

        public Task DeleteAsync(string fileUrl, CancellationToken cancellationToken) =>
            throw new IOException("The file is in use.");
    }
}
