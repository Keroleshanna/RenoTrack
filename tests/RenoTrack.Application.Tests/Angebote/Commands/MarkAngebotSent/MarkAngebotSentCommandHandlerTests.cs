using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Angebote.Commands.MarkAngebotSent;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Application.Tests.Angebote.Commands.MarkAngebotSent;

public class MarkAngebotSentCommandHandlerTests
{
    private const int OwningInspectorId = 5;
    private const int AdminId = 2;

    private readonly FakeAngebotRepository _angebotRepository = new();
    private readonly FakeLeadRepository _leadRepository = new();
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly FakeAuditService _auditService = new();
    private readonly MarkAngebotSentCommandHandler _handler;

    public MarkAngebotSentCommandHandlerTests()
    {
        _handler = new MarkAngebotSentCommandHandler(
            new MarkAngebotSentCommandValidator(),
            _angebotRepository,
            _leadRepository,
            _unitOfWork,
            _auditService);
    }

    private (Angebot Angebot, Lead Lead) Seed(bool approve = true)
    {
        var lead = _leadRepository.Seed(Lead.Create("Jane Doe", "0176 1234567", "jane@example.com", LeadSource.Website));
        lead.MarkInspectionScheduled();
        lead.MarkInspectionDone();
        lead.MarkAngebotInProgress();

        var angebot = _angebotRepository.Seed(Angebot.Create(lead.Id, inspectionId: null, "ANG-2026-00001", OwningInspectorId));
        var section = angebot.AddSection("Pos. 1", 1);
        angebot.AddItemToSection(section, "Item", 1m, ItemUnit.Piece(), Money.FromExact(10.00m), VatRate.Standard);
        if (approve)
        {
            angebot.SubmitForReview();
            angebot.Approve(AdminId);
        }

        return (angebot, lead);
    }

    [Fact]
    public async Task AnApprovedAngebotBecomesSentAndTheLeadFollows()
    {
        var (angebot, lead) = Seed();

        var result = await _handler.HandleAsync(new MarkAngebotSentCommand(angebot.Id, AdminId), CancellationToken.None);

        Assert.Equal(AngebotStatus.Sent, result.Status);
        Assert.NotNull(angebot.SentAt);
        Assert.Equal(LeadStatus.AngebotSent, lead.Status);
        Assert.Equal(1, _unitOfWork.SaveChangesCallCount);
    }

    [Fact]
    public async Task TheAuditNamesTheAdminAndSaysItWasSentOutsideRenoTrack()
    {
        var (angebot, lead) = Seed();

        await _handler.HandleAsync(new MarkAngebotSentCommand(angebot.Id, AdminId), CancellationToken.None);

        var call = Assert.Single(_auditService.Calls);
        Assert.Equal(AuditAction.AngebotSent, call.Action);
        Assert.Equal(lead.Id, call.EntityId);
        Assert.Equal(AdminId, call.PerformedByUserId);
        Assert.Contains("outside RenoTrack", call.Details);
    }

    [Fact]
    public async Task AnUnapprovedAngebotIsRefusedAndNothingIsSaved()
    {
        var (angebot, _) = Seed(approve: false);

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => _handler.HandleAsync(new MarkAngebotSentCommand(angebot.Id, AdminId), CancellationToken.None));

        Assert.Equal(AngebotStatus.Draft, angebot.Status);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
        Assert.Empty(_auditService.Calls);
    }

    [Fact]
    public async Task AnInvalidCommandIsRejected()
    {
        await Assert.ThrowsAsync<ValidationException>(
            () => _handler.HandleAsync(new MarkAngebotSentCommand(0, AdminId), CancellationToken.None));
    }
}
