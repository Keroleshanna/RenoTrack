using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using MimeKit;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Documents;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;
using RenoTrack.Infrastructure.Email;
using RenoTrack.Infrastructure.FileStorage;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.Persistence.Entities;
using RenoTrack.Infrastructure.Tests.Persistence;
using RenoTrack.Infrastructure.TokenLinks;
using RenoTrack.Tests.Shared;

namespace RenoTrack.Infrastructure.Tests.Email;

/// <summary>
/// Manual retry (Phase 9 Slice 5, D70) against real LocalDB and a real socket — the two things this
/// slice's claims actually depend on. The compare-and-set claim is a database guarantee, so proving
/// it against the EF InMemory provider would prove nothing (D40).
/// </summary>
/// <remarks>
/// Behavioural throughout: every assertion is made against the persisted row or the observable
/// outcome, never against how the service reached it.
/// </remarks>
[Collection("Infrastructure Database")]
public sealed class NotificationRetryServiceTests(RenoTrackDbContextFixture fixture) : IDisposable
{
    /// <summary>
    /// Real disk storage under a per-test root, so the invoice retry reads an archived document the
    /// same way production does (Phase 14 Slice 3a, D113).
    /// </summary>
    private readonly string _storageRoot =
        Path.Combine(Path.GetTempPath(), "RenoTrackRetryStorage", Guid.NewGuid().ToString("N"));

    private LocalDiskFileStorage Storage => new(new FileStorageOptions { RootPath = _storageRoot });

    public void Dispose()
    {
        if (Directory.Exists(_storageRoot))
        {
            Directory.Delete(_storageRoot, recursive: true);
        }
    }

    /// <summary>
    /// Renders an Angebot as its line descriptions, so a test can see what the executor loaded, and
    /// refuses an invoice, which a retry must never render.
    /// </summary>
    private sealed class LineListPdfGenerator : IPdfGenerator
    {
        public byte[] RenderAngebot(AngebotDocument document) =>
            System.Text.Encoding.UTF8.GetBytes(
                "%PDF-" + string.Join('|', document.Sections.SelectMany(s => s.Lines).Select(line => line.Description)));

        public byte[] RenderInvoice(InvoiceDocument document) => throw new NotSupportedException();

        public byte[] RenderInvoiceDraft(InvoiceDocument document) => throw new NotSupportedException();
    }

    private static int NextEntityId() => Random.Shared.Next(100_000, 999_999);

    // ---------- refusals that never touch SMTP ----------

    [Fact]
    public async Task An_unknown_delivery_is_not_found()
    {
        await using var context = fixture.CreateContext();
        var service = CreateService(context, EnabledOptions(port: 25));

        await Assert.ThrowsAsync<NotFoundException>(() => service.RetryAsync(int.MaxValue, CancellationToken.None));
    }

    /// <summary>
    /// S5-9: a disabled deployment is a state conflict, not a transient outage — and it must be
    /// refused <b>before</b> the claim, so a switched-off host cannot inflate <c>AttemptCount</c>.
    /// </summary>
    [Fact]
    public async Task Retry_is_refused_when_email_delivery_is_disabled()
    {
        var delivery = await SeedDeliveryAsync(NotificationType.NewWebsiteLead, "Lead", NextEntityId());

        await using var context = fixture.CreateContext();
        var service = CreateService(context, new EmailOptions { Enabled = false });

        await Assert.ThrowsAsync<ConflictException>(() => service.RetryAsync(delivery.Id, CancellationToken.None));

        var stored = await ReloadAsync(delivery.Id);
        Assert.Equal(NotificationDeliveryStatus.Pending, stored.Status);
        Assert.Equal(1, stored.AttemptCount);
    }

    /// <summary>
    /// <c>Sent</c> is terminal: re-sending a delivered notification is the one duplicate this system
    /// does not accept (S5-3).
    /// </summary>
    /// <remarks>
    /// <b>The Lead is real, and that is the whole point of this test.</b> An earlier version seeded a
    /// fabricated <c>EntityId</c>, which — once S5-10 moved staleness validation ahead of the claim —
    /// meant the row was refused at validation ("Lead … no longer exists") <em>before</em> the
    /// retryability rule was ever consulted. The test passed either way, so it proved nothing about
    /// <c>Sent</c>. Found by mutation testing during the Slice 6 completion gate, not by inspection.
    ///
    /// <para>With a real Lead, pre-claim validation succeeds, the row reaches the compare-and-set, and
    /// the claim is the thing that refuses it — so adding <c>Sent</c> to <c>RetryableStatuses</c>
    /// makes this fail.</para>
    ///
    /// <para>The port is deliberately one nothing is listening on: a correct implementation never
    /// reaches SMTP here, and if it ever did, the attempt would fail loudly rather than quietly
    /// delivering a duplicate.</para>
    /// </remarks>
    [Fact]
    public async Task A_sent_delivery_is_never_retryable()
    {
        var lead = await SeedLeadAsync();
        var delivery = await SeedDeliveryAsync(
            NotificationType.NewWebsiteLead, nameof(Lead), lead.Id, d => d.MarkSent(DateTime.UtcNow));

        await using var context = fixture.CreateContext();
        var service = CreateService(context, EnabledOptions(UnusedPort()));

        var exception = await Assert.ThrowsAsync<ConflictException>(
            () => service.RetryAsync(delivery.Id, CancellationToken.None));

        // The claim's own refusal, not a staleness refusal — this is what pins that the row got past
        // validation and was stopped by the retryability rule.
        Assert.Contains("not in a retryable state", exception.Message);

        var stored = await ReloadAsync(delivery.Id);
        Assert.Equal(NotificationDeliveryStatus.Sent, stored.Status);
        Assert.Equal(1, stored.AttemptCount);
        Assert.Null(stored.FailureType);
    }

    /// <summary>
    /// The double-click guard (S5-2). Two claims run against the same row; exactly one may win, and
    /// the loser must be refused rather than delivering a second copy.
    /// </summary>
    [Fact]
    public async Task Only_one_of_two_competing_retries_claims_the_delivery()
    {
        await using var server = new InProcessSmtpServer();
        var lead = await SeedLeadAsync();
        var delivery = await SeedDeliveryAsync(
            NotificationType.NewWebsiteLead, nameof(Lead), lead.Id, d => d.MarkFailed(DateTime.UtcNow, "X", "y"));

        await using var firstContext = fixture.CreateContext();
        await using var secondContext = fixture.CreateContext();
        var first = CreateService(firstContext, EnabledOptions(server.Port));
        var second = CreateService(secondContext, EnabledOptions(server.Port));

        var firstResult = await Record.ExceptionAsync(() => first.RetryAsync(delivery.Id, CancellationToken.None));
        var secondResult = await Record.ExceptionAsync(() => second.RetryAsync(delivery.Id, CancellationToken.None));

        // The first claim moved the row out of every retryable state and on to Sent, so the second
        // matches no row. One winner, one 409 — never two deliveries.
        Assert.Null(firstResult);
        Assert.IsType<ConflictException>(secondResult);

        var stored = await ReloadAsync(delivery.Id);
        Assert.Equal(NotificationDeliveryStatus.Sent, stored.Status);
        Assert.Equal(2, stored.AttemptCount);
    }

    // ---------- the three retryable states ----------

    [Theory]
    [InlineData(NotificationDeliveryStatus.Pending)]
    [InlineData(NotificationDeliveryStatus.Failed)]
    [InlineData(NotificationDeliveryStatus.Sending)]
    public async Task Every_retryable_state_reaches_Sent(NotificationDeliveryStatus startingStatus)
    {
        await using var server = new InProcessSmtpServer();
        var lead = await SeedLeadAsync();
        var delivery = await SeedDeliveryAsync(NotificationType.NewWebsiteLead, nameof(Lead), lead.Id);
        await ForceStatusAsync(delivery.Id, startingStatus);

        await using var context = fixture.CreateContext();
        var service = CreateService(context, EnabledOptions(server.Port));

        var result = await service.RetryAsync(delivery.Id, CancellationToken.None);

        Assert.Equal(NotificationDeliveryStatus.Sent, result.Status);
        Assert.Equal(NotificationDeliveryStatus.Sent, (await ReloadAsync(delivery.Id)).Status);
    }

    /// <summary>
    /// A stranded <c>Sending</c> row is recoverable **only** by hand (S5-3). There is no lease and no
    /// sweeper, so this test is what stands between a crashed attempt and a permanently stuck row.
    /// </summary>
    [Fact]
    public async Task A_stranded_Sending_row_is_recoverable_by_a_manual_retry()
    {
        await using var server = new InProcessSmtpServer();
        var lead = await SeedLeadAsync();
        var delivery = await SeedDeliveryAsync(NotificationType.NewWebsiteLead, nameof(Lead), lead.Id);
        await ForceStatusAsync(delivery.Id, NotificationDeliveryStatus.Sending);

        await using var context = fixture.CreateContext();
        var service = CreateService(context, EnabledOptions(server.Port));

        var result = await service.RetryAsync(delivery.Id, CancellationToken.None);

        Assert.Equal(NotificationDeliveryStatus.Sent, result.Status);
    }

    // ---------- the claim's bookkeeping survives the terminal write ----------

    /// <summary>
    /// The regression this slice's ordering rule exists to prevent (S5-2). The claim increments
    /// <c>AttemptCount</c> at the database via <c>ExecuteUpdateAsync</c>, which bypasses the change
    /// tracker; if the service loaded the row <em>before</em> claiming, the terminal
    /// <c>SaveChangesAsync</c> would write the stale count back and silently undo the increment.
    /// </summary>
    [Fact]
    public async Task The_claims_attempt_count_increment_survives_the_terminal_update()
    {
        await using var server = new InProcessSmtpServer();
        var lead = await SeedLeadAsync();
        var delivery = await SeedDeliveryAsync(
            NotificationType.NewWebsiteLead, nameof(Lead), lead.Id, d => d.MarkFailed(DateTime.UtcNow, "X", "y"));

        await using var context = fixture.CreateContext();
        var service = CreateService(context, EnabledOptions(server.Port));

        var before = await ReloadAsync(delivery.Id);
        var result = await service.RetryAsync(delivery.Id, CancellationToken.None);

        Assert.Equal(before.AttemptCount + 1, result.AttemptCount);

        // Asserted against the database, not the returned DTO: the whole hazard is a stale in-memory
        // value being written back over the claim.
        Assert.Equal(before.AttemptCount + 1, (await ReloadAsync(delivery.Id)).AttemptCount);
    }

    [Fact]
    public async Task Retry_advances_LastAttemptAt()
    {
        await using var server = new InProcessSmtpServer();
        var lead = await SeedLeadAsync();
        var delivery = await SeedDeliveryAsync(NotificationType.NewWebsiteLead, nameof(Lead), lead.Id);

        var before = (await ReloadAsync(delivery.Id)).LastAttemptAt;
        await Task.Delay(10);

        await using var context = fixture.CreateContext();
        await CreateService(context, EnabledOptions(server.Port)).RetryAsync(delivery.Id, CancellationToken.None);

        var after = (await ReloadAsync(delivery.Id)).LastAttemptAt;
        Assert.NotNull(after);
        Assert.True(after > before, $"LastAttemptAt did not advance: {before:O} → {after:O}");
    }

    /// <summary>S5-1: a retry updates the existing row or it does nothing. It never inserts.</summary>
    [Fact]
    public async Task Retry_reuses_the_existing_row_and_creates_no_second_delivery()
    {
        await using var server = new InProcessSmtpServer();
        var lead = await SeedLeadAsync();
        var delivery = await SeedDeliveryAsync(NotificationType.NewWebsiteLead, nameof(Lead), lead.Id);

        await using var context = fixture.CreateContext();
        await CreateService(context, EnabledOptions(server.Port)).RetryAsync(delivery.Id, CancellationToken.None);

        await using var readContext = fixture.CreateContext();
        var rowsForThisLead = await readContext.NotificationDeliveries
            .Where(d => d.EntityType == nameof(Lead) && d.EntityId == lead.Id)
            .ToListAsync();

        var only = Assert.Single(rowsForThisLead);
        Assert.Equal(delivery.Id, only.Id);
    }

    // ---------- reconstruction ----------

    /// <summary>
    /// S5-5: the recipient is rebuilt from configuration at retry time, never read back from the
    /// row. Here the configured Admin list has changed since the original attempt, and the retry
    /// must follow the new one.
    /// </summary>
    [Fact]
    public async Task The_recipient_is_re_resolved_rather_than_reused()
    {
        await using var server = new InProcessSmtpServer();
        var lead = await SeedLeadAsync();
        var delivery = await SeedDeliveryAsync(
            NotificationType.NewWebsiteLead,
            nameof(Lead),
            lead.Id,
            d => d.RecordRecipient("stale-office@example.invalid"));

        await using var context = fixture.CreateContext();
        var options = EnabledOptions(server.Port, adminRecipients: ["neu@example.invalid", "inhaber@example.invalid"]);

        await CreateService(context, options).RetryAsync(delivery.Id, CancellationToken.None);

        var stored = await ReloadAsync(delivery.Id);
        Assert.Equal("neu@example.invalid, inhaber@example.invalid", stored.Recipient);
        Assert.DoesNotContain("stale-office", stored.Recipient);
    }

    /// <summary>
    /// S5-4, including the imprecision it accepts: the delivery row names the Angebot, never the
    /// comment, so a retry sends whichever comment is newest now.
    /// </summary>
    [Fact]
    public async Task Changes_requested_reconstructs_the_latest_review_comment()
    {
        await using var server = new InProcessSmtpServer();
        var inspectorId = await SeedInspectorAsync("retry-inspector@example.invalid");
        var angebot = await SeedAngebotAsync(inspectorId);

        await SeedReviewCommentAsync(angebot.Id, "Erste Anmerkung");
        await SeedReviewCommentAsync(angebot.Id, "Neueste Anmerkung");

        var delivery = await SeedDeliveryAsync(
            NotificationType.AngebotChangesRequested, nameof(Angebot), angebot.Id);

        await using var context = fixture.CreateContext();
        await CreateService(context, EnabledOptions(server.Port)).RetryAsync(delivery.Id, CancellationToken.None);

        var body = Assert.Single(server.Messages);
        Assert.Contains("Neueste Anmerkung", body);
        Assert.DoesNotContain("Erste Anmerkung", body);
    }

    /// <summary>
    /// <b>Retry after a re-issue must mail the newest link, never the superseded one</b> (FR-6.1a,
    /// <b>D99</b>).
    /// </summary>
    /// <remarks>
    /// <para>
    /// This behaviour was already correct before Slice 6 — <c>NotificationRetryExecutor</c> orders
    /// token links <c>CreatedAt DESC, Id DESC</c> and takes the first, with a comment noting that
    /// one link per entity held "in practice" but was unenforced. Slice 6 makes more than one row
    /// the <i>normal</i> shape, so that foresight becomes load-bearing and is pinned here rather
    /// than left resting on a comment.
    /// </para>
    /// <para>
    /// Mailing the superseded link would hand a customer a credential that is already dead — the
    /// precise failure a re-issue exists to prevent.
    /// </para>
    /// </remarks>
    [Fact]
    public async Task Angebot_ready_retry_after_a_reissue_uses_the_newest_token_link()
    {
        await using var server = new InProcessSmtpServer();
        var angebot = await SeedAngebotAsync();

        // The original link, then a re-issue: superseded in place, exactly as the handler does it.
        await SeedTokenLinkAsync(TokenLinkEntityType.Angebot, angebot.Id);

        string supersededToken;
        await using (var reissueContext = fixture.CreateContext())
        {
            var original = await reissueContext.TokenLinks
                .SingleAsync(t => t.EntityType == TokenLinkEntityType.Angebot && t.EntityId == angebot.Id);
            supersededToken = original.Token;
            original.Expire();

            reissueContext.TokenLinks.Add(TokenLink.Create(
                TokenLinkEntityType.Angebot, angebot.Id, $"tok-{Guid.NewGuid():N}", DateTime.UtcNow.AddDays(30)));

            await reissueContext.SaveChangesAsync();
        }

        string replacementToken;
        await using (var readContext = fixture.CreateContext())
        {
            replacementToken = (await readContext.TokenLinks
                .Where(t => t.EntityType == TokenLinkEntityType.Angebot && t.EntityId == angebot.Id)
                .OrderByDescending(t => t.CreatedAt)
                .ThenByDescending(t => t.Id)
                .FirstAsync()).Token;
        }

        Assert.NotEqual(supersededToken, replacementToken);

        var delivery = await SeedDeliveryAsync(NotificationType.AngebotReady, nameof(Angebot), angebot.Id);

        await using var context = fixture.CreateContext();
        await CreateService(context, EnabledOptions(server.Port)).RetryAsync(delivery.Id, CancellationToken.None);

        var body = Assert.Single(server.Messages);
        Assert.Contains(replacementToken, body);
        Assert.DoesNotContain(supersededToken, body);
    }

    /// <summary>
    /// D2 is unchanged by retry: a missing Inspector address is a <b>preparation failure recorded on
    /// the row</b>, not a refusal. It must not become a 409 — the delivery genuinely was attempted.
    /// </summary>
    [Fact]
    public async Task A_missing_inspector_address_stays_a_preparation_failure_not_a_refusal()
    {
        await using var server = new InProcessSmtpServer();

        // A real Inspector row carrying no address — `AspNetUsers.Email` is nullable, and D2 treats
        // that as a delivery failure. A fabricated id would not do: `Angebote.CreatedByInspectorId`
        // has a real foreign key (Phase 3 Slice 15), so it would fail on insert instead.
        var inspectorId = await SeedInspectorAsync(email: null);
        var angebot = await SeedAngebotAsync(createdByInspectorId: inspectorId);
        await SeedReviewCommentAsync(angebot.Id, "Bitte korrigieren");

        var delivery = await SeedDeliveryAsync(
            NotificationType.AngebotChangesRequested, nameof(Angebot), angebot.Id);

        await using var context = fixture.CreateContext();
        var result = await CreateService(context, EnabledOptions(server.Port))
            .RetryAsync(delivery.Id, CancellationToken.None);

        Assert.Equal(NotificationDeliveryStatus.Failed, result.Status);
        Assert.Equal(nameof(InvalidOperationException), result.FailureType);
        Assert.Equal("The notification could not be prepared.", result.FailureMessage);
    }

    // ---------- staleness refusals (S5-6) ----------

    [Theory]
    [InlineData(true, false, "expired")]
    [InlineData(false, true, "already been used")]
    public async Task An_unusable_angebot_token_refuses_without_touching_the_row(
        bool expired, bool used, string expectedReason)
    {
        var angebot = await SeedAngebotAsync();
        await SeedTokenLinkAsync(TokenLinkEntityType.Angebot, angebot.Id, expired: expired, used: used);
        var delivery = await SeedDeliveryAsync(NotificationType.AngebotReady, nameof(Angebot), angebot.Id);

        await AssertRefusesWithoutMutatingAsync(delivery.Id, expectedReason);
    }

    [Theory]
    [InlineData(true, false, "expired")]
    [InlineData(false, true, "already been used")]
    public async Task An_unusable_invoice_token_refuses_without_touching_the_row(
        bool expired, bool used, string expectedReason)
    {
        var invoice = await SeedInvoiceAsync(InvoiceStatus.Sent);
        await SeedTokenLinkAsync(TokenLinkEntityType.Invoice, invoice.Id, expired: expired, used: used);
        var delivery = await SeedDeliveryAsync(NotificationType.InvoiceReady, nameof(Invoice), invoice.Id);

        await AssertRefusesWithoutMutatingAsync(delivery.Id, expectedReason);
    }

    [Theory]
    [InlineData(InvoiceStatus.Paid)]
    [InlineData(InvoiceStatus.Void)]
    public async Task A_paid_or_void_invoice_refuses_without_touching_the_row(InvoiceStatus status)
    {
        var invoice = await SeedInvoiceAsync(status);
        await SeedTokenLinkAsync(TokenLinkEntityType.Invoice, invoice.Id);
        var delivery = await SeedDeliveryAsync(NotificationType.InvoiceReady, nameof(Invoice), invoice.Id);

        await AssertRefusesWithoutMutatingAsync(delivery.Id, status.ToString());
    }

    /// <summary>
    /// The regression that S5-10 exists to prevent. An earlier implementation claimed the row first
    /// and then marked a refused retry <c>Failed</c> — which made a permanently-invalid notification
    /// permanently <em>retryable</em> (S5-3 makes <c>Failed</c> retryable), so an Admin clicking a
    /// doomed row could drive <c>AttemptCount</c> upward without limit on something that can never
    /// succeed.
    /// </summary>
    [Fact]
    public async Task Repeatedly_retrying_a_permanently_stale_notification_never_mutates_the_row()
    {
        var angebot = await SeedAngebotAsync();
        await SeedTokenLinkAsync(TokenLinkEntityType.Angebot, angebot.Id, expired: true);
        var delivery = await SeedDeliveryAsync(
            NotificationType.AngebotReady, nameof(Angebot), angebot.Id, d => d.MarkFailed(DateTime.UtcNow, "X", "y"));

        var before = await ReloadAsync(delivery.Id);

        for (var attempt = 0; attempt < 5; attempt++)
        {
            await using var context = fixture.CreateContext();
            await Assert.ThrowsAsync<ConflictException>(
                () => CreateService(context, EnabledOptions(port: 25)).RetryAsync(delivery.Id, CancellationToken.None));
        }

        var after = await ReloadAsync(delivery.Id);
        Assert.Equal(before.AttemptCount, after.AttemptCount);
        Assert.Equal(before.Status, after.Status);
        Assert.Equal(before.LastAttemptAt, after.LastAttemptAt);
    }

    // ---------- the archived invoice document (Phase 14 Slice 3a, D113, BR-15) ----------

    private static readonly byte[] ArchivedPdf = [0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x37, 0x00, 0xFF];

    /// <summary>
    /// A retry re-sends what was issued: the attachment is the archived file read back byte for byte.
    /// The executor can render an Angebot and nothing else, so it could not render a second invoice even
    /// by mistake.
    /// </summary>
    [Fact]
    public async Task An_invoice_retry_attaches_the_archived_document_byte_for_byte()
    {
        await using var server = new InProcessSmtpServer();
        var invoice = await SeedInvoiceAsync(InvoiceStatus.Sent, ArchivedPdf);
        await SeedTokenLinkAsync(TokenLinkEntityType.Invoice, invoice.Id);
        var delivery = await SeedDeliveryAsync(NotificationType.InvoiceReady, nameof(Invoice), invoice.Id);

        await using var context = fixture.CreateContext();
        var result = await CreateService(context, EnabledOptions(server.Port)).RetryAsync(delivery.Id, CancellationToken.None);

        Assert.Equal(NotificationDeliveryStatus.Sent, result.Status);
        var sent = MimeMessage.Load(new MemoryStream(System.Text.Encoding.UTF8.GetBytes(Assert.Single(server.Messages))));
        var attachment = Assert.IsType<MimePart>(Assert.Single(sent.Attachments));
        Assert.Equal("application/pdf", attachment.ContentType.MimeType);
        Assert.Equal($"Rechnung-{invoice.InvoiceNumber}.pdf", attachment.ContentDisposition!.FileName);

        using var decoded = new MemoryStream();
        attachment.Content!.DecodeTo(decoded);
        Assert.Equal(ArchivedPdf, decoded.ToArray());
    }

    /// <summary>
    /// The Angebot is rendered again for a retry (D155), with its lines: a retry that loaded only the
    /// Angebot's own row would send the customer an offer with nothing in it.
    /// </summary>
    [Fact]
    public async Task An_angebot_retry_attaches_the_angebot_with_its_lines()
    {
        await using var server = new InProcessSmtpServer();
        var angebot = await SeedAngebotAsync();
        await using (var seeding = fixture.CreateContext())
        {
            var stored = await seeding.Angebote.SingleAsync(a => a.Id == angebot.Id);
            var section = stored.AddSection("Badezimmer", 1);
            stored.AddItemToSection(
                section, "Fliesenarbeiten", 2m, ItemUnit.Piece(), Money.FromExact(100m), VatRate.Standard);
            await seeding.SaveChangesAsync();
        }

        await SeedTokenLinkAsync(TokenLinkEntityType.Angebot, angebot.Id);
        var delivery = await SeedDeliveryAsync(NotificationType.AngebotReady, nameof(Angebot), angebot.Id);

        await using var context = fixture.CreateContext();
        var result = await CreateService(context, EnabledOptions(server.Port)).RetryAsync(delivery.Id, CancellationToken.None);

        Assert.Equal(NotificationDeliveryStatus.Sent, result.Status);
        var sent = MimeMessage.Load(new MemoryStream(System.Text.Encoding.UTF8.GetBytes(Assert.Single(server.Messages))));
        var attachment = Assert.IsType<MimePart>(Assert.Single(sent.Attachments));
        Assert.StartsWith($"Angebot-{angebot.AngebotNumber}", attachment.ContentDisposition!.FileName, StringComparison.Ordinal);

        using var decoded = new MemoryStream();
        attachment.Content!.DecodeTo(decoded);
        Assert.Equal("%PDF-Fliesenarbeiten", System.Text.Encoding.UTF8.GetString(decoded.ToArray()));
    }

    /// <summary>
    /// A recorded key whose file is gone is a storage defect. The attempt is recorded as a
    /// preparation failure — never quietly downgraded to a link-only email that withholds the
    /// document, and never repaired by rendering a new one. Neither the log nor the stored failure
    /// names the key.
    /// </summary>
    [Fact]
    public async Task An_invoice_retry_whose_archived_file_is_missing_fails_and_sends_nothing()
    {
        await using var server = new InProcessSmtpServer();
        var invoice = await SeedInvoiceAsync(InvoiceStatus.Sent, archivedPdf: null);
        await SeedTokenLinkAsync(TokenLinkEntityType.Invoice, invoice.Id);
        var delivery = await SeedDeliveryAsync(NotificationType.InvoiceReady, nameof(Invoice), invoice.Id);
        var logs = new CapturingLoggerProvider();
        using var loggerFactory = LoggerFactory.Create(builder => builder.AddProvider(logs));

        await using var context = fixture.CreateContext();
        var result = await CreateService(context, EnabledOptions(server.Port), loggerFactory)
            .RetryAsync(delivery.Id, CancellationToken.None);

        Assert.Equal(NotificationDeliveryStatus.Failed, result.Status);
        Assert.Equal("The notification could not be prepared.", result.FailureMessage);
        Assert.Empty(server.Messages);
        Assert.False(Directory.Exists(Path.Combine(_storageRoot, "invoices", invoice.Id.ToString())));

        var warning = Assert.Single(logs.EntriesFrom<SmtpEmailSender>(), entry => entry.Level == LogLevel.Warning);
        Assert.IsType<FileNotFoundException>(warning.Exception);
        Assert.DoesNotContain(invoice.DocumentFileUrl!, warning.Exception!.ToString());
        Assert.DoesNotContain(_storageRoot, warning.Exception.ToString());
        Assert.DoesNotContain(invoice.DocumentFileUrl!, warning.Message);
    }

    /// <summary>
    /// An invoice sent before Slice 3a has no archived document and is never given one: its retry is
    /// the link-only email it always was.
    /// </summary>
    [Fact]
    public async Task An_invoice_sent_before_archiving_retries_link_only()
    {
        await using var server = new InProcessSmtpServer();
        var invoice = await SeedInvoiceAsync(InvoiceStatus.Sent, archivedPdf: null);
        await ClearDocumentKeyAsync(invoice.Id);
        await SeedTokenLinkAsync(TokenLinkEntityType.Invoice, invoice.Id);
        var delivery = await SeedDeliveryAsync(NotificationType.InvoiceReady, nameof(Invoice), invoice.Id);

        await using var context = fixture.CreateContext();
        var result = await CreateService(context, EnabledOptions(server.Port)).RetryAsync(delivery.Id, CancellationToken.None);

        Assert.Equal(NotificationDeliveryStatus.Sent, result.Status);
        var sent = MimeMessage.Load(new MemoryStream(System.Text.Encoding.UTF8.GetBytes(Assert.Single(server.Messages))));
        Assert.Empty(sent.Attachments);
        Assert.Contains("/invoice/", sent.TextBody);
    }

    /// <summary>
    /// What a pre-Slice-3a row looks like: <c>Sent</c> with no key. Not reachable through the
    /// aggregate any more — which is the point of <c>Invoice.Send(key)</c> — so it is produced the way
    /// such rows actually came to exist, by data rather than by the Domain.
    /// </summary>
    private async Task ClearDocumentKeyAsync(int invoiceId)
    {
        await using var context = fixture.CreateContext();
        await context.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE Invoices SET DocumentFileUrl = NULL WHERE Id = {invoiceId}");
    }

    // ---------- delivery failure is not a refusal, and is never retried on its own ----------

    [Fact]
    public async Task A_transport_failure_records_Failed_with_the_approved_sanitized_message()
    {
        var lead = await SeedLeadAsync();
        var delivery = await SeedDeliveryAsync(NotificationType.NewWebsiteLead, nameof(Lead), lead.Id);

        await using var context = fixture.CreateContext();

        // Nothing is listening on this port, so the connection is refused inside the transport phase.
        var result = await CreateService(context, EnabledOptions(port: UnusedPort()))
            .RetryAsync(delivery.Id, CancellationToken.None);

        Assert.Equal(NotificationDeliveryStatus.Failed, result.Status);
        Assert.Equal("The mail server could not be reached or rejected the message.", result.FailureMessage);
        Assert.Null(result.SentAt);
    }

    /// <summary>
    /// There is no automatic retry anywhere on this path (D69/D70): one request produces exactly one
    /// attempt, whatever its outcome. If a loop or backoff were ever added, this fails.
    /// </summary>
    [Fact]
    public async Task One_request_produces_exactly_one_attempt_even_when_it_fails()
    {
        var lead = await SeedLeadAsync();
        var delivery = await SeedDeliveryAsync(NotificationType.NewWebsiteLead, nameof(Lead), lead.Id);
        var before = (await ReloadAsync(delivery.Id)).AttemptCount;

        await using var context = fixture.CreateContext();
        await CreateService(context, EnabledOptions(port: UnusedPort())).RetryAsync(delivery.Id, CancellationToken.None);

        Assert.Equal(before + 1, (await ReloadAsync(delivery.Id)).AttemptCount);
    }

    // ---------- helpers ----------

    /// <summary>
    /// The core S5-10 assertion: a refused retry is <b>not an attempt</b>, so every field the retry
    /// path could otherwise touch must be identical afterwards. Port 25 is never reached — refusal
    /// happens before the claim and therefore before any SMTP work.
    /// </summary>
    private async Task AssertRefusesWithoutMutatingAsync(int deliveryId, string expectedReason)
    {
        var before = await ReloadAsync(deliveryId);

        await using var context = fixture.CreateContext();
        var exception = await Assert.ThrowsAsync<ConflictException>(
            () => CreateService(context, EnabledOptions(port: 25)).RetryAsync(deliveryId, CancellationToken.None));

        Assert.Contains(expectedReason, exception.Message, StringComparison.OrdinalIgnoreCase);

        var after = await ReloadAsync(deliveryId);
        Assert.Equal(before.Status, after.Status);
        Assert.Equal(before.AttemptCount, after.AttemptCount);
        Assert.Equal(before.LastAttemptAt, after.LastAttemptAt);
        Assert.Equal(before.FailureType, after.FailureType);
        Assert.Equal(before.FailureMessage, after.FailureMessage);
        Assert.Equal(before.Recipient, after.Recipient);
        Assert.Equal(before.SentAt, after.SentAt);
    }

    private static EmailOptions EnabledOptions(int port, IReadOnlyList<string>? adminRecipients = null) => new()
    {
        Enabled = true,
        Host = "127.0.0.1",
        Port = port,
        SecurityMode = EmailSecurityMode.None,
        FromAddress = "no-reply@example.invalid",
        FromDisplayName = "Beispiel Bau GmbH",
        AdminRecipients = adminRecipients ?? ["office@example.invalid"],
    };

    private static int UnusedPort()
    {
        using var probe = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
        probe.Start();
        var port = ((System.Net.IPEndPoint)probe.LocalEndpoint).Port;
        probe.Stop();

        return port;
    }

    /// <summary>
    /// Composes the same two halves the container does: the service is unconditional, the executor
    /// is what only exists when delivery is enabled.
    /// </summary>
    private NotificationRetryService CreateService(
        RenoTrackDbContext context, EmailOptions options, ILoggerFactory? logging = null)
    {
        var services = new ServiceCollection();

        if (options.Enabled)
        {
            var tokenLinkOptions = new TokenLinkOptions { LifetimeDays = 30, PublicBaseUrl = "https://www.example.invalid" };
            var loggerFactory = LoggerFactory.Create(_ => { });

            services.AddSingleton(new NotificationRetryExecutor(
                context,
                new EmailMessageFactory(options, tokenLinkOptions),
                new InspectorEmailLookup(context),
                new SmtpEmailSender(
                    options,
                    new EmailMessageFactory(options, tokenLinkOptions),
                    new InspectorEmailLookup(context),
                    context,
                    (logging ?? loggerFactory).CreateLogger<SmtpEmailSender>()),
                Storage,
                new AngebotPdfRenderer(
                    new LineListPdfGenerator(), InvoiceCalendar.ForEuropeBerlin(), TimeProvider.System)));
        }

        return new NotificationRetryService(context, options, services.BuildServiceProvider());
    }

    private async Task<NotificationDelivery> SeedDeliveryAsync(
        NotificationType type, string entityType, int entityId, Action<NotificationDelivery>? mutate = null)
    {
        var delivery = new NotificationDelivery(type, entityType, entityId);
        mutate?.Invoke(delivery);

        await using var context = fixture.CreateContext();
        context.NotificationDeliveries.Add(delivery);
        await context.SaveChangesAsync();

        return delivery;
    }

    /// <summary>
    /// Puts a row into a starting state the public API cannot reach directly (<c>Sending</c> is only
    /// ever written by the claim). Set-based, so it leaves no tracked entity behind.
    /// </summary>
    private async Task ForceStatusAsync(int deliveryId, NotificationDeliveryStatus status)
    {
        await using var context = fixture.CreateContext();
        await context.NotificationDeliveries
            .Where(d => d.Id == deliveryId)
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.Status, status));
    }

    private async Task<NotificationDelivery> ReloadAsync(int deliveryId)
    {
        await using var context = fixture.CreateContext();

        return await context.NotificationDeliveries.AsNoTracking().SingleAsync(d => d.Id == deliveryId);
    }

    private async Task<Lead> SeedLeadAsync()
    {
        var lead = Lead.Create($"Retry {Guid.NewGuid():N}", "+49 151 99999999", "retry@example.invalid", LeadSource.Website);

        await using var context = fixture.CreateContext();
        context.Leads.Add(lead);
        await context.SaveChangesAsync();

        return lead;
    }

    private async Task<Angebot> SeedAngebotAsync(int createdByInspectorId = 0)
    {
        var lead = await SeedLeadAsync();
        var inspectorId = createdByInspectorId == 0 ? await SeedInspectorAsync($"insp-{Guid.NewGuid():N}@example.invalid") : createdByInspectorId;
        var angebot = Angebot.Create(lead.Id, inspectionId: null, $"ANG-2026-{Random.Shared.Next(10000, 99999)}", inspectorId);

        await using var context = fixture.CreateContext();
        context.Angebote.Add(angebot);
        await context.SaveChangesAsync();

        return angebot;
    }

    private async Task<int> SeedInspectorAsync(string? email)
    {
        await using var context = fixture.CreateContext();
        var userName = email ?? $"no-address-{Guid.NewGuid():N}";
        var user = new ApplicationUser
        {
            UserName = userName,
            NormalizedUserName = userName.ToUpperInvariant(),
            Email = email,
            NormalizedEmail = email?.ToUpperInvariant(),
            Name = "Retry Inspector",
            IsActive = true,
            SecurityStamp = Guid.NewGuid().ToString(),
        };

        context.Users.Add(user);
        await context.SaveChangesAsync();

        return user.Id;
    }

    private async Task SeedReviewCommentAsync(int angebotId, string comment)
    {
        await using var context = fixture.CreateContext();
        context.AngebotReviewComments.Add(AngebotReviewComment.Create(angebotId, adminUserId: 1, comment));
        await context.SaveChangesAsync();

        // CreatedAt is DateTime.UtcNow at construction; two comments written back-to-back can share a
        // datetime2 value, which would leave "the latest" ambiguous. The Id tiebreaker resolves it,
        // but the delay makes the test's intent unambiguous rather than reliant on that.
        await Task.Delay(10);
    }

    private async Task SeedTokenLinkAsync(
        TokenLinkEntityType entityType, int entityId, bool expired = false, bool used = false)
    {
        var link = TokenLink.Create(entityType, entityId, $"tok-{Guid.NewGuid():N}", DateTime.UtcNow.AddDays(30));

        if (used)
        {
            link.MarkUsed();
        }

        await using var context = fixture.CreateContext();
        context.TokenLinks.Add(link);
        await context.SaveChangesAsync();

        if (expired)
        {
            // Create() refuses an already-past expiry (it would be useless for its whole lifetime),
            // so expiry is applied to the stored row instead of forged through the factory.
            await context.TokenLinks
                .Where(t => t.Id == link.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.ExpiresAt, DateTime.UtcNow.AddDays(-1)));
        }
    }

    /// <summary>
    /// Seeds an invoice driven to <paramref name="status"/> through its real transitions. Its archived
    /// document is written to this test's storage only when <paramref name="archivedPdf"/> is given,
    /// so a test can also produce an issued invoice whose file has gone.
    /// </summary>
    private async Task<Invoice> SeedInvoiceAsync(InvoiceStatus status, byte[]? archivedPdf = null)
    {
        var angebot = await SeedAngebotAsync();

        await using var context = fixture.CreateContext();

        var customer = Customer.Create(angebot.LeadId, "Kundin Test", "kundin@example.invalid", "+49 151 11111111", "Teststrasse 1");
        context.Customers.Add(customer);
        await context.SaveChangesAsync();

        var project = Project.Create(customer.Id, angebot.Id, Domain.ValueObjects.Money.FromExact(1000.00m));
        context.Projects.Add(project);
        await context.SaveChangesAsync();

        var invoice = Persistence.TestInvoices.AtStandardRate(
            project.Id,
            $"RE-2026-{Random.Shared.Next(10000, 99999)}",
            DateTime.UtcNow.AddDays(14),
            1000.00m);

        context.Invoices.Add(invoice);
        await context.SaveChangesAsync();

        // Driven through the real transitions rather than forced, so the seeded state is one the
        // aggregate actually permits.
        var documentFileUrl = $"invoices/{invoice.Id}/{Guid.NewGuid()}.pdf";
        invoice.Send(documentFileUrl);

        if (archivedPdf is not null)
        {
            await Storage.SaveAsync(new MemoryStream(archivedPdf), documentFileUrl, CancellationToken.None);
        }

        if (status == InvoiceStatus.Paid)
        {
            invoice.MarkPaid(PaymentMethod.BankTransfer, DateTime.UtcNow, recordedByAdminId: 1);
        }
        else if (status == InvoiceStatus.Void)
        {
            invoice.Void("Test void");
        }

        await context.SaveChangesAsync();

        return invoice;
    }
}
