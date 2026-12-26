using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.Dashboard;
using RenoTrack.Application.Dashboard.Board;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <summary>Six statements at most, whatever the size of the tables. See <see cref="IBoardQueries"/>.</summary>
public sealed class BoardQueries(RenoTrackDbContext dbContext) : IBoardQueries
{
    public async Task<BoardFacts> GetFactsAsync(int? inspectorId, CancellationToken cancellationToken) => new(
        await GetVisitsAsync(inspectorId, cancellationToken),
        await GetLeadsAsync(inspectorId, cancellationToken),
        await GetAngeboteAsync(inspectorId, cancellationToken),
        await GetProjectsAsync(inspectorId, cancellationToken),
        inspectorId is null ? await GetInvoicesAsync(cancellationToken) : []);

    // The same open visits as InspectionQueries.GetOpenBeforeAsync, without its date.
    private async Task<List<VisitFact>> GetVisitsAsync(int? inspectorId, CancellationToken cancellationToken) =>
        await (from visit in dbContext.Inspections.AsNoTracking()
               join lead in dbContext.Leads.AsNoTracking() on visit.LeadId equals lead.Id
               join inspector in dbContext.Users on visit.InspectorId equals inspector.Id
               where visit.CompletedAt == null
                   && lead.Status != LeadStatus.Disqualified
                   && (inspectorId == null || visit.InspectorId == inspectorId)
               select new VisitFact(
                   visit.Id,
                   new BoardCustomer(lead.Id, lead.Name, lead.Phone != null, lead.Email != null),
                   visit.ScheduledAt,
                   inspector.Name))
            .ToListAsync(cancellationToken);

    private async Task<List<LeadFact>> GetLeadsAsync(int? inspectorId, CancellationToken cancellationToken) =>
        await dbContext.Leads.AsNoTracking()
            .Where(lead => lead.Status == LeadStatus.New || lead.Status == LeadStatus.InspectionDone)
            .Where(lead => inspectorId == null || lead.AssignedInspectorId == inspectorId)

            // A reopened visit is open again and drawn as the visit it is; the Lead is not drawn twice.
            .Where(lead => !dbContext.Inspections.Any(visit => visit.LeadId == lead.Id && visit.CompletedAt == null))
            .Select(lead => new
            {
                lead.Id,
                lead.Name,
                HasPhone = lead.Phone != null,
                HasEmail = lead.Email != null,
                lead.Status,
                lead.CreatedAt,
                Visit = dbContext.Inspections
                    .Where(visit => visit.LeadId == lead.Id)
                    .OrderByDescending(visit => visit.CompletedAt)
                    .ThenByDescending(visit => visit.Id)
                    .Select(visit => new { visit.Id, visit.CompletedAt })
                    .FirstOrDefault(),
            })
            .Select(lead => new LeadFact(
                new BoardCustomer(lead.Id, lead.Name, lead.HasPhone, lead.HasEmail),
                lead.Status,
                lead.CreatedAt,
                lead.Visit == null ? null : lead.Visit.Id,
                lead.Visit == null ? null : lead.Visit.CompletedAt))
            .ToListAsync(cancellationToken);

    private async Task<List<AngebotFact>> GetAngeboteAsync(int? inspectorId, CancellationToken cancellationToken) =>
        await (from angebot in dbContext.Angebote.AsNoTracking()
               join lead in dbContext.Leads.AsNoTracking() on angebot.LeadId equals lead.Id
               where angebot.Status != AngebotStatus.CustomerRejected
                   && angebot.Status != AngebotStatus.Superseded
                   && (angebot.Status != AngebotStatus.CustomerApproved
                       || !dbContext.Projects.Any(project => project.AngebotId == angebot.Id))
                   && (inspectorId == null || angebot.CreatedByInspectorId == inspectorId)
               select new AngebotFact(
                   angebot.Id,
                   new BoardCustomer(lead.Id, lead.Name, lead.Phone != null, lead.Email != null),
                   angebot.Status,
                   angebot.CreatedAt,
                   angebot.SentAt,
                   angebot.DecisionAt,
                   angebot.GrossTotal.Amount))
            .ToListAsync(cancellationToken);

    private async Task<List<ProjectFact>> GetProjectsAsync(int? inspectorId, CancellationToken cancellationToken)
    {
        var open = dbContext.Projects.AsNoTracking().Where(project => project.Status != ProjectStatus.Completed);

        if (inspectorId.HasValue)
        {
            open = open.AssignedTo(inspectorId.Value, dbContext);
        }

        // Read as rows and added up here, because a value-converted Money does not translate inside a
        // grouped SUM. The exclusion of voided invoices is GetInvoiceBalanceAsync's.
        var invoices = await dbContext.Invoices.AsNoTracking()
            .Where(invoice => invoice.Status != InvoiceStatus.Void && open.Any(project => project.Id == invoice.ProjectId))
            .Select(invoice => new { invoice.ProjectId, invoice.Status, Gross = invoice.GrossAmount.Amount })
            .ToListAsync(cancellationToken);
        var byProject = invoices.ToLookup(invoice => invoice.ProjectId);

        var projects = await (from project in open
                              join angebot in dbContext.Angebote.AsNoTracking() on project.AngebotId equals angebot.Id
                              join customer in dbContext.Customers.AsNoTracking() on project.CustomerId equals customer.Id
                              select new
                              {
                                  project.Id,
                                  AngebotId = angebot.Id,
                                  Customer = new BoardCustomer(
                                      angebot.LeadId, customer.Name, customer.Phone != "", customer.Email != null),
                                  project.Status,
                                  project.CreatedAt,
                                  AgreedTotal = project.AgreedTotal.Amount,
                              })
            .ToListAsync(cancellationToken);

        return
        [
            .. projects.Select(project => new ProjectFact(
                project.Id,
                project.AngebotId,
                project.Customer,
                project.Status,
                project.CreatedAt,
                project.AgreedTotal,
                byProject[project.Id].Sum(invoice => invoice.Gross),
                byProject[project.Id].Any(invoice => invoice.Status != InvoiceStatus.Paid))),
        ];
    }

    private async Task<List<InvoiceFact>> GetInvoicesAsync(CancellationToken cancellationToken) =>
        await (from invoice in dbContext.Invoices.AsNoTracking()
               join project in dbContext.Projects.AsNoTracking() on invoice.ProjectId equals project.Id
               join angebot in dbContext.Angebote.AsNoTracking() on project.AngebotId equals angebot.Id
               join customer in dbContext.Customers.AsNoTracking() on project.CustomerId equals customer.Id
               where invoice.Status != InvoiceStatus.Paid && invoice.Status != InvoiceStatus.Void
               select new InvoiceFact(
                   invoice.Id,
                   project.Id,
                   new BoardCustomer(angebot.LeadId, customer.Name, customer.Phone != "", customer.Email != null),
                   invoice.Status,
                   invoice.IssueDate,
                   invoice.DueDate,
                   invoice.GrossAmount.Amount))
            .ToListAsync(cancellationToken);
}
