using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Angebote.Commands.RecordAngebotDecision;
using RenoTrack.Application.Angebote.Commands.RecordAngebotDecisionByStaff;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Application.Tests.Angebote.Commands.RecordAngebotDecisionByStaff;

public class RecordAngebotDecisionByStaffCommandHandlerTests
{
    private const int OwningInspectorId = 5;
    private const int AdminId = 2;

    private readonly FakeAngebotRepository _angebotRepository = new();
    private readonly FakeLeadRepository _leadRepository = new();
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly FakeAuditService _auditService = new();
    private readonly FakeEmailSender _emailSender = new();
    private readonly RecordAngebotDecisionByStaffCommandHandler _handler;

    public RecordAngebotDecisionByStaffCommandHandlerTests()
    {
        _handler = new RecordAngebotDecisionByStaffCommandHandler(
            new RecordAngebotDecisionByStaffCommandValidator(),
            _angebotRepository,
            _leadRepository,
            _unitOfWork,
            _auditService,
            _emailSender);
    }

    private (Angebot Angebot, Lead Lead) SeedSent(bool send = true)
    {
        var lead = _leadRepository.Seed(Lead.Create("Jane Doe", "0176 1234567", "jane@example.com", LeadSource.Website));
        lead.MarkInspectionScheduled();
        lead.MarkInspectionDone();
        lead.MarkAngebotInProgress();

        var angebot = _angebotRepository.Seed(Angebot.Create(lead.Id, inspectionId: null, "ANG-2026-00001", OwningInspectorId));
        var section = angebot.AddSection("Pos. 1", 1);
        angebot.AddItemToSection(section, "Item", 1m, ItemUnit.Piece(), Money.FromExact(10.00m), VatRate.Standard);
        angebot.SubmitForReview();
        angebot.Approve(AdminId);
        if (send)
        {
            angebot.Send();
            lead.MarkAngebotSent();
        }

        return (angebot, lead);
    }

    private Task<Application.Angebote.Dtos.AngebotDto> Record(Angebot angebot, CustomerDecision decision, string? reason = null) =>
        _handler.HandleAsync(new RecordAngebotDecisionByStaffCommand(angebot.Id, decision, reason, AdminId), CancellationToken.None);

    [Fact]
    public async Task AnApprovalWinsTheLead()
    {
        var (angebot, lead) = SeedSent();

        var result = await Record(angebot, CustomerDecision.Approve);

        Assert.Equal(AngebotStatus.CustomerApproved, result.Status);
        Assert.Equal(LeadStatus.Won, lead.Status);
        Assert.Equal(1, _unitOfWork.SaveChangesCallCount);
        Assert.True(Assert.Single(_emailSender.AngebotDecisionNotifications).Approved);
    }

    [Fact]
    public async Task ARejectionLosesTheLeadAndKeepsTheReason()
    {
        var (angebot, lead) = SeedSent();

        var result = await Record(angebot, CustomerDecision.Reject, "  Zu teuer.  ");

        Assert.Equal(AngebotStatus.CustomerRejected, result.Status);
        Assert.Equal("Zu teuer.", angebot.DecisionReason);
        Assert.Equal(LeadStatus.Lost, lead.Status);
    }

    [Fact]
    public async Task TheAuditNamesTheAdmin()
    {
        var (angebot, lead) = SeedSent();

        await Record(angebot, CustomerDecision.Approve);

        var call = Assert.Single(_auditService.Calls);
        Assert.Equal(AuditAction.AngebotCustomerApproved, call.Action);
        Assert.Equal(lead.Id, call.EntityId);
        Assert.Equal(AdminId, call.PerformedByUserId);
        Assert.Contains("recorded by staff", call.Details);
    }

    [Fact]
    public async Task AnAngebotNotYetSentIsRefusedAndNothingIsSaved()
    {
        var (angebot, _) = SeedSent(send: false);

        await Assert.ThrowsAsync<InvalidOperationException>(() => Record(angebot, CustomerDecision.Approve));

        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
        Assert.Empty(_emailSender.AngebotDecisionNotifications);
    }

    [Fact]
    public async Task ADecidedAngebotCannotBeDecidedAgain()
    {
        var (angebot, _) = SeedSent();
        await Record(angebot, CustomerDecision.Reject);

        await Assert.ThrowsAsync<InvalidOperationException>(() => Record(angebot, CustomerDecision.Approve));

        Assert.Equal(AngebotStatus.CustomerRejected, angebot.Status);
    }

    [Fact]
    public async Task AReasonWithAnApprovalIsRefused()
    {
        var (angebot, _) = SeedSent();

        await Assert.ThrowsAsync<ValidationException>(() => Record(angebot, CustomerDecision.Approve, "Gern."));

        Assert.Equal(AngebotStatus.Sent, angebot.Status);
    }
}
