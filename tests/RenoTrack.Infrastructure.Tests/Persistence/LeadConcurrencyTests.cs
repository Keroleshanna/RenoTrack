using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using RenoTrack.Application.Angebote.Commands.CreateAngebot;
using RenoTrack.Application.Angebote.Commands.DuplicateAngebot;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Inspections.Commands.CompleteInspection;
using RenoTrack.Application.Inspections.Commands.ScheduleInspection;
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
        var gate = new CommitGate(participants: 2);
        await using var firstContext = fixture.CreateContext();
        await using var secondContext = fixture.CreateContext();

        var outcomes = await Task.WhenAll(
            Record.ExceptionAsync(() => first(firstContext, new GatedUnitOfWork(new UnitOfWork(firstContext), gate))),
            Record.ExceptionAsync(() => second(secondContext, new GatedUnitOfWork(new UnitOfWork(secondContext), gate))));

        var losers = outcomes.Where(outcome => outcome is not null).ToList();
        Assert.True(losers.Count == 1, $"Lead {leadId}: expected exactly one loser, got {losers.Count}: {string.Join(" | ", losers)}");
        var conflict = Assert.IsType<ConflictException>(losers[0]);
        Assert.Equal(ConflictException.ConcurrentChangeMessage, conflict.Message);

        return outcomes[1] is null;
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
        context.AuditLogs.Where(a => a.EntityType == nameof(Lead) && a.EntityId == leadId).Select(a => a.Action).ToListAsync();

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

    private sealed class GatedUnitOfWork(IUnitOfWork inner, CommitGate gate) : IUnitOfWork
    {
        public async Task SaveChangesAsync(CancellationToken cancellationToken)
        {
            await gate.ArriveAndWaitAsync();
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

    private sealed class AnyoneIsAnInspector : IUserQueries
    {
        public Task<bool> IsActiveInspectorAsync(int userId, CancellationToken cancellationToken) => Task.FromResult(true);
    }
}
