using RenoTrack.Application.Dashboard.Dtos;

namespace RenoTrack.Application.Dashboard.Board;

/// <summary>Turns the open work into placed items, in the order they are drawn.</summary>
public static class BoardComposer
{
    public static IReadOnlyList<BoardItemDto> Compose(BoardFacts facts, BoardViewer viewer)
    {
        var items = facts.Visits.Select(visit => FromVisit(visit, viewer))
            .Concat(facts.Leads.Select(lead => FromLead(lead, viewer)))
            .Concat(facts.Angebote.Select(angebot => FromAngebot(angebot, viewer)))
            .Concat(facts.Projects.Select(project => FromProject(project, viewer)))
            .Concat(facts.Invoices.Select(invoice => FromInvoice(invoice, viewer)));

        return
        [
            .. items
                .OfType<BoardItemDto>()
                .OrderBy(item => item.Station)
                .ThenBy(item => item.Turn)
                .ThenBy(WaitingFrom)
                .ThenBy(item => item.Kind)
                .ThenBy(item => item.Id),
        ];
    }

    /// <summary>"Als Nächstes": everything with a step, most urgent first and the oldest first within it.</summary>
    public static IReadOnlyList<BoardItemDto> Queue(IEnumerable<BoardItemDto> items) =>
    [
        .. items
            .Where(item => item.Step is not null)
            .OrderBy(item => BoardRules.QueueRank(item.Step!.Value))
            .ThenBy(WaitingFrom)
            .ThenBy(item => item.Id)
            .Take(BoardRules.QueueLength),
    ];

    // One of the three is always set. They differ by hours at most in what they mean by a day, which
    // decides nothing but the order of two marks.
    private static DateTime? WaitingFrom(BoardItemDto item) => item.ScheduledAt ?? item.DueDate ?? item.Since;

    private static BoardItemDto FromVisit(VisitFact visit, BoardViewer viewer) =>
        Item(BoardItemKind.Lead, visit.Customer.LeadId, visit.Customer, BoardRules.PlaceVisit(visit.ScheduledAt, viewer)) with
        {
            InspectionId = visit.InspectionId,
            ScheduledAt = visit.ScheduledAt,
            InspectorName = visit.InspectorName,
            IsVisitToday = BoardRules.IsToday(visit.ScheduledAt, viewer),
        };

    private static BoardItemDto? FromLead(LeadFact lead, BoardViewer viewer) =>
        BoardRules.PlaceLead(lead.Status, viewer) is { } placement
            ? Item(BoardItemKind.Lead, lead.Customer.LeadId, lead.Customer, placement) with
            {
                InspectionId = lead.InspectionId,
                Since = lead.VisitedAt ?? lead.CreatedAt,
            }
            : null;

    private static BoardItemDto? FromAngebot(AngebotFact angebot, BoardViewer viewer) =>
        BoardRules.PlaceAngebot(angebot.Status, angebot.SentAt, viewer) is { } placement
            ? Item(BoardItemKind.Angebot, angebot.AngebotId, angebot.Customer, placement) with
            {
                AngebotId = angebot.AngebotId,
                Since = angebot.DecisionAt ?? angebot.SentAt ?? angebot.CreatedAt,
                Amount = angebot.GrossTotal,
            }
            : null;

    private static BoardItemDto? FromProject(ProjectFact project, BoardViewer viewer) =>
        BoardRules.PlaceProject(
            project.Status, project.AgreedTotal, project.Invoiced, project.HasUnpaidInvoice, viewer) is { } placement
            ? Item(BoardItemKind.Project, project.ProjectId, project.Customer, placement) with
            {
                AngebotId = project.AngebotId,
                ProjectId = project.ProjectId,
                Since = project.CreatedAt,
                Amount = project.AgreedTotal,
                InvoicedAmount = project.Invoiced,
                IsOnHold = project.Status == Domain.Enums.ProjectStatus.OnHold,
            }
            : null;

    private static BoardItemDto? FromInvoice(InvoiceFact invoice, BoardViewer viewer) =>
        BoardRules.PlaceInvoice(invoice.Status, invoice.DueDate, viewer) is { } placement
            ? Item(BoardItemKind.Invoice, invoice.InvoiceId, invoice.Customer, placement) with
            {
                ProjectId = invoice.ProjectId,
                Since = invoice.IssueDate,
                DueDate = invoice.DueDate,
                Amount = invoice.GrossAmount,
            }
            : null;

    private static BoardItemDto Item(BoardItemKind kind, int id, BoardCustomer customer, BoardPlacement placement) =>
        new(
            kind,
            id,
            customer.LeadId,
            InspectionId: null,
            AngebotId: null,
            ProjectId: null,
            customer.Name,
            placement.Station,
            placement.Turn,
            placement.Step,
            Since: null,
            ScheduledAt: null,
            DueDate: null,
            InspectorName: null,
            Amount: null,
            InvoicedAmount: null,
            customer.HasPhone,
            customer.HasEmail,
            IsOnHold: false,
            IsVisitToday: false);
}
