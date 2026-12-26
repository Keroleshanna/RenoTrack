using System.Globalization;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using RenoTrack.Application.Angebote.Commands.CreateAngebot;
using RenoTrack.Application.Angebote.Commands.DuplicateAngebot;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Inspections.Commands.CompleteInspection;
using RenoTrack.Application.Inspections.Commands.ReassignInspection;
using RenoTrack.Application.Inspections.Commands.ReopenInspection;
using RenoTrack.Application.Inspections.Commands.RescheduleInspection;
using RenoTrack.Application.Inspections.Commands.ScheduleInspection;
using RenoTrack.Application.Inspections.Commands.UpdateInspectionNotes;
using RenoTrack.Application.Inspections.Commands.UploadInspectionPhoto;
using RenoTrack.Application.Leads.Commands.DisqualifyLead;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.Persistence.Repositories;

namespace RenoTrack.Infrastructure.Tests.Persistence;

/// <summary>
/// Two writers move the same Lead at the same moment (<b>D120</b>), through the real handlers,
/// repositories, <see cref="UnitOfWork"/> and LocalDB. Exactly one may win; the loser is always the
/// <see cref="ConflictException"/> the API maps to 409, and leaves nothing behind.
/// </summary>
/// <remarks>
/// <para>
/// <b>Staged, not hoped for.</b> Each writer is held at its commit until both have passed every guard,
/// so "both saw the Lead in the same status" is a property of the test. An unstaged race would mostly
/// serialise itself and pass without the token.
/// </para>
/// <para>
/// <b>Run with <c>READ_COMMITTED_SNAPSHOT</c> on and off.</b> EF creates a database with it on, a
/// DBA's <c>CREATE DATABASE</c> leaves it off, and only then do reads take locks that could turn a
/// race into a deadlock, which would surface as a 500.
/// </para>
/// </remarks>
[Collection("Infrastructure Database")]
public sealed class LeadConcurrencyTests(RenoTrackDbContextFixture fixture) : IAsyncLifetime
{
    private const int Rounds = 10;

    public static TheoryData<string> SnapshotSettings => new() { "ON", "OFF" };

    public Task InitializeAsync() => Task.CompletedTask;

    /// <summary>The database is shared by the whole collection: leave it as EF created it.</summary>
    public Task DisposeAsync() => SetSnapshotAsync("ON");

    [Theory]
    [MemberData(nameof(SnapshotSettings))]
    public Task Disqualify_against_scheduling_a_visit(string snapshot) => RaceAsync(snapshot, async () =>
    {
        var (leadId, userId, _) = await SeedAsync(LeadStatus.New);

        var scheduled = await RaceOnceAsync(
            leadId,
            (context, unitOfWork) => DisqualifyAsync(context, unitOfWork, leadId, LeadStatus.New, userId),
            (context, unitOfWork) => new ScheduleInspectionCommandHandler(
                    new ScheduleInspectionCommandValidator(), new LeadRepository(context), new InspectionRepository(context),
                    new AnyoneIsAnInspector(), unitOfWork, Audit(context))
                .HandleAsync(new ScheduleInspectionCommand(leadId, DateTime.UtcNow.AddDays(1), userId, userId), default));

        await AssertConsistentAsync(
            leadId, scheduled, LeadStatus.InspectionScheduled, AuditAction.InspectionScheduled, inspections: scheduled ? 1 : 0, angebote: 0);
    });

    [Theory]
    [MemberData(nameof(SnapshotSettings))]
    public Task Disqualify_against_completing_the_visit(string snapshot) => RaceAsync(snapshot, async () =>
    {
        var (leadId, userId, inspectionId) = await SeedAsync(LeadStatus.InspectionScheduled);

        var completed = await RaceOnceAsync(
            leadId,
            (context, unitOfWork) => DisqualifyAsync(context, unitOfWork, leadId, LeadStatus.InspectionScheduled, userId),
            (context, unitOfWork) => new CompleteInspectionCommandHandler(
                    new CompleteInspectionCommandValidator(), new InspectionRepository(context), new LeadRepository(context),
                    unitOfWork, Audit(context), new OwnershipValidator())
                .HandleAsync(new CompleteInspectionCommand(inspectionId, userId), default));

        await AssertConsistentAsync(
            leadId, completed, LeadStatus.InspectionDone, AuditAction.InspectionDone, inspections: 1, angebote: 0);

        // The loser's half that lives on another row must have rolled back with it.
        await using var context = fixture.CreateContext();
        Assert.Equal(completed, (await context.Inspections.SingleAsync(i => i.Id == inspectionId)).CompletedAt is not null);
    });

    [Theory]
    [MemberData(nameof(SnapshotSettings))]
    public Task Disqualify_against_creating_an_Angebot(string snapshot) => RaceAsync(snapshot, async () =>
    {
        var (leadId, userId, _) = await SeedAsync(LeadStatus.InspectionDone);

        var created = await RaceOnceAsync(
            leadId,
            (context, unitOfWork) => DisqualifyAsync(context, unitOfWork, leadId, LeadStatus.InspectionDone, userId),
            (context, unitOfWork) => CreateAngebotAsync(context, unitOfWork, leadId, userId));

        await AssertConsistentAsync(
            leadId, created, LeadStatus.AngebotInProgress, AuditAction.AngebotCreated, inspections: 1, angebote: created ? 1 : 0);
    });

    [Theory]
    [MemberData(nameof(SnapshotSettings))]
    public Task Disqualify_against_duplicating_an_Angebot(string snapshot) => RaceAsync(snapshot, async () =>
    {
        var (leadId, userId, _) = await SeedAsync(LeadStatus.InspectionDone);
        var sourceId = await SeedSourceAngebotAsync(userId);

        var duplicated = await RaceOnceAsync(
            leadId,
            (context, unitOfWork) => DisqualifyAsync(context, unitOfWork, leadId, LeadStatus.InspectionDone, userId),
            (context, unitOfWork) => new DuplicateAngebotCommandHandler(
                    new DuplicateAngebotCommandValidator(), new LeadRepository(context), new AngebotRepository(context),
                    new FarFutureNumbers(context), new OwnershipValidator(), unitOfWork, Audit(context))
                .HandleAsync(new DuplicateAngebotCommand(sourceId, leadId, userId), default));

        await AssertConsistentAsync(
            leadId, duplicated, LeadStatus.AngebotInProgress, AuditAction.AngebotCreated, inspections: 1, angebote: duplicated ? 1 : 0);
    });

    [Theory]
    [MemberData(nameof(SnapshotSettings))]
    public Task Two_Admins_disqualifying_the_same_Lead(string snapshot) => RaceAsync(snapshot, async () =>
    {
        var (leadId, userId, _) = await SeedAsync(LeadStatus.New);

        var secondWon = await RaceOnceAsync(
            leadId,
            (context, unitOfWork) => DisqualifyAsync(context, unitOfWork, leadId, LeadStatus.New, userId),
            (context, unitOfWork) => DisqualifyAsync(
                context, unitOfWork, leadId, LeadStatus.New, userId, LeadDisqualificationReason.SpamOrInvalid));

        await using var context = fixture.CreateContext();
        var lead = await context.Leads.SingleAsync(l => l.Id == leadId);
        Assert.Equal(LeadStatus.Disqualified, lead.Status);
        Assert.Equal(
            secondWon ? LeadDisqualificationReason.SpamOrInvalid : LeadDisqualificationReason.Duplicate,
            lead.DisqualificationReason);
        Assert.Single(await AuditActionsAsync(context, leadId));
    });

    /// <summary>
    /// The race that existed before D120: both requests passed "no active Angebot yet", and one Lead
    /// ended up with two. Closed by the Lead's token alone, with no Angebot mechanism of its own.
    /// </summary>
    [Theory]
    [MemberData(nameof(SnapshotSettings))]
    public Task Two_simultaneous_Angebot_creations_leave_exactly_one(string snapshot) => RaceAsync(snapshot, async () =>
    {
        var (leadId, userId, _) = await SeedAsync(LeadStatus.InspectionDone);

        await RaceOnceAsync(
            leadId,
            (context, unitOfWork) => CreateAngebotAsync(context, unitOfWork, leadId, userId),
            (context, unitOfWork) => CreateAngebotAsync(context, unitOfWork, leadId, userId));

        await using var context = fixture.CreateContext();
        Assert.Equal(1, await context.Angebote.CountAsync(a => a.LeadId == leadId));
        Assert.Equal(LeadStatus.AngebotInProgress, (await context.Leads.SingleAsync(l => l.Id == leadId)).Status);
        Assert.Equal([AuditAction.AngebotCreated], await AuditActionsAsync(context, leadId));
    });

    /// <summary>
    /// Why the token is the status and not a counter: correcting a phone number must never make a
    /// customer's answer fail. The edit can lose; the transition cannot.
    /// </summary>
    [Fact]
    public async Task A_contact_edit_never_makes_a_transition_fail_but_can_lose_to_one()
    {
        var (leadId, _, _) = await SeedAsync(LeadStatus.New);

        await using var transition = fixture.CreateContext();
        await using var earlyEdit = fixture.CreateContext();
        await using var lateEdit = fixture.CreateContext();
        var moving = await transition.Leads.SingleAsync(l => l.Id == leadId);
        var early = await earlyEdit.Leads.SingleAsync(l => l.Id == leadId);
        var late = await lateEdit.Leads.SingleAsync(l => l.Id == leadId);

        early.UpdateContactDetails("Early", "0176 1", "early@example.invalid", null);
        await new UnitOfWork(earlyEdit).SaveChangesAsync(default);

        moving.MarkInspectionScheduled();
        await new UnitOfWork(transition).SaveChangesAsync(default);

        late.UpdateContactDetails("Late", "0176 2", "late@example.invalid", null);
        await Assert.ThrowsAsync<ConflictException>(() => new UnitOfWork(lateEdit).SaveChangesAsync(default));

        await using var read = fixture.CreateContext();
        var stored = await read.Leads.SingleAsync(l => l.Id == leadId);
        Assert.Equal((LeadStatus.InspectionScheduled, "Early"), (stored.Status, stored.Name));
    }

    // ---- Work on the visit, which by itself never writes the Lead (BR-16) ------------------------

    public static TheoryData<string, string> VisitActions
    {
        get
        {
            var data = new TheoryData<string, string>();
            foreach (var action in new[] { "notes", "photo", "reopen", "complete again", "reassign", "reschedule" })
            {
                data.Add(action, "ON");
                data.Add(action, "OFF");
            }

            return data;
        }
    }

    /// <summary>Both have passed the status check; then the disqualification commits first.</summary>
    [Theory]
    [MemberData(nameof(VisitActions))]
    public Task A_visit_action_overtaken_by_a_disqualification_is_refused_and_leaves_nothing(string action, string snapshot) =>
        RaceAsync(snapshot, async () =>
        {
            var visit = await SeedVisitAsync(action);
            var before = await VisitStateAsync(visit.InspectionId);
            var files = new MemoryFiles();

            var (disqualified, acted) = await InOrderAsync(
                (context, unitOfWork) => DisqualifyAsync(context, unitOfWork, visit.LeadId, visit.LeadStatus, visit.InspectorId),
                (context, unitOfWork) => ActAsync(action, context, unitOfWork, visit, files));

            Assert.Null(disqualified);
            Assert.True(acted is ConflictException, $"'{action}' was not refused: {acted?.ToString() ?? "it was saved after the disqualification"}");
            Assert.Equal(ConflictException.ConcurrentChangeMessage, acted!.Message);
            Assert.Equal(before, await VisitStateAsync(visit.InspectionId));
            Assert.Empty(files.Stored);

            await using var context = fixture.CreateContext();
            Assert.Equal(LeadStatus.Disqualified, (await context.Leads.SingleAsync(l => l.Id == visit.LeadId)).Status);
            Assert.Equal([AuditAction.LeadDisqualified], await AuditActionsAsync(context, visit.LeadId));
        });

    /// <summary>
    /// The other order is an ordinary one: the work was finished before the Lead was disqualified,
    /// so it stays, and it does not make the Admin's disqualification fail.
    /// </summary>
    [Theory]
    [MemberData(nameof(VisitActions))]
    public Task A_visit_action_that_commits_first_stays_and_the_disqualification_follows(string action, string snapshot) =>
        RaceAsync(snapshot, async () =>
        {
            var visit = await SeedVisitAsync(action);
            var before = await VisitStateAsync(visit.InspectionId);

            var (acted, disqualified) = await InOrderAsync(
                (context, unitOfWork) => ActAsync(action, context, unitOfWork, visit, new MemoryFiles()),
                (context, unitOfWork) => DisqualifyAsync(context, unitOfWork, visit.LeadId, visit.LeadStatus, visit.InspectorId));

            Assert.Null(acted);
            Assert.Null(disqualified);
            Assert.NotEqual(before, await VisitStateAsync(visit.InspectionId));

            await using var context = fixture.CreateContext();
            Assert.Equal(LeadStatus.Disqualified, (await context.Leads.SingleAsync(l => l.Id == visit.LeadId)).Status);
        });

    /// <summary>Released together, so SQL Server decides. Never a deadlock, never half a result.</summary>
    [Theory]
    [MemberData(nameof(VisitActions))]
    public Task A_visit_action_released_together_with_a_disqualification_is_all_or_nothing(string action, string snapshot) =>
        RaceAsync(snapshot, async () =>
        {
            var visit = await SeedVisitAsync(action);
            var before = await VisitStateAsync(visit.InspectionId);
            var files = new MemoryFiles();

            var (disqualified, acted) = await TogetherAsync(
                (context, unitOfWork) => DisqualifyAsync(context, unitOfWork, visit.LeadId, visit.LeadStatus, visit.InspectorId),
                (context, unitOfWork) => ActAsync(action, context, unitOfWork, visit, files));

            Assert.Null(disqualified);
            Assert.True(acted is null or ConflictException, $"'{action}': {acted}");
            Assert.Equal(acted is null, before != await VisitStateAsync(visit.InspectionId));
            Assert.Equal(acted is null && action == "photo" ? 1 : 0, files.Stored.Count);

            await using var context = fixture.CreateContext();
            Assert.Equal(LeadStatus.Disqualified, (await context.Leads.SingleAsync(l => l.Id == visit.LeadId)).Status);
        });

    /// <summary>The check compares the status and never changes it, so work on one visit does not collide with itself.</summary>
    [Fact]
    public async Task Two_photos_saved_at_the_same_moment_are_both_kept()
    {
        var visit = await SeedVisitAsync("photo");
        var files = new MemoryFiles();

        var (first, second) = await TogetherAsync(
            (context, unitOfWork) => ActAsync("photo", context, unitOfWork, visit, files),
            (context, unitOfWork) => ActAsync("photo", context, unitOfWork, visit, files));

        Assert.Null(first);
        Assert.Null(second);
        Assert.Equal(2, (await VisitStateAsync(visit.InspectionId)).Photos);
    }

    // ---- Moving the appointment (D121) -----------------------------------------------------------

    private static readonly DateTime MovedTo = new(2027, 5, 3, 9, 0, 0);

    /// <summary>The token on <c>Inspections.ScheduledAt</c>: neither move changes the Lead's status.</summary>
    [Theory]
    [MemberData(nameof(SnapshotSettings))]
    public Task Two_moves_from_the_same_appointment_leave_exactly_one(string snapshot) => RaceAsync(snapshot, async () =>
    {
        var visit = await SeedVisitAsync("reschedule");

        var secondWon = await RaceOnceAsync(
            visit.LeadId,
            (context, unitOfWork) => MoveAsync(context, unitOfWork, visit, MovedTo),
            (context, unitOfWork) => MoveAsync(context, unitOfWork, visit, MovedTo.AddDays(1)));

        Assert.Equal(secondWon ? MovedTo.AddDays(1) : MovedTo, (await VisitStateAsync(visit.InspectionId)).ScheduledAt);
        await using var context = fixture.CreateContext();
        Assert.Equal([AuditAction.InspectionRescheduled], await AuditActionsAsync(context, visit.LeadId));
    });

    [Theory]
    [MemberData(nameof(SnapshotSettings))]
    public Task A_move_overtaken_by_the_completion_is_refused(string snapshot) => RaceAsync(snapshot, async () =>
    {
        var visit = await SeedVisitAsync("reschedule");

        var (completed, moved) = await InOrderAsync(
            (context, unitOfWork) => ActAsync("complete", context, unitOfWork, visit, new MemoryFiles()),
            (context, unitOfWork) => MoveAsync(context, unitOfWork, visit, MovedTo));

        Assert.Null(completed);
        Assert.True(moved is ConflictException, $"The move was not refused: {moved?.ToString() ?? "it was saved after the completion"}");
        var state = await VisitStateAsync(visit.InspectionId);
        Assert.Equal(visit.ScheduledAt, state.ScheduledAt);
        Assert.NotNull(state.CompletedAt);

        await using var context = fixture.CreateContext();
        Assert.Equal([AuditAction.InspectionDone], await AuditActionsAsync(context, visit.LeadId));
    });

    /// <summary>
    /// Both stand once the completion has read the new appointment. One that had loaded the old
    /// appointment is refused first, and changes nothing.
    /// </summary>
    [Theory]
    [MemberData(nameof(SnapshotSettings))]
    public Task A_move_that_commits_first_stays_and_the_completion_follows(string snapshot) => RaceAsync(snapshot, async () =>
    {
        var visit = await SeedVisitAsync("reschedule");

        var (moved, outdated) = await InOrderAsync(
            (context, unitOfWork) => MoveAsync(context, unitOfWork, visit, MovedTo),
            (context, unitOfWork) => ActAsync("complete", context, unitOfWork, visit, new MemoryFiles()));

        Assert.Null(moved);
        Assert.IsType<ConflictException>(outdated);
        Assert.Null((await VisitStateAsync(visit.InspectionId)).CompletedAt);

        await using (var fresh = fixture.CreateContext())
        {
            await ActAsync("complete", fresh, new UnitOfWork(fresh), visit, new MemoryFiles());
        }

        var state = await VisitStateAsync(visit.InspectionId);
        Assert.Equal(MovedTo, state.ScheduledAt);
        Assert.NotNull(state.CompletedAt);

        await using var context = fixture.CreateContext();
        Assert.Equal(LeadStatus.InspectionDone, (await context.Leads.SingleAsync(l => l.Id == visit.LeadId)).Status);
        Assert.Equal(
            [AuditAction.InspectionRescheduled, AuditAction.InspectionDone], await AuditActionsAsync(context, visit.LeadId));
    });

    /// <summary>Released together, so SQL Server decides. Never a deadlock, never half a result.</summary>
    [Theory]
    [MemberData(nameof(SnapshotSettings))]
    public Task A_move_released_together_with_the_completion_is_all_or_nothing(string snapshot) => RaceAsync(snapshot, async () =>
    {
        var visit = await SeedVisitAsync("reschedule");

        var (moved, completed) = await TogetherAsync(
            (context, unitOfWork) => MoveAsync(context, unitOfWork, visit, MovedTo),
            (context, unitOfWork) => ActAsync("complete", context, unitOfWork, visit, new MemoryFiles()));

        Assert.True(moved is null or ConflictException, $"Move: {moved}");
        Assert.True(completed is null or ConflictException, $"Completion: {completed}");
        Assert.True(moved is null || completed is null, "Both were refused.");

        var state = await VisitStateAsync(visit.InspectionId);
        Assert.Equal(moved is null ? MovedTo : visit.ScheduledAt, state.ScheduledAt);
        Assert.Equal(completed is null, state.CompletedAt is not null);
        await using var context = fixture.CreateContext();
        Assert.Equal(
            completed is null ? LeadStatus.InspectionDone : LeadStatus.InspectionScheduled,
            (await context.Leads.SingleAsync(l => l.Id == visit.LeadId)).Status);
    });

    /// <summary>The freshness check: the colleague's move was already committed when this one was loaded.</summary>
    [Fact]
    public async Task A_move_based_on_an_outdated_appointment_is_refused()
    {
        var visit = await SeedVisitAsync("reschedule");
        await using (var first = fixture.CreateContext())
        {
            await MoveAsync(first, new UnitOfWork(first), visit, MovedTo);
        }

        await using var second = fixture.CreateContext();
        await Assert.ThrowsAsync<ConflictException>(
            () => MoveAsync(second, new UnitOfWork(second), visit, MovedTo.AddDays(1)));

        Assert.Equal(MovedTo, (await VisitStateAsync(visit.InspectionId)).ScheduledAt);
    }

    [Fact]
    public async Task A_photo_saved_at_the_same_moment_as_a_move_is_kept_and_so_is_the_move()
    {
        var visit = await SeedVisitAsync("reschedule");
        var files = new MemoryFiles();

        var (photo, moved) = await TogetherAsync(
            (context, unitOfWork) => ActAsync("photo", context, unitOfWork, visit, files),
            (context, unitOfWork) => MoveAsync(context, unitOfWork, visit, MovedTo));

        Assert.Null(photo);
        Assert.Null(moved);
        var state = await VisitStateAsync(visit.InspectionId);
        Assert.Equal((1, MovedTo), (state.Photos, state.ScheduledAt));
        Assert.Single(files.Stored);
    }

    /// <summary>
    /// The appointment is a wall-clock time: what was entered is what is read, to the last digit. The
    /// dates lie around the German clock changes of 2027: the Mondays after them, an hour that does
    /// not exist and one that exists twice.
    /// </summary>
    [Theory]
    [InlineData("2027-03-29T09:00:00.0000000")]
    [InlineData("2027-03-28T02:30:00.0000000")]
    [InlineData("2027-10-31T02:30:00.0000000")]
    [InlineData("2027-11-01T09:00:00.0000000")]
    [InlineData("2027-06-01T08:15:30.1234567")]
    public async Task A_moved_appointment_is_stored_exactly_as_entered_and_can_be_moved_again(string entered)
    {
        var visit = await SeedVisitAsync("reschedule");
        await using (var context = fixture.CreateContext())
        {
            await MoveAsync(context, new UnitOfWork(context), visit, DateTime.Parse(entered, CultureInfo.InvariantCulture));
        }

        var stored = (await VisitStateAsync(visit.InspectionId)).ScheduledAt;
        Assert.Equal((entered, DateTimeKind.Unspecified), (stored.ToString("O", CultureInfo.InvariantCulture), stored.Kind));

        // What was read back is a valid expectedScheduledAt for the next move.
        await using (var context = fixture.CreateContext())
        {
            await MoveAsync(context, new UnitOfWork(context), visit with { ScheduledAt = stored }, MovedTo);
        }

        Assert.Equal(MovedTo, (await VisitStateAsync(visit.InspectionId)).ScheduledAt);
    }

    private static Task MoveAsync(RenoTrackDbContext context, IUnitOfWork unitOfWork, SeededVisit visit, DateTime to) =>
        new RescheduleInspectionCommandHandler(
                new RescheduleInspectionCommandValidator(), new InspectionRepository(context), new LeadRepository(context),
                unitOfWork, Audit(context))
            .HandleAsync(new RescheduleInspectionCommand(visit.InspectionId, to, visit.ScheduledAt, visit.InspectorId), default);

    private static Task ActAsync(
        string action, RenoTrackDbContext context, IUnitOfWork unitOfWork, SeededVisit visit, IFileStorage files)
    {
        var (inspections, leads, ownership) = (new InspectionRepository(context), new LeadRepository(context), new OwnershipValidator());
        return action switch
        {
            "notes" => new UpdateInspectionNotesCommandHandler(
                    new UpdateInspectionNotesCommandValidator(), inspections, leads, unitOfWork, ownership)
                .HandleAsync(new UpdateInspectionNotesCommand(visit.InspectionId, "late note", visit.InspectorId), default),
            "photo" => new UploadInspectionPhotoCommandHandler(
                    new UploadInspectionPhotoCommandValidator(), inspections, leads,
                    new PhotoWriter(files, unitOfWork, NullLogger<PhotoWriter>.Instance), ownership)
                .HandleAsync(
                    new UploadInspectionPhotoCommand(visit.InspectionId, new MemoryStream([0xFF, 0xD8, 0xFF, 0xE0]), null, visit.InspectorId), default),
            "reopen" => new ReopenInspectionCommandHandler(
                    new ReopenInspectionCommandValidator(), inspections, leads, unitOfWork, ownership, Audit(context))
                .HandleAsync(new ReopenInspectionCommand(visit.InspectionId, visit.InspectorId), default),
            "complete" or "complete again" => new CompleteInspectionCommandHandler(
                    new CompleteInspectionCommandValidator(), inspections, leads, unitOfWork, Audit(context), ownership)
                .HandleAsync(new CompleteInspectionCommand(visit.InspectionId, visit.InspectorId), default),
            "reassign" => new ReassignInspectionCommandHandler(
                    new ReassignInspectionCommandValidator(), inspections, leads, new AnyoneIsAnInspector(), unitOfWork, Audit(context))
                .HandleAsync(new ReassignInspectionCommand(visit.InspectionId, visit.LeadInspectorId, visit.InspectorId), default),
            "reschedule" => MoveAsync(context, unitOfWork, visit, MovedTo),
            _ => throw new ArgumentOutOfRangeException(nameof(action)),
        };
    }

    /// <summary>
    /// The visit each action needs. "complete again" is a reopened visit and "reassign" goes to the
    /// Inspector the Lead already has: the two cases in which those actions leave the Lead unchanged.
    /// </summary>
    private async Task<SeededVisit> SeedVisitAsync(string action)
    {
        var status = action is "reopen" or "complete again" ? LeadStatus.InspectionDone : LeadStatus.InspectionScheduled;
        var (leadId, inspectorId, inspectionId) = await SeedAsync(status);
        var leadInspectorId = inspectorId;

        await using var context = fixture.CreateContext();
        if (action == "complete again")
        {
            (await context.Inspections.SingleAsync(i => i.Id == inspectionId)).Reopen();
        }
        else if (action == "reassign")
        {
            var other = new ApplicationUser { Name = "Other Inspector" };
            context.Users.Add(other);
            await context.SaveChangesAsync();
            leadInspectorId = other.Id;
            (await context.Leads.SingleAsync(l => l.Id == leadId)).AssignInspector(other.Id);
        }

        await context.SaveChangesAsync();
        var scheduledAt = (await VisitStateAsync(inspectionId)).ScheduledAt;
        return new SeededVisit(leadId, inspectionId, inspectorId, leadInspectorId, status, scheduledAt);
    }

    private async Task<VisitState> VisitStateAsync(int inspectionId)
    {
        await using var context = fixture.CreateContext();
        var inspection = await context.Inspections.Include(i => i.Photos).SingleAsync(i => i.Id == inspectionId);
        return new VisitState(
            inspection.Notes, inspection.Photos.Count, inspection.CompletedAt, inspection.InspectorId, inspection.ScheduledAt);
    }

    private sealed record SeededVisit(
        int LeadId, int InspectionId, int InspectorId, int LeadInspectorId, LeadStatus LeadStatus, DateTime ScheduledAt);

    private sealed record VisitState(string? Notes, int Photos, DateTime? CompletedAt, int InspectorId, DateTime ScheduledAt);

    // ---- The race -----------------------------------------------------------------------------

    /// <summary>Several fresh Leads per setting: one green race proves only that it can succeed (CLAUDE.md §14).</summary>
    private async Task RaceAsync(string snapshot, Func<Task> round)
    {
        await SetSnapshotAsync(snapshot);

        for (var i = 0; i < Rounds; i++)
        {
            await round();
        }
    }

    /// <summary>Runs both writers, held at their commits until both arrive. Returns whether the second won.</summary>
    private async Task<bool> RaceOnceAsync(
        int leadId,
        Func<RenoTrackDbContext, IUnitOfWork, Task> first,
        Func<RenoTrackDbContext, IUnitOfWork, Task> second)
    {
        var (firstOutcome, secondOutcome) = await TogetherAsync(first, second);

        var losers = new[] { firstOutcome, secondOutcome }.Where(outcome => outcome is not null).ToList();
        Assert.True(losers.Count == 1, $"Lead {leadId}: expected exactly one loser, got {losers.Count}: {string.Join(" | ", losers)}");
        var conflict = Assert.IsType<ConflictException>(losers[0]);
        Assert.Equal(ConflictException.ConcurrentChangeMessage, conflict.Message);

        return secondOutcome is null;
    }

    /// <summary>Both are held at their commits until both arrive, and then released at once.</summary>
    private Task<(Exception? First, Exception? Second)> TogetherAsync(
        Func<RenoTrackDbContext, IUnitOfWork, Task> first, Func<RenoTrackDbContext, IUnitOfWork, Task> second) =>
        StageAsync(first, second, secondWaitsForFirst: false);

    /// <summary>Both are held at their commits until both arrive; the second commits once the first is done.</summary>
    private Task<(Exception? First, Exception? Second)> InOrderAsync(
        Func<RenoTrackDbContext, IUnitOfWork, Task> first, Func<RenoTrackDbContext, IUnitOfWork, Task> second) =>
        StageAsync(first, second, secondWaitsForFirst: true);

    private async Task<(Exception? First, Exception? Second)> StageAsync(
        Func<RenoTrackDbContext, IUnitOfWork, Task> first,
        Func<RenoTrackDbContext, IUnitOfWork, Task> second,
        bool secondWaitsForFirst)
    {
        var gate = new CommitGate(participants: 2);
        await using var firstContext = fixture.CreateContext();
        await using var secondContext = fixture.CreateContext();

        var firstRun = Record.ExceptionAsync(
            () => first(firstContext, new GatedUnitOfWork(new UnitOfWork(firstContext), gate, Task.CompletedTask)));
        var secondRun = Record.ExceptionAsync(
            () => second(secondContext, new GatedUnitOfWork(
                new UnitOfWork(secondContext), gate, secondWaitsForFirst ? firstRun : Task.CompletedTask)));

        return (await firstRun, await secondRun);
    }

    private async Task AssertConsistentAsync(
        int leadId, bool otherWon, LeadStatus otherStatus, AuditAction otherAction, int inspections, int angebote)
    {
        await using var context = fixture.CreateContext();
        var lead = await context.Leads.SingleAsync(l => l.Id == leadId);

        Assert.Equal(otherWon ? otherStatus : LeadStatus.Disqualified, lead.Status);
        Assert.Equal(otherWon ? null : LeadDisqualificationReason.Duplicate, lead.DisqualificationReason);
        Assert.Equal(otherWon, lead.DisqualifiedAt is null);
        Assert.Equal(inspections, await context.Inspections.CountAsync(i => i.LeadId == leadId));
        Assert.Equal(angebote, await context.Angebote.CountAsync(a => a.LeadId == leadId));
        Assert.Equal([otherWon ? otherAction : AuditAction.LeadDisqualified], await AuditActionsAsync(context, leadId));
    }

    // ---- The writers --------------------------------------------------------------------------

    private static Task DisqualifyAsync(
        RenoTrackDbContext context,
        IUnitOfWork unitOfWork,
        int leadId,
        LeadStatus expected,
        int adminId,
        LeadDisqualificationReason reason = LeadDisqualificationReason.Duplicate) =>
        new DisqualifyLeadCommandHandler(
                new DisqualifyLeadCommandValidator(), new LeadRepository(context), TimeProvider.System, unitOfWork, Audit(context))
            .HandleAsync(new DisqualifyLeadCommand(leadId, reason, expected, adminId), default);

    private static Task CreateAngebotAsync(RenoTrackDbContext context, IUnitOfWork unitOfWork, int leadId, int inspectorId) =>
        new CreateAngebotCommandHandler(
                new CreateAngebotCommandValidator(), new LeadRepository(context), new AngebotRepository(context),
                new FarFutureNumbers(context), new OwnershipValidator(), unitOfWork, Audit(context))
            .HandleAsync(new CreateAngebotCommand(leadId, null, inspectorId), default);

    private static AuditService Audit(RenoTrackDbContext context) => new(context, NullLogger<AuditService>.Instance);

    // ---- Data ---------------------------------------------------------------------------------

    private async Task<(int LeadId, int UserId, int InspectionId)> SeedAsync(LeadStatus status)
    {
        await using var context = fixture.CreateContext();

        var user = new ApplicationUser { Name = "Race Inspector" };
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var lead = Lead.Create("M. Klein", "0176 1234567", "m.klein@example.invalid", LeadSource.Phone);
        lead.AssignInspector(user.Id);
        context.Leads.Add(lead);
        await context.SaveChangesAsync();

        if (status == LeadStatus.New)
        {
            return (lead.Id, user.Id, 0);
        }

        var inspection = Inspection.Schedule(lead.Id, DateTime.UtcNow.AddDays(1), user.Id);
        lead.MarkInspectionScheduled();
        if (status == LeadStatus.InspectionDone)
        {
            inspection.Complete();
            lead.MarkInspectionDone();
        }

        context.Inspections.Add(inspection);
        await context.SaveChangesAsync();
        return (lead.Id, user.Id, inspection.Id);
    }

    private async Task<int> SeedSourceAngebotAsync(int inspectorId)
    {
        await using var context = fixture.CreateContext();
        var lead = Lead.Create("Source", "0176 7654321", "source@example.invalid", LeadSource.Phone);
        context.Leads.Add(lead);
        await context.SaveChangesAsync();

        var angebot = Angebot.Create(lead.Id, null, $"ANG-{Guid.NewGuid():N}"[..18], inspectorId);
        angebot.AddSection("Pos. 1", 1);
        context.Angebote.Add(angebot);
        await context.SaveChangesAsync();
        return angebot.Id;
    }

    private static Task<List<AuditAction>> AuditActionsAsync(RenoTrackDbContext context, int leadId) =>
        context.AuditLogs.Where(a => a.EntityType == nameof(Lead) && a.EntityId == leadId)
            .OrderBy(a => a.Id).Select(a => a.Action).ToListAsync();

    private async Task SetSnapshotAsync(string setting)
    {
        // The setting needs the database to itself, so pooled connections are dropped on both sides.
        SqlConnection.ClearAllPools();
        await using var context = fixture.CreateContext();
        await context.Database.ExecuteSqlRawAsync(setting == "ON"
            ? "ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE"
            : "ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT OFF WITH ROLLBACK IMMEDIATE");
        SqlConnection.ClearAllPools();

        // The precondition, not an assumption: a setting that silently did not apply would make
        // "passes with it off" a claim about nothing.
        var isOn = await context.Database
            .SqlQueryRaw<bool>("SELECT is_read_committed_snapshot_on AS Value FROM sys.databases WHERE name = DB_NAME()")
            .SingleAsync();
        Assert.Equal(setting == "ON", isOn);
    }

    // ---- Test doubles: they delay or answer, and change nothing that is stored --------------------

    private sealed class CommitGate(int participants)
    {
        private readonly TaskCompletionSource _allArrived = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private int _remaining = participants;

        public Task ArriveAndWaitAsync()
        {
            if (Interlocked.Decrement(ref _remaining) == 0)
            {
                _allArrived.SetResult();
            }

            return _allArrived.Task.WaitAsync(TimeSpan.FromSeconds(30));
        }
    }

    private sealed class GatedUnitOfWork(IUnitOfWork inner, CommitGate gate, Task earlierWriter) : IUnitOfWork
    {
        public async Task SaveChangesAsync(CancellationToken cancellationToken)
        {
            await gate.ArriveAndWaitAsync();
            await earlierWriter;
            await inner.SaveChangesAsync(cancellationToken);
        }

        public Task<IUnitOfWorkTransaction> BeginTransactionAsync(CancellationToken cancellationToken) =>
            inner.BeginTransactionAsync(cancellationToken);
    }

    /// <summary>
    /// The real generator, in a year of its own: other tests in this shared database hard-code
    /// this year's first numbers.
    /// </summary>
    private sealed class FarFutureNumbers(RenoTrackDbContext context) : INumberGeneratorService
    {
        private readonly NumberGeneratorService _inner = new(context);

        public Task<string> NextAngebotNumberAsync(int year, CancellationToken cancellationToken) =>
            _inner.NextAngebotNumberAsync(year + 5000, cancellationToken);

        public Task<string> NextInvoiceNumberAsync(int year, CancellationToken cancellationToken) =>
            _inner.NextInvoiceNumberAsync(year + 5000, cancellationToken);
    }

    private sealed class MemoryFiles : IFileStorage
    {
        public System.Collections.Concurrent.ConcurrentDictionary<string, bool> Stored { get; } = new();

        public Task SaveAsync(Stream content, string fileUrl, CancellationToken cancellationToken)
        {
            Stored[fileUrl] = true;
            return Task.CompletedTask;
        }

        public Task DeleteAsync(string fileUrl, CancellationToken cancellationToken)
        {
            Stored.TryRemove(fileUrl, out _);
            return Task.CompletedTask;
        }

        public Task<Stream> OpenReadAsync(string fileUrl, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
    }

    private sealed class AnyoneIsAnInspector : IUserQueries
    {
        public Task<bool> IsActiveInspectorAsync(int userId, CancellationToken cancellationToken) => Task.FromResult(true);
    }
}
