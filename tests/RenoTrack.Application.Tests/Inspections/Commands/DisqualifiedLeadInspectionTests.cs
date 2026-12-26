using Microsoft.Extensions.Logging.Abstractions;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Inspections.Commands.CompleteInspection;
using RenoTrack.Application.Inspections.Commands.ReassignInspection;
using RenoTrack.Application.Inspections.Commands.ReopenInspection;
using RenoTrack.Application.Inspections.Commands.RescheduleInspection;
using RenoTrack.Application.Inspections.Commands.UpdateInspectionNotes;
using RenoTrack.Application.Inspections.Commands.UploadInspectionPhoto;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Inspections.Commands;

/// <summary>
/// No work continues on the Inspection of a disqualified Lead (BR-16, D120). The rule spans two
/// aggregates, so it is tested where they are coordinated (CLAUDE.md §23).
/// </summary>
public class DisqualifiedLeadInspectionTests
{
    private const int InspectorId = 5;

    private readonly FakeLeadRepository _leads = new();
    private readonly FakeInspectionRepository _inspections = new();
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly FakeAuditService _audit = new();
    private readonly FakeFileStorage _storage = new();

    private Inspection SeedInspection(bool completed, bool disqualified = true)
    {
        var lead = _leads.Seed(Lead.Create("Jane Doe", "0176 1234567", "jane@example.com", LeadSource.Phone));
        lead.AssignInspector(InspectorId);
        lead.MarkInspectionScheduled();

        var inspection = _inspections.Seed(Inspection.Schedule(lead.Id, DateTime.UtcNow.AddDays(1), InspectorId));
        if (completed)
        {
            inspection.Complete();
            lead.MarkInspectionDone();
        }

        if (disqualified)
        {
            lead.Disqualify(LeadDisqualificationReason.CustomerWithdrew, DateTime.UtcNow);
        }

        return inspection;
    }

    private Task NotesAsync(int id) => new UpdateInspectionNotesCommandHandler(
            new UpdateInspectionNotesCommandValidator(), _inspections, _leads, _unitOfWork, new OwnershipValidator())
        .HandleAsync(new UpdateInspectionNotesCommand(id, "late note", InspectorId), default);

    private Task PhotoAsync(int id) => new UploadInspectionPhotoCommandHandler(
            new UploadInspectionPhotoCommandValidator(), _inspections, _leads,
            new PhotoWriter(_storage, _unitOfWork, NullLogger<PhotoWriter>.Instance), new OwnershipValidator())
        .HandleAsync(new UploadInspectionPhotoCommand(id, TestPhotos.Jpeg(), null, InspectorId), default);

    private Task CompleteAsync(int id) => new CompleteInspectionCommandHandler(
            new CompleteInspectionCommandValidator(), _inspections, _leads, _unitOfWork, _audit, new OwnershipValidator())
        .HandleAsync(new CompleteInspectionCommand(id, InspectorId), default);

    private Task ReopenAsync(int id) => new ReopenInspectionCommandHandler(
            new ReopenInspectionCommandValidator(), _inspections, _leads, _unitOfWork, new OwnershipValidator(), _audit)
        .HandleAsync(new ReopenInspectionCommand(id, InspectorId), default);

    private Task ReassignAsync(int id) => new ReassignInspectionCommandHandler(
            new ReassignInspectionCommandValidator(), _inspections, _leads, new FakeUserQueries(), _unitOfWork, _audit)
        .HandleAsync(new ReassignInspectionCommand(id, 6, 1), default);

    private async Task RescheduleAsync(int id)
    {
        var current = (await _inspections.GetByIdAsync(id, default))!.ScheduledAt;
        await new RescheduleInspectionCommandHandler(
                new RescheduleInspectionCommandValidator(), _inspections, _leads, _unitOfWork, _audit)
            .HandleAsync(new RescheduleInspectionCommand(id, current.AddDays(1), current, 1), default);
    }

    private Task ActAsync(string action, int id) => action switch
    {
        "notes" => NotesAsync(id),
        "photo" => PhotoAsync(id),
        "complete" => CompleteAsync(id),
        "reopen" => ReopenAsync(id),
        "reassign" => ReassignAsync(id),
        "reschedule" => RescheduleAsync(id),
        _ => throw new ArgumentOutOfRangeException(nameof(action)),
    };

    [Theory]
    [InlineData("notes")]
    [InlineData("photo")]
    [InlineData("complete")]
    [InlineData("reopen")]
    [InlineData("reassign")]
    [InlineData("reschedule")]
    public async Task EveryInspectionWrite_IsRefused_AndLeavesNothingBehind(string action)
    {
        // A reopening needs a completed visit; everything else an open one. So BR-16 is the only
        // rule left that can refuse.
        var inspection = SeedInspection(completed: action == "reopen");
        var (completedAt, scheduledAt) = (inspection.CompletedAt, inspection.ScheduledAt);

        var exception = await Assert.ThrowsAsync<InvalidOperationException>(() => ActAsync(action, inspection.Id));

        Assert.Contains("BR-16", exception.Message);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
        Assert.Empty(_audit.Calls);
        Assert.Empty(_storage.SavedFiles);
        Assert.Empty(inspection.Photos);
        Assert.Null(inspection.Notes);
        Assert.Equal(completedAt, inspection.CompletedAt);
        Assert.Equal(scheduledAt, inspection.ScheduledAt);
        Assert.Equal(InspectorId, inspection.InspectorId);
    }

    /// <summary>
    /// The control: the same calls succeed when the Lead is not disqualified, and each ties its
    /// commit to the status it has just checked.
    /// </summary>
    [Theory]
    [InlineData("notes")]
    [InlineData("photo")]
    [InlineData("complete")]
    [InlineData("reopen")]
    [InlineData("reassign")]
    [InlineData("reschedule")]
    public async Task TheSameWrites_SucceedOnAnOpenLead(string action)
    {
        var inspection = SeedInspection(completed: action == "reopen", disqualified: false);

        await ActAsync(action, inspection.Id);

        Assert.Equal(1, _unitOfWork.SaveChangesCallCount);
        Assert.Equal(inspection.LeadId, Assert.Single(_leads.CommitRefusedIfStatusChanged).Id);
    }
}
