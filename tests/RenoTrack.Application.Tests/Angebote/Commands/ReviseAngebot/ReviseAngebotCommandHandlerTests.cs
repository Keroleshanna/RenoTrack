using RenoTrack.Application.Angebote.Commands.ReviseAngebot;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Application.Tests.Angebote.Commands.ReviseAngebot;

/// <summary>
/// "Angebot überarbeiten": what the customer received stays untouched and becomes Superseded; a new
/// Draft with a new number and the same positions replaces it, and the Lead is back in progress.
/// </summary>
public class ReviseAngebotCommandHandlerTests
{
    private const int OwningInspectorId = 5;
    private const int AdminId = 2;

    private readonly FakeAngebotRepository _angebotRepository = new();
    private readonly FakeLeadRepository _leadRepository = new();
    private readonly FakeTokenLinkRepository _tokenLinkRepository = new();
    private readonly FakeNumberGeneratorService _numberGenerator = new() { NextAngebotNumber = "ANG-2026-00007" };
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly FakeAuditService _auditService = new();
    private readonly ReviseAngebotCommandHandler _handler;

    public ReviseAngebotCommandHandlerTests()
    {
        // The real database gives the revision its id on the first save; the previous Angebot then
        // points to it. The fake does the same.
        _unitOfWork.OnSaveChanges = () =>
        {
            foreach (var added in _angebotRepository.AddedAngebote.Where(a => a.Id == 0))
            {
                typeof(Angebot).GetProperty(nameof(Angebot.Id))!.SetValue(added, 99);
            }
        };

        _handler = new ReviseAngebotCommandHandler(
            new ReviseAngebotCommandValidator(),
            _angebotRepository,
            _leadRepository,
            _tokenLinkRepository,
            _numberGenerator,
            _unitOfWork,
            _auditService);
    }

    private (Angebot Angebot, Lead Lead, TokenLink Link) SeedSent(bool rejected = false)
    {
        var lead = _leadRepository.Seed(Lead.Create("Jane Doe", "0176 1234567", "jane@example.com", LeadSource.Website));
        lead.MarkInspectionScheduled();
        lead.MarkInspectionDone();
        lead.MarkAngebotInProgress();

        var angebot = _angebotRepository.Seed(Angebot.Create(lead.Id, inspectionId: 3, "ANG-2026-00001", OwningInspectorId));
        var bad = angebot.AddSection("Bad", 1);
        angebot.AddItemToSection(bad, "Fliesen verlegen", 12m, ItemUnit.Piece(), Money.FromExact(50.00m), VatRate.Standard, "60×60");
        var kueche = angebot.AddSection("Küche", 2);
        angebot.AddItemToSection(kueche, "Arbeitsplatte", 1m, ItemUnit.Piece(), Money.FromExact(900.00m), VatRate.Standard);
        angebot.SubmitForReview();
        angebot.Approve(AdminId);
        angebot.Send();
        lead.MarkAngebotSent();

        var link = TokenLink.Create(TokenLinkEntityType.Angebot, angebot.Id, "token-1", DateTime.UtcNow.AddDays(30));
        _tokenLinkRepository.AddedTokenLinks.Add(link);

        if (rejected)
        {
            angebot.RecordCustomerRejection("Zu teuer");
            lead.MarkLost();
        }

        return (angebot, lead, link);
    }

    private ReviseAngebotCommand CommandFor(Angebot angebot) => new(angebot.Id, AdminId);

    [Fact]
    public async Task ASentAngebotIsReplacedByADraftWithANewNumberAndTheSamePositions()
    {
        var (previous, _, _) = SeedSent();

        var result = await _handler.HandleAsync(CommandFor(previous), CancellationToken.None);

        var revision = Assert.Single(_angebotRepository.AddedAngebote);
        Assert.Equal("ANG-2026-00007", result.AngebotNumber);
        Assert.Equal(AngebotStatus.Draft, revision.Status);
        Assert.Equal(previous.LeadId, revision.LeadId);
        Assert.Equal(previous.InspectionId, revision.InspectionId);
        Assert.Equal(OwningInspectorId, revision.CreatedByInspectorId);
        Assert.Equal(previous.GrossTotal, revision.GrossTotal);
        Assert.Equal(["Bad", "Küche"], revision.Sections.Select(s => s.Title));
        Assert.Equal("60×60", revision.Sections[0].Items[0].Specification);
        Assert.Equal(previous.Id, revision.RevisesAngebotId);
        Assert.Equal("ANG-2026-00001", revision.RevisesAngebotNumber);
    }

    [Fact]
    public async Task ThePreviousAngebotStaysAsItWasAndPointsToItsRevision()
    {
        var (previous, _, _) = SeedSent();
        var grossBefore = previous.GrossTotal;

        await _handler.HandleAsync(CommandFor(previous), CancellationToken.None);

        Assert.Equal(AngebotStatus.Superseded, previous.Status);
        Assert.Equal(99, previous.SupersededByAngebotId);
        Assert.Equal("ANG-2026-00007", previous.SupersededByAngebotNumber);
        Assert.Equal(grossBefore, previous.GrossTotal);
        Assert.NotNull(previous.SentAt);
        Assert.Equal(1, _unitOfWork.CommitCallCount);
    }

    [Fact]
    public async Task TheCustomersLinkToTheReplacedAngebotStopsWorking()
    {
        var (previous, _, link) = SeedSent();

        await _handler.HandleAsync(CommandFor(previous), CancellationToken.None);

        Assert.True(link.IsExpired(DateTime.UtcNow));
    }

    [Fact]
    public async Task ASentAngebotPutsTheLeadBackInProgress()
    {
        var (previous, lead, _) = SeedSent();

        await _handler.HandleAsync(CommandFor(previous), CancellationToken.None);

        Assert.Equal(LeadStatus.AngebotInProgress, lead.Status);
    }

    [Fact]
    public async Task ADeclinedAngebotCanBeRevisedAndReopensTheLostLead()
    {
        var (previous, lead, _) = SeedSent(rejected: true);

        await _handler.HandleAsync(CommandFor(previous), CancellationToken.None);

        Assert.Equal(AngebotStatus.Superseded, previous.Status);
        Assert.Equal("Zu teuer", previous.DecisionReason);
        Assert.Equal(LeadStatus.AngebotInProgress, lead.Status);
    }

    [Fact]
    public async Task AQuoteDeclinedThroughTheCustomersLinkCanBeRevised()
    {
        // The customer used the link to decline, so the link is spent (BR-4): nothing to expire.
        var (previous, lead, link) = SeedSent(rejected: true);
        link.MarkUsed();

        await _handler.HandleAsync(CommandFor(previous), CancellationToken.None);

        Assert.Equal(AngebotStatus.Superseded, previous.Status);
        Assert.Equal(LeadStatus.AngebotInProgress, lead.Status);
        Assert.NotNull(link.UsedAt);
    }

    [Fact]
    public async Task TheAuditNamesTheAdminAndBothNumbers()
    {
        var (previous, _, _) = SeedSent();

        await _handler.HandleAsync(CommandFor(previous), CancellationToken.None);

        var call = Assert.Single(_auditService.Calls);
        Assert.Equal(AuditAction.AngebotRevised, call.Action);
        Assert.Equal(previous.Id, call.EntityId);
        Assert.Equal(AdminId, call.PerformedByUserId);
        Assert.Contains("ANG-2026-00001", call.Details);
        Assert.Contains("ANG-2026-00007", call.Details);
    }

    [Fact]
    public async Task AnAcceptedAngebotCannotBeRevisedAndNothingIsSaved()
    {
        var (previous, lead, _) = SeedSent();
        previous.RecordCustomerApproval();
        lead.MarkWon();

        await Assert.ThrowsAsync<ConflictException>(
            () => _handler.HandleAsync(CommandFor(previous), CancellationToken.None));

        Assert.Empty(_angebotRepository.AddedAngebote);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
        Assert.Equal(0, _numberGenerator.ReservationCount);
        Assert.Equal(AngebotStatus.CustomerApproved, previous.Status);
    }
}
