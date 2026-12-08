using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Leads.Commands.DisqualifyLead;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Leads.Commands.DisqualifyLead;

public class DisqualifyLeadCommandHandlerTests
{
    private const int AdminId = 3;
    private static readonly DateTimeOffset Now = new(2026, 12, 8, 9, 30, 0, TimeSpan.Zero);

    private readonly FakeLeadRepository _leads = new();
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly FakeAuditService _audit = new();
    private readonly DisqualifyLeadCommandHandler _handler;

    public DisqualifyLeadCommandHandlerTests()
    {
        _handler = new DisqualifyLeadCommandHandler(
            new DisqualifyLeadCommandValidator(), _leads, new FakeTimeProvider(Now), _unitOfWork, _audit);
    }

    private Lead SeedLead(bool scheduled = false)
    {
        var lead = _leads.Seed(Lead.Create("Jane Doe", "0176 1234567", "jane@example.com", LeadSource.Website));
        if (scheduled)
        {
            lead.MarkInspectionScheduled();
        }

        return lead;
    }

    [Fact]
    public async Task Disqualifies_SavesOnce_AndReturnsReasonAndTime()
    {
        var lead = SeedLead();

        var result = await _handler.HandleAsync(
            new(lead.Id, LeadDisqualificationReason.Duplicate, LeadStatus.New, AdminId), default);

        Assert.Equal(LeadStatus.Disqualified, result.Status);
        Assert.Equal(LeadDisqualificationReason.Duplicate, result.DisqualificationReason);
        Assert.Equal(Now.UtcDateTime, result.DisqualifiedAt);
        Assert.Equal(1, _unitOfWork.SaveChangesCallCount);
    }

    /// <summary>The exact details string, so no contact data can slip into it.</summary>
    [Fact]
    public async Task Audits_AgainstTheLead_WithTheStatusItLeftAndTheReasonOnly()
    {
        var lead = SeedLead(scheduled: true);

        await _handler.HandleAsync(
            new(lead.Id, LeadDisqualificationReason.CustomerWithdrew, LeadStatus.InspectionScheduled, AdminId), default);

        Assert.Equal(
            new RecordedAuditCall(
                "Lead", lead.Id, AuditAction.LeadDisqualified, AdminId, "From=InspectionScheduled; Reason=CustomerWithdrew"),
            Assert.Single(_audit.Calls));
    }

    /// <summary>
    /// The transition itself would be legal. What is wrong is that the Admin never saw the visit
    /// they would be discarding.
    /// </summary>
    [Fact]
    public async Task AnOutdatedExpectedStatus_IsAConflict_AndChangesNothing()
    {
        var lead = SeedLead(scheduled: true);

        var exception = await Assert.ThrowsAsync<ConflictException>(() => _handler.HandleAsync(
            new(lead.Id, LeadDisqualificationReason.Duplicate, LeadStatus.New, AdminId), default));

        Assert.Equal(ConflictException.ConcurrentChangeMessage, exception.Message);
        Assert.Equal(LeadStatus.InspectionScheduled, lead.Status);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task AFreshRequestOnAnAlreadyDisqualifiedLead_IsRefusedByTheDomain()
    {
        var lead = SeedLead();
        lead.Disqualify(LeadDisqualificationReason.Duplicate, Now.UtcDateTime);

        await Assert.ThrowsAsync<InvalidOperationException>(() => _handler.HandleAsync(
            new(lead.Id, LeadDisqualificationReason.SpamOrInvalid, LeadStatus.Disqualified, AdminId), default));

        Assert.Equal(LeadDisqualificationReason.Duplicate, lead.DisqualificationReason);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
    }

    [Fact]
    public async Task ALostRace_WritesNoAuditEntry()
    {
        var lead = SeedLead();
        _unitOfWork.SaveFailure = new ConflictException(ConflictException.ConcurrentChangeMessage);

        await Assert.ThrowsAsync<ConflictException>(() => _handler.HandleAsync(
            new(lead.Id, LeadDisqualificationReason.Duplicate, LeadStatus.New, AdminId), default));

        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task AnUnknownLead_IsNotFound_WithoutNamingTheId()
    {
        var exception = await Assert.ThrowsAsync<NotFoundException>(() => _handler.HandleAsync(
            new(4711, LeadDisqualificationReason.Duplicate, LeadStatus.New, AdminId), default));

        Assert.DoesNotContain("4711", exception.Message);
    }

    [Theory]
    [InlineData(0, 0, 0, AdminId)]
    [InlineData(1, 99, 0, AdminId)]
    [InlineData(1, 0, 99, AdminId)]
    [InlineData(1, 0, 0, 0)]
    public async Task AMalformedCommand_IsRejectedByTheValidator(int leadId, int reason, int expectedStatus, int adminId)
    {
        SeedLead();

        await Assert.ThrowsAsync<ValidationException>(() => _handler.HandleAsync(
            new(leadId, (LeadDisqualificationReason)reason, (LeadStatus)expectedStatus, adminId), default));
    }
}
