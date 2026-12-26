using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.Common;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.Persistence.Entities;
using RenoTrack.Infrastructure.Persistence.Queries;

namespace RenoTrack.Infrastructure.Tests.Persistence;

/// <summary>
/// The reads that span the whole workflow, against real SQL Server: the Cockpit's figures (D129), a Lead's
/// timeline (D133), the search over Leads (D134), overdue visits (D127) and the UTC marking (D124).
/// </summary>
/// <remarks>
/// Every test works for an Inspector of its own, so the shared database's other rows cannot reach its
/// figures. Company-wide figures are asserted as differences.
/// </remarks>
[Collection("Infrastructure Database")]
public sealed class CompanyReadsTests(RenoTrackDbContextFixture fixture)
{
    private static readonly DateTime Today = new(2031, 5, 20);
    private static readonly DateTime Now = Today.AddHours(9);

    private static string Unique(string prefix) => $"{prefix}{Guid.NewGuid():N}"[..20];

    private async Task<T> AddAsync<T>(T entity)
        where T : class
    {
        await using var context = fixture.CreateContext();
        context.Add(entity);
        await context.SaveChangesAsync();
        return entity;
    }

    private async Task<int> InspectorAsync(string name = "Inspector") =>
        (await AddAsync(new ApplicationUser { Name = name })).Id;

    private async Task<Lead> LeadAsync(int inspectorId, Action<Lead>? change = null, string? name = null, string? phone = null)
    {
        var lead = Lead.Create(
            name ?? Unique("Lead "), phone ?? "0221 1", "lead@example.de", LeadSource.Phone, "Rheingasse 12, Bonn");
        lead.AssignInspector(inspectorId);
        change?.Invoke(lead);
        return await AddAsync(lead);
    }

    private async Task<Angebot> AngebotAsync(Lead lead, int inspectorId, Action<Angebot>? change = null, DateTime? sentAt = null)
    {
        var angebot = Angebot.Create(lead.Id, null, Unique("ANG-"), inspectorId);
        var section = angebot.AddSection("Bad", 1);
        angebot.AddItemToSection(section, "Fliesen", 1m, ItemUnit.Piece(), Money.FromExact(100m), VatRate.Standard);
        change?.Invoke(angebot);
        await AddAsync(angebot);

        if (sentAt is not null)
        {
            await using var context = fixture.CreateContext();
            await context.Angebote.Where(a => a.Id == angebot.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(a => a.SentAt, sentAt));
        }

        return angebot;
    }

    private static void Send(Angebot angebot)
    {
        angebot.SubmitForReview();
        angebot.Approve(1);
        angebot.Send();
    }

    // ---- The Cockpit's figures --------------------------------------------------------------------

    [Fact]
    public async Task The_workload_counts_only_the_inspectors_own_work()
    {
        var (mine, other) = (await InspectorAsync(), await InspectorAsync());
        foreach (var inspectorId in new[] { mine, other })
        {
            var lead = await LeadAsync(inspectorId);
            await LeadAsync(inspectorId, l => l.Disqualify(LeadDisqualificationReason.CustomerWithdrew, DateTime.UtcNow));
            var visited = await LeadAsync(inspectorId, l => l.MarkInspectionScheduled());
            await AddAsync(Inspection.Schedule(visited.Id, Today.AddDays(-1).AddHours(10), inspectorId));

            await AngebotAsync(lead, inspectorId);
            await AngebotAsync(lead, inspectorId, a => a.SubmitForReview());
            await AngebotAsync(lead, inspectorId, Send, sentAt: Now.AddDays(-8));
            await AngebotAsync(lead, inspectorId, Send, sentAt: Now.AddDays(-2));
        }

        await using var context = fixture.CreateContext();
        var workload = await new DashboardQueries(context).GetWorkloadAsync(mine, Today, Now.AddDays(-7), default);

        Assert.Equal(1, workload.Leads[LeadStatus.New]);
        Assert.Equal(1, workload.Leads[LeadStatus.InspectionScheduled]);
        Assert.Equal(1, workload.DraftAngebote);
        Assert.Equal((1, 119m), (workload.InReview.Count, workload.InReview.Gross));
        Assert.Equal((2, 238m), (workload.AwaitingDecision.Count, workload.AwaitingDecision.Gross));
        Assert.Equal((1, 119m), (workload.FollowUpDue.Count, workload.FollowUpDue.Gross));
        Assert.Equal(1, workload.OverdueVisits);
    }

    /// <summary>A Cockpit figure and the list it opens must be the same number.</summary>
    [Fact]
    public async Task The_figures_agree_with_the_lists_they_open()
    {
        var inspectorId = await InspectorAsync();
        var lead = await LeadAsync(inspectorId);
        await AngebotAsync(lead, inspectorId, Send, sentAt: Now.AddDays(-30));
        await AngebotAsync(lead, inspectorId, Send, sentAt: Now.AddDays(-7).AddMinutes(1));

        await using var context = fixture.CreateContext();
        var since = Now.AddDays(-7);
        var workload = await new DashboardQueries(context).GetWorkloadAsync(inspectorId, Today, since, default);
        var list = await new AngebotQueries(context)
            .GetPagedAsync(null, inspectorId, 1, 25, awaitingProject: false, since, searchTerm: null, default);

        Assert.Equal(1, list.TotalCount);
        Assert.Equal(list.TotalCount, workload.FollowUpDue.Count);
        Assert.Equal(list.Items.Sum(a => a.GrossTotal), workload.FollowUpDue.Gross);
    }

    [Fact]
    public async Task An_empty_workload_is_zero_and_not_an_error()
    {
        await using var context = fixture.CreateContext();
        var workload = await new DashboardQueries(context)
            .GetWorkloadAsync(await InspectorAsync(), Today, Now, default);

        Assert.Empty(workload.Leads);
        Assert.Equal((0, 0m), (workload.InReview.Count, workload.InReview.Gross));
        Assert.Equal(0, workload.OverdueVisits);
    }

    [Fact]
    public async Task Awaiting_a_project_ends_with_the_project()
    {
        var inspectorId = await InspectorAsync();
        var lead = await LeadAsync(inspectorId);

        async Task<(int Count, decimal Gross)> ReadAsync()
        {
            await using var context = fixture.CreateContext();
            var total = await new DashboardQueries(context).GetAwaitingProjectAsync(default);
            return (total.Count, total.Gross);
        }

        var before = await ReadAsync();
        var angebot = await AngebotAsync(lead, inspectorId, a =>
        {
            Send(a);
            a.RecordCustomerApproval();
        });
        var waiting = await ReadAsync();

        var customer = await AddAsync(Customer.Create(lead.Id, "Kunde", "k@example.de", "0221"));
        await AddAsync(Project.Create(customer.Id, angebot.Id, angebot.GrossTotal));

        Assert.Equal((before.Count + 1, before.Gross + 119m), waiting);
        Assert.Equal(before, await ReadAsync());
    }

    /// <summary>D139: the customer's file asks for what one enquiry became, whatever the customer is called.</summary>
    [Fact]
    public async Task Projects_can_be_narrowed_to_one_lead()
    {
        var inspectorId = await InspectorAsync();
        var projects = new List<Project>();
        foreach (var lead in new[] { await LeadAsync(inspectorId), await LeadAsync(inspectorId) })
        {
            var angebot = await AngebotAsync(lead, inspectorId);
            var customer = await AddAsync(Customer.Create(lead.Id, "Gleicher Name", "k@example.de", "0221"));
            projects.Add(await AddAsync(Project.Create(customer.Id, angebot.Id, angebot.GrossTotal)));
        }

        await using var context = fixture.CreateContext();
        var queries = new ProjectQueries(context);
        var leadId = (await queries.GetByIdAsync(projects[0].Id, Today, default))!.LeadId;
        var found = await queries.GetPagedAsync(null, null, leadId, null, 1, 25, default);

        Assert.Equal([projects[0].Id], found.Items.Select(p => p.Id));
        Assert.Equal(1, found.TotalCount);
    }

    // ---- Overdue visits ---------------------------------------------------------------------------

    [Fact]
    public async Task Overdue_visits_are_open_from_an_earlier_day_and_name_the_inspector()
    {
        var inspectorId = await InspectorAsync("Ina Inspektor");
        async Task<int> VisitAsync(DateTime at, bool complete = false, bool disqualified = false)
        {
            var lead = await LeadAsync(inspectorId, l =>
            {
                l.MarkInspectionScheduled();
                if (disqualified)
                {
                    l.Disqualify(LeadDisqualificationReason.CustomerWithdrew, DateTime.UtcNow);
                }
            });
            var visit = Inspection.Schedule(lead.Id, at, inspectorId);
            if (complete)
            {
                visit.Complete();
            }

            return (await AddAsync(visit)).Id;
        }

        var forgotten = await VisitAsync(Today.AddDays(-3).AddHours(14));
        await VisitAsync(Today.AddHours(8));
        await VisitAsync(Today.AddDays(-2), complete: true);
        await VisitAsync(Today.AddDays(-2), disqualified: true);

        await using var context = fixture.CreateContext();
        var queries = new InspectionQueries(context);

        var overdue = Assert.Single(await queries.GetOpenBeforeAsync(Today, inspectorId, default));
        Assert.Equal(forgotten, overdue.Id);
        Assert.Equal("Ina Inspektor", overdue.InspectorName);
        Assert.Contains(await queries.GetOpenBeforeAsync(Today, null, default), v => v.Id == forgotten);
    }

    [Fact]
    public async Task A_leads_visits_are_scoped_to_the_inspector_who_makes_them()
    {
        var (first, second) = (await InspectorAsync(), await InspectorAsync());
        var lead = await LeadAsync(first);
        var older = await AddAsync(Inspection.Schedule(lead.Id, Today, first));
        var newer = await AddAsync(Inspection.Schedule(lead.Id, Today.AddDays(1), second));

        await using var context = fixture.CreateContext();
        var queries = new InspectionQueries(context);

        Assert.Equal([newer.Id, older.Id], (await queries.GetForLeadAsync(lead.Id, null, default)).Select(v => v.Id));
        Assert.Equal([older.Id], (await queries.GetForLeadAsync(lead.Id, first, default)).Select(v => v.Id));
    }

    // ---- Search over Leads ------------------------------------------------------------------------

    [Theory]
    [InlineData("0221 / 98 76-54", "02219876")]
    [InlineData("0221 / 98 76-54", "+49 221 987654")]
    [InlineData("+49 (0)221 987654", "0221 987654")]
    [InlineData("0049221987654", "0221 98 76")]
    public async Task A_phone_number_is_found_however_it_was_written(string stored, string typed)
    {
        var inspectorId = await InspectorAsync();
        var lead = await LeadAsync(inspectorId, phone: stored);
        await LeadAsync(inspectorId, phone: "0800 111");

        Assert.Equal([lead.Id], await SearchLeadsAsync(inspectorId, typed));
    }

    [Fact]
    public async Task Leads_are_found_by_name_email_or_address_and_wildcards_are_literal()
    {
        var inspectorId = await InspectorAsync();
        var lead = await LeadAsync(inspectorId, name: "Familie 100%_Schmidt");

        Assert.Equal([lead.Id], await SearchLeadsAsync(inspectorId, "schmidt"));
        Assert.Equal([lead.Id], await SearchLeadsAsync(inspectorId, "rheingasse"));
        Assert.Equal([lead.Id], await SearchLeadsAsync(inspectorId, "lead@example"));
        Assert.Equal([lead.Id], await SearchLeadsAsync(inspectorId, "100%_"));
        Assert.Empty(await SearchLeadsAsync(inspectorId, "e%S"));
        Assert.Empty(await SearchLeadsAsync(await InspectorAsync(), "schmidt"));
    }

    private async Task<int[]> SearchLeadsAsync(int inspectorId, string term)
    {
        await using var context = fixture.CreateContext();
        var page = await new LeadQueries(context).GetPagedAsync(null, inspectorId, null, null, term, 1, 25, default);
        return [.. page.Items.Select(l => l.Id)];
    }

    // ---- Timeline ---------------------------------------------------------------------------------

    [Fact]
    public async Task The_timeline_follows_the_lead_to_its_invoice_and_hides_money_from_an_inspector()
    {
        var (mine, other) = (await InspectorAsync("Ina"), await InspectorAsync("Otto"));
        var lead = await LeadAsync(mine);
        var stranger = await LeadAsync(mine);
        var own = await AngebotAsync(lead, mine, a =>
        {
            Send(a);
            a.RecordCustomerRejection("Zu teuer");
        });
        var foreign = await AngebotAsync(lead, other);
        var customer = await AddAsync(Customer.Create(lead.Id, "Kunde", "k@example.de", "0221"));
        var project = await AddAsync(Project.Create(customer.Id, foreign.Id, Money.FromExact(119m)));
        var invoice = TestInvoices.AtStandardRate(project.Id, Unique("RE-"), Today, 119m);
        invoice.Void("Falscher Betrag");
        await AddAsync(invoice);

        foreach (var row in new[]
        {
            new AuditLog(nameof(Lead), lead.Id, AuditAction.LeadCreated, null, null),
            new AuditLog(nameof(Lead), stranger.Id, AuditAction.LeadCreated, null, null),
            new AuditLog(nameof(Lead), lead.Id, AuditAction.InspectionRescheduled, mine,
                VisitMoveDetails.Format(Today.AddHours(8), Today.AddHours(15))),
            new AuditLog(nameof(Angebot), own.Id, AuditAction.AngebotCustomerRejected, null, "English text for the log"),
            new AuditLog(nameof(Angebot), foreign.Id, AuditAction.AngebotApproved, mine, null),
            new AuditLog(nameof(Project), project.Id, AuditAction.ProjectCompleted, mine, "Rest erlassen"),
            new AuditLog(nameof(Customer), customer.Id, AuditAction.CustomerAddressCorrected, mine, null),
            new AuditLog(nameof(Invoice), invoice.Id, AuditAction.InvoiceVoided, mine, "English text for the log"),
        })
        {
            await AddAsync(row);
        }

        await using var context = fixture.CreateContext();
        var queries = new LeadTimelineQueries(context);
        var admin = await queries.GetAsync(lead.Id, null, default);
        var inspector = await queries.GetAsync(lead.Id, mine, default);

        Assert.Equal(
            [
                AuditAction.InvoiceVoided, AuditAction.CustomerAddressCorrected, AuditAction.ProjectCompleted,
                AuditAction.AngebotApproved, AuditAction.AngebotCustomerRejected, AuditAction.InspectionRescheduled,
                AuditAction.LeadCreated,
            ],
            admin.Select(e => e.Action));
        Assert.Equal(["Falscher Betrag", null, "Rest erlassen", null, "Zu teuer", null, null], admin.Select(e => e.Note));
        Assert.Equal(invoice.InvoiceNumber, admin[0].Reference);
        Assert.Equal(own.AngebotNumber, admin[4].Reference);
        Assert.Equal((Today.AddHours(8), Today.AddHours(15)), (admin[5].VisitMovedFrom, admin[5].VisitMovedTo));
        Assert.Equal("Ina", admin[5].ActorName);
        Assert.Null(admin[6].ActorName);

        // An Inspector: no invoice, no customer record, no colleague's quote, no reason typed by the office.
        Assert.Equal(
            [
                AuditAction.ProjectCompleted, AuditAction.AngebotCustomerRejected,
                AuditAction.InspectionRescheduled, AuditAction.LeadCreated,
            ],
            inspector.Select(e => e.Action));
        Assert.Null(inspector[0].Note);
    }

    // ---- Notifications (D138) ---------------------------------------------------------------------

    /// <summary>M15: a failed email names the customer to call, and not only a table and a row number.</summary>
    [Fact]
    public async Task A_delivery_names_the_customer_and_the_document_it_was_about()
    {
        var inspectorId = await InspectorAsync();
        var lead = await LeadAsync(inspectorId, name: "Familie Klein");
        var angebot = await AngebotAsync(lead, inspectorId);
        var customer = await AddAsync(Customer.Create(lead.Id, "Klein GmbH", "k@example.de", "0221"));
        var project = await AddAsync(Project.Create(customer.Id, angebot.Id, Money.FromExact(119m)));
        var invoice = await AddAsync(TestInvoices.AtStandardRate(project.Id, Unique("RE-"), Today, 119m));

        var ids = new List<int>();
        foreach (var delivery in new[]
        {
            new NotificationDelivery(NotificationType.NewWebsiteLead, nameof(Lead), lead.Id),
            new NotificationDelivery(NotificationType.AngebotReady, nameof(Angebot), angebot.Id),
            new NotificationDelivery(NotificationType.InvoiceReady, nameof(Invoice), invoice.Id),
            new NotificationDelivery(NotificationType.InvoiceReady, nameof(Invoice), int.MaxValue),
        })
        {
            ids.Add((await AddAsync(delivery)).Id);
        }

        await using var context = fixture.CreateContext();
        var page = await new NotificationDeliveryQueries(context).GetPagedAsync(null, null, null, 1, 25, default);
        var rows = ids.Select(id => page.Items.Single(d => d.Id == id))
            .Select(d => (d.Reference, d.CustomerName, d.ProjectId));

        Assert.Equal(
            [
                (null, "Familie Klein", null),
                (angebot.AngebotNumber, "Familie Klein", null),
                (invoice.InvoiceNumber, "Klein GmbH", project.Id),
                (null, null, null),
            ],
            rows);
    }

    // ---- UTC (H1) ---------------------------------------------------------------------------------

    /// <summary>
    /// H1: SQL Server returns times without a zone, so they left the API without the "Z" and every browser
    /// showed them one or two hours early. An appointment, a due date and a payment day have no zone.
    /// </summary>
    [Fact]
    public async Task Instants_come_back_as_utc_and_wall_clock_times_without_a_zone()
    {
        var inspectorId = await InspectorAsync();
        var lead = await LeadAsync(inspectorId);
        await AngebotAsync(lead, inspectorId, Send);
        await AddAsync(Inspection.Schedule(lead.Id, Today.AddHours(9), inspectorId));

        await using var context = fixture.CreateContext();
        var angebot = await context.Angebote.AsNoTracking().SingleAsync(a => a.LeadId == lead.Id);
        var projected = await context.Angebote.Where(a => a.LeadId == lead.Id).Select(a => a.CreatedAt).SingleAsync();
        var visit = await context.Inspections.AsNoTracking().SingleAsync(i => i.LeadId == lead.Id);

        Assert.Equal(DateTimeKind.Utc, angebot.CreatedAt.Kind);
        Assert.Equal(DateTimeKind.Utc, angebot.SentAt!.Value.Kind);
        Assert.Equal(DateTimeKind.Utc, projected.Kind);
        Assert.Equal(DateTimeKind.Unspecified, visit.ScheduledAt.Kind);
        Assert.Equal(Today.AddHours(9), visit.ScheduledAt);
    }

    /// <summary>
    /// The convention is checked over the whole model, so a new time column is decided on purpose: it is
    /// UTC unless it is one of the three calendar values.
    /// </summary>
    [Fact]
    public void Exactly_three_columns_are_calendar_values_and_not_instants()
    {
        using var context = fixture.CreateContext();

        var withoutUtc = context.Model.GetEntityTypes()
            .Where(type => type.ClrType.Namespace?.StartsWith("RenoTrack", StringComparison.Ordinal) == true)
            .SelectMany(type => type.GetProperties())
            .Where(p => p.ClrType == typeof(DateTime) || p.ClrType == typeof(DateTime?))
            .Where(p => p.GetValueConverter() is null)
            .Select(p => $"{p.DeclaringType.ClrType.Name}.{p.Name}")
            .Order()
            .ToList();

        Assert.Equal(["Inspection.ScheduledAt", "Invoice.DueDate", "Payment.PaidAt"], withoutUtc);
    }
}
