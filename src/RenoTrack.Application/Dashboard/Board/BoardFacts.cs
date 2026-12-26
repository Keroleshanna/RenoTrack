using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Dashboard.Board;

/// <summary>
/// The open work as it stands in the tables, without any judgement about it: that is
/// <see cref="BoardRules"/>' part. Finished work never reaches it.
/// </summary>
public sealed record BoardFacts(
    IReadOnlyList<VisitFact> Visits,
    IReadOnlyList<LeadFact> Leads,
    IReadOnlyList<AngebotFact> Angebote,
    IReadOnlyList<ProjectFact> Projects,
    IReadOnlyList<InvoiceFact> Invoices);

/// <summary>Who it is about, joined from the Lead.</summary>
public sealed record BoardCustomer(int LeadId, string Name, bool HasPhone, bool HasEmail);

/// <summary>A visit that is not completed. Never one of a disqualified Lead (BR-16).</summary>
public sealed record VisitFact(
    int InspectionId,
    BoardCustomer Customer,
    DateTime ScheduledAt,
    string InspectorName);

/// <summary>A Lead that has neither an open visit nor an Angebot: <c>New</c> or <c>InspectionDone</c>.</summary>
public sealed record LeadFact(
    BoardCustomer Customer,
    LeadStatus Status,
    DateTime CreatedAt,
    int? InspectionId,
    DateTime? VisitedAt);

/// <summary>An Angebot that is not decided against, or accepted and still without a Project.</summary>
public sealed record AngebotFact(
    int AngebotId,
    BoardCustomer Customer,
    AngebotStatus Status,
    DateTime CreatedAt,
    DateTime? SentAt,
    DateTime? DecisionAt,
    decimal GrossTotal);

/// <param name="Invoiced">Without the voided invoices (BR-3).</param>
public sealed record ProjectFact(
    int ProjectId,
    int AngebotId,
    BoardCustomer Customer,
    ProjectStatus Status,
    DateTime CreatedAt,
    decimal AgreedTotal,
    decimal Invoiced,
    bool HasUnpaidInvoice);

/// <summary>A draft, or an invoice that was sent and not paid.</summary>
public sealed record InvoiceFact(
    int InvoiceId,
    int ProjectId,
    BoardCustomer Customer,
    InvoiceStatus Status,
    DateTime IssueDate,
    DateTime DueDate,
    decimal GrossAmount);
