using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Inspections.Commands.RescheduleInspection;
using RenoTrack.Application.Inspections.Dtos;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Inspections.Commands.RescheduleInspection;

/// <summary>
/// Moving an appointment (FR-2.3, D121). The disqualified Lead is covered with every other Inspection
/// write in <see cref="DisqualifiedLeadInspectionTests"/>.
/// </summary>
public class RescheduleInspectionCommandHandlerTests
{
    private const int InspectorId = 5;
    private const int AdminId = 9;
    private static readonly DateTime Old = new(2027, 3, 26, 9, 0, 0);
    private static readonly DateTime New = new(2027, 3, 29, 14, 30, 0);

    private readonly FakeLeadRepository _leads = new();
    private readonly FakeInspectionRepository _inspections = new();
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly FakeAuditService _audit = new();

    private Task<InspectionDto> MoveAsync(int id, DateTime? to = null, DateTime? expected = null, int adminId = AdminId) =>
        new RescheduleInspectionCommandHandler(
                new RescheduleInspectionCommandValidator(), _inspections, _leads, _unitOfWork, _audit)
            .HandleAsync(new RescheduleInspectionCommand(id, to ?? New, expected ?? Old, adminId), default);

    private (Lead Lead, Inspection Inspection) Seed()
    {
        var lead = _leads.Seed(Lead.Create("Jane Doe", "0176 1234567", "jane@example.com", LeadSource.Phone));
        lead.AssignInspector(InspectorId);
        lead.MarkInspectionScheduled();
        return (lead, _inspections.Seed(Inspection.Schedule(lead.Id, Old, InspectorId)));
    }

    private void AssertNothingHappened(Inspection inspection)
    {
        Assert.Equal(Old, inspection.ScheduledAt);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task Moves_the_same_visit_and_changes_nothing_else()
    {
        var (lead, inspection) = Seed();
        inspection.UpdateNotes("Schlüssel beim Nachbarn");
        inspection.AddPhoto("inspections/1/a.jpg");

        // The acting Admin is not the assigned Inspector, and needs to be nobody else: Admin F.
        var result = await MoveAsync(inspection.Id);

        Assert.Equal((inspection.Id, lead.Id, New), (result.Id, result.LeadId, result.ScheduledAt));
        Assert.Equal((InspectorId, "Schlüssel beim Nachbarn"), (result.InspectorId, result.Notes));
        Assert.Null(result.CompletedAt);
        Assert.Single(inspection.Photos);
        Assert.Equal((LeadStatus.InspectionScheduled, (int?)InspectorId), (lead.Status, lead.AssignedInspectorId));
        Assert.Empty(_inspections.AddedInspections);
        Assert.Equal(1, _unitOfWork.SaveChangesCallCount);
        Assert.Same(lead, Assert.Single(_leads.CommitRefusedIfStatusChanged));
    }

    [Fact]
    public async Task A_past_date_is_allowed_as_in_scheduling()
    {
        var (_, inspection) = Seed();

        await MoveAsync(inspection.Id, to: new DateTime(2020, 1, 2, 8, 0, 0));

        Assert.Equal(new DateTime(2020, 1, 2, 8, 0, 0), inspection.ScheduledAt);
    }

    /// <summary>Once, after the commit, with both times, the acting Admin and no contact data.</summary>
    [Fact]
    public async Task Audits_the_move_against_the_lead_after_the_commit()
    {
        var (lead, inspection) = Seed();
        var auditedBeforeCommit = -1;
        _unitOfWork.OnSaveChanges = () => auditedBeforeCommit = _audit.Calls.Count;

        await MoveAsync(inspection.Id);

        Assert.Equal(0, auditedBeforeCommit);
        Assert.Equal(
            new RecordedAuditCall(
                "Lead", lead.Id, AuditAction.InspectionRescheduled, AdminId, "From=2027-03-26T09:00:00; To=2027-03-29T14:30:00"),
            Assert.Single(_audit.Calls));
    }

    [Fact]
    public async Task A_move_that_loses_the_race_at_its_commit_is_not_audited()
    {
        var (_, inspection) = Seed();
        _unitOfWork.SaveFailure = new ConflictException(ConflictException.ConcurrentChangeMessage);

        await Assert.ThrowsAsync<ConflictException>(() => MoveAsync(inspection.Id));

        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task An_outdated_expected_appointment_is_refused()
    {
        var (_, inspection) = Seed();

        var exception = await Assert.ThrowsAsync<ConflictException>(
            () => MoveAsync(inspection.Id, expected: Old.AddTicks(1)));

        Assert.Equal(ConflictException.ConcurrentChangeMessage, exception.Message);
        AssertNothingHappened(inspection);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_completed_visit_is_refused_and_reopening_it_does_not_help(bool reopened)
    {
        var (lead, inspection) = Seed();
        inspection.Complete();
        lead.MarkInspectionDone();
        if (reopened)
        {
            inspection.Reopen();
        }

        await Assert.ThrowsAsync<InvalidOperationException>(() => MoveAsync(inspection.Id));

        AssertNothingHappened(inspection);
    }

    [Fact]
    public async Task An_unknown_inspection_is_not_found_without_naming_the_id()
    {
        var exception = await Assert.ThrowsAsync<NotFoundException>(() => MoveAsync(987654));

        Assert.DoesNotContain("987654", exception.Message);
    }

    [Fact]
    public async Task An_unchanged_time_is_a_validation_error()
    {
        var (_, inspection) = Seed();

        var exception = await Assert.ThrowsAsync<ValidationException>(() => MoveAsync(inspection.Id, to: Old));

        Assert.Equal("ScheduledAt", Assert.Single(exception.Errors).PropertyName);
        AssertNothingHappened(inspection);
    }

    [Fact]
    public async Task Missing_values_are_validation_errors()
    {
        var (_, inspection) = Seed();

        await Assert.ThrowsAsync<ValidationException>(() => MoveAsync(inspection.Id, to: default(DateTime)));
        await Assert.ThrowsAsync<ValidationException>(() => MoveAsync(inspection.Id, expected: default(DateTime)));
        await Assert.ThrowsAsync<ValidationException>(() => MoveAsync(inspection.Id, adminId: 0));

        AssertNothingHappened(inspection);
    }
}
