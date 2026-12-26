using RenoTrack.Application.Common;
using RenoTrack.Application.Dashboard.Board;
using RenoTrack.Application.Dashboard.Dtos;
using RenoTrack.Application.Invoices;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.Persistence.Queries;

namespace RenoTrack.Infrastructure.Tests.Persistence;

/// <summary>
/// The open work behind the station board (D162), and that it agrees with the lists it stands for.
/// Every test seeds Inspectors of its own, so rows of other classes in the shared database are out of
/// scope; the company-wide comparisons ask both reads about the same rows instead.
/// </summary>
[Collection("Infrastructure Database")]
public sealed class BoardQueriesTests(RenoTrackDbContextFixture fixture)
{
    private static readonly DateTime Today = DateTime.UtcNow.Date;

    private static string NextNumber() => $"BO-{Guid.NewGuid():N}"[..17];

    private async Task<int> SeedInspectorAsync(string name = "Bauleiter Test")
    {
        var user = new ApplicationUser { Name = name };
        await using var context = fixture.CreateContext();
        context.Users.Add(user);
        await context.SaveChangesAsync();
        return user.Id;
    }

    private static async Task<Lead> AddLeadAsync(
        RenoTrackDbContext context,
        int? inspectorId,
        LeadStatus status = LeadStatus.New,
        string? phone = "0221 000")
    {
        var lead = Lead.Create("Müller GmbH", phone, null, LeadSource.Phone);

        if (inspectorId.HasValue)
        {
            lead.AssignInspector(inspectorId.Value);
        }

        if (status is LeadStatus.InspectionScheduled or LeadStatus.InspectionDone)
        {
            lead.MarkInspectionScheduled();
        }

        if (status == LeadStatus.InspectionDone)
        {
            lead.MarkInspectionDone();
        }

        context.Leads.Add(lead);
        await context.SaveChangesAsync();
        return lead;
    }

    private static async Task<Angebot> AddAngebotAsync(
        RenoTrackDbContext context,
        int leadId,
        int inspectorId,
        AngebotStatus status)
    {
        var angebot = Angebot.Create(leadId, null, NextNumber(), inspectorId);
        var section = angebot.AddSection("Bad", 1);
        angebot.AddItemToSection(section, "Fliesen", 1m, ItemUnit.Piece(), Money.FromExact(100m), VatRate.Standard);

        if (status != AngebotStatus.Draft)
        {
            angebot.SubmitForReview();
            angebot.Approve(inspectorId);
        }

        if (status is AngebotStatus.Sent or AngebotStatus.CustomerApproved or AngebotStatus.CustomerRejected)
        {
            angebot.Send();
        }

        if (status == AngebotStatus.CustomerApproved)
        {
            angebot.RecordCustomerApproval();
        }

        if (status == AngebotStatus.CustomerRejected)
        {
            angebot.RecordCustomerRejection();
        }

        context.Angebote.Add(angebot);
        await context.SaveChangesAsync();
        return angebot;
    }

    private static async Task<Project> AddProjectAsync(RenoTrackDbContext context, Angebot angebot)
    {
        var customer = Customer.Create(angebot.LeadId, "Müller GmbH", "board@example.de", "0221 000");
        context.Customers.Add(customer);
        await context.SaveChangesAsync();

        var project = Project.Create(customer.Id, angebot.Id, Money.FromExact(1000m));
        context.Projects.Add(project);
        await context.SaveChangesAsync();
        return project;
    }

    private async Task<BoardFacts> FactsAsync(int? inspectorId)
    {
        await using var context = fixture.CreateContext();
        return await new BoardQueries(context).GetFactsAsync(inspectorId, default);
    }

    [Fact]
    public async Task An_inspector_gets_their_own_open_visits_and_none_of_a_disqualified_lead()
    {
        var mine = await SeedInspectorAsync("Jonas Weber");
        var other = await SeedInspectorAsync();
        int expected;

        await using (var context = fixture.CreateContext())
        {
            var lead = await AddLeadAsync(context, mine, LeadStatus.InspectionScheduled);
            var foreign = await AddLeadAsync(context, other, LeadStatus.InspectionScheduled);
            var dropped = await AddLeadAsync(context, mine, LeadStatus.InspectionScheduled);
            dropped.Disqualify(LeadDisqualificationReason.SpamOrInvalid, DateTime.UtcNow);

            var open = Inspection.Schedule(lead.Id, Today.AddHours(9), mine);
            var done = Inspection.Schedule(lead.Id, Today.AddDays(-3), mine);
            done.Complete();
            context.Inspections.AddRange(
                open,
                done,
                Inspection.Schedule(foreign.Id, Today.AddHours(9), other),
                Inspection.Schedule(dropped.Id, Today.AddHours(9), mine));
            await context.SaveChangesAsync();
            expected = open.Id;
        }

        var visit = Assert.Single((await FactsAsync(mine)).Visits);

        Assert.Equal(expected, visit.InspectionId);
        Assert.Equal("Jonas Weber", visit.InspectorName);
        Assert.Equal("Müller GmbH", visit.Customer.Name);
        Assert.Equal(Today.AddHours(9), visit.ScheduledAt);
        Assert.True(visit.Customer.HasPhone);
        Assert.False(visit.Customer.HasEmail);
    }

    [Fact]
    public async Task A_lead_with_a_reopened_visit_is_drawn_as_the_visit_only()
    {
        var mine = await SeedInspectorAsync();

        await using (var context = fixture.CreateContext())
        {
            var done = await AddLeadAsync(context, mine, LeadStatus.InspectionDone);
            var reopened = await AddLeadAsync(context, mine, LeadStatus.InspectionDone);
            var completed = Inspection.Schedule(done.Id, Today.AddDays(-2), mine);
            completed.Complete();
            context.Inspections.AddRange(completed, Inspection.Schedule(reopened.Id, Today.AddDays(-2), mine));
            await context.SaveChangesAsync();
        }

        var facts = await FactsAsync(mine);
        var lead = Assert.Single(facts.Leads);
        var visit = Assert.Single(facts.Visits);

        Assert.Equal(LeadStatus.InspectionDone, lead.Status);
        Assert.NotNull(lead.InspectionId);
        Assert.NotNull(lead.VisitedAt);
        Assert.NotEqual(lead.Customer.LeadId, visit.Customer.LeadId);
    }

    [Fact]
    public async Task Decided_quotes_leave_the_board_and_an_accepted_one_does_when_its_project_exists()
    {
        var mine = await SeedInspectorAsync();
        int draftId;
        int acceptedId;

        await using (var context = fixture.CreateContext())
        {
            var lead = await AddLeadAsync(context, mine);
            draftId = (await AddAngebotAsync(context, lead.Id, mine, AngebotStatus.Draft)).Id;
            acceptedId = (await AddAngebotAsync(context, lead.Id, mine, AngebotStatus.CustomerApproved)).Id;
            await AddAngebotAsync(context, lead.Id, mine, AngebotStatus.CustomerRejected);
            await AddProjectAsync(context, await AddAngebotAsync(context, lead.Id, mine, AngebotStatus.CustomerApproved));
        }

        var angebote = (await FactsAsync(mine)).Angebote;

        Assert.Equal(new[] { draftId, acceptedId }.Order(), angebote.Select(angebot => angebot.AngebotId).Order());
        Assert.All(angebote, angebot => Assert.Equal(119m, angebot.GrossTotal));
    }

    [Fact]
    public async Task A_projects_invoiced_sum_leaves_the_voided_ones_out_like_its_own_balance()
    {
        var mine = await SeedInspectorAsync();
        int projectId;

        await using (var context = fixture.CreateContext())
        {
            var lead = await AddLeadAsync(context, mine);
            var project = await AddProjectAsync(
                context, await AddAngebotAsync(context, lead.Id, mine, AngebotStatus.CustomerApproved));
            projectId = project.Id;

            var voided = TestInvoices.AtStandardRate(projectId, NextNumber(), Today, 400m);
            voided.Send("invoices/1/archived.pdf");
            voided.Void("Falscher Betrag");
            context.Invoices.AddRange(TestInvoices.AtStandardRate(projectId, NextNumber(), Today, 300m), voided);
            await context.SaveChangesAsync();
        }

        var own = await FactsAsync(mine);
        var project2 = Assert.Single(own.Projects);

        await using var read = fixture.CreateContext();
        var balance = await new ProjectQueries(read).GetInvoiceBalanceAsync(projectId, default);

        Assert.Equal(300m, project2.Invoiced);
        Assert.Equal(balance!.AlreadyInvoiced, project2.Invoiced);
        Assert.True(project2.HasUnpaidInvoice);

        // PermissionMatrix.md §5: not even asked for.
        Assert.Empty(own.Invoices);
        Assert.Single((await FactsAsync(null)).Invoices, invoice => invoice.ProjectId == projectId);
    }

    /// <summary>
    /// The figures the lists report are counted in SQL, the board's by <c>BoardRules</c>. If the two
    /// definitions ever part, this is where it shows.
    /// </summary>
    [Fact]
    public async Task The_board_agrees_with_the_lists()
    {
        var mine = await SeedInspectorAsync();

        await using (var context = fixture.CreateContext())
        {
            var lead = await AddLeadAsync(context, mine, LeadStatus.InspectionScheduled);
            context.Inspections.AddRange(
                Inspection.Schedule(lead.Id, Today.AddMinutes(-1), mine),
                Inspection.Schedule(lead.Id, Today, mine));
            await AddAngebotAsync(context, lead.Id, mine, AngebotStatus.Sent);
            var project = await AddProjectAsync(
                context, await AddAngebotAsync(context, lead.Id, mine, AngebotStatus.CustomerApproved));
            await AddAngebotAsync(context, lead.Id, mine, AngebotStatus.CustomerApproved);

            foreach (var due in new[] { Today.AddDays(-1), Today })
            {
                var invoice = TestInvoices.AtStandardRate(project.Id, NextNumber(), due, 119m);
                invoice.Send("invoices/1/archived.pdf");
                context.Invoices.Add(invoice);
            }

            await context.SaveChangesAsync();
        }

        // A second after now, so the quote sent above counts as unanswered in both.
        var unansweredSince = DateTime.UtcNow.AddSeconds(1);
        var items = BoardComposer.Compose(await FactsAsync(null), new BoardViewer(Today, unansweredSince, true));
        int Steps(BoardStep step) => items.Count(item => item.Step == step);

        await using var read = fixture.CreateContext();
        var dashboard = new DashboardQueries(read);
        var workload = await dashboard.GetWorkloadAsync(null, Today, unansweredSince, default);
        var receivables = await new InvoiceQueries(read).GetReceivablesAsync(
            ReceivablesPeriod.For(DateOnly.FromDateTime(Today), InvoiceCalendar.ForEuropeBerlin()), default);
        var overdueVisits = await new InspectionQueries(read).GetOpenBeforeAsync(Today, null, default);
        var overdueInvoices = await new InvoiceQueries(read)
            .GetPagedAsync(null, null, null, true, null, Today, 1, 1, default);

        Assert.Equal(overdueVisits.Count, Steps(BoardStep.MissedVisit));
        Assert.Equal(workload.OverdueVisits, Steps(BoardStep.MissedVisit));
        Assert.Equal(workload.FollowUpDue.Count, Steps(BoardStep.FollowUp));
        Assert.Equal(workload.InReview.Count, Steps(BoardStep.ReviewQuote));
        Assert.Equal((await dashboard.GetAwaitingProjectAsync(default)).Count, Steps(BoardStep.CreateProject));
        Assert.Equal(overdueInvoices.TotalCount, Steps(BoardStep.RecordPayment));
        Assert.Equal(
            receivables.OverdueGross,
            items.Where(item => item.Step == BoardStep.RecordPayment).Sum(item => item.Amount));
        Assert.True(Steps(BoardStep.FollowUp) > 0 && Steps(BoardStep.RecordPayment) > 0);
    }
}
