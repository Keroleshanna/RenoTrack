using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Invoices.Dtos;

/// <summary>
/// One row of the Invoice list — the Rechnungen workspace and the Cockpit's receivables figures.
/// </summary>
/// <remarks>
/// <para>
/// <b>Deliberately not <see cref="InvoiceDto"/>.</b> That is the create/transition response for one
/// Invoice the caller already has context for. A list is read without that context, so this carries
/// the customer's name (joined through Project → Customer in the projection) and <c>PaidAt</c>.
/// </para>
/// <para>
/// <b><c>PaidAt</c> is derived, not stored.</b> <c>Invoice</c> has no such column — payment is
/// recorded as a <c>Payment</c> child, and <c>MarkPaid</c> always creates exactly one for the full
/// gross amount (Phase 8 supports no partial payment). So the latest payment date *is* the paid
/// date, and the projection reads it rather than the schema gaining a denormalised field.
/// </para>
/// <para>
/// <b><c>IsOverdue</c> is derived when read, not stored</b> (D124). Nothing ever sets
/// <c>InvoiceStatus.Overdue</c> — there is no scheduler. The flag is here because every browser
/// answered the question with its own clock and time zone, so the badge, the filter and the total
/// could disagree about the same invoice. "Today" is the date in Germany, on the server.
/// </para>
/// </remarks>
public sealed record InvoiceListItemDto(
    int Id,
    string InvoiceNumber,
    int ProjectId,
    int CustomerId,
    string CustomerName,
    InvoiceStatus Status,
    DateTime IssueDate,
    DateTime DueDate,
    decimal NetAmount,
    decimal VatAmount,
    decimal GrossAmount,
    DateTime? PaidAt,
    string? VoidReason,
    bool IsOverdue);

/// <summary>
/// The company's receivables: what is owed now, and what one calendar year brought (<b>D125</b>).
/// </summary>
/// <remarks>
/// <para>
/// Computed in SQL over the whole invoice book, never by summing a page.
/// </para>
/// <para>
/// <b>Two kinds of figure, and mixing them was the defect.</b> <c>Draft</c>, <c>Open</c> and
/// <c>Overdue</c> are positions: everything outstanding today, whatever year it was issued in.
/// <c>Issued</c>, <c>Paid</c> and <c>Voided</c> are flows within <see cref="Year"/>. The first version
/// reported an all-time total under a "this year" label and counted unsent drafts as money customers
/// owe.
/// </para>
/// <para>
/// <c>Paid</c> counts by the payment date and <c>Issued</c> by the invoice date, so they describe
/// different invoices and are not expected to add up to each other.
/// </para>
/// </remarks>
/// <param name="Year">The calendar year, in Germany, that the flow figures cover.</param>
/// <param name="DraftGross">Created and not sent. No customer owes this yet.</param>
/// <param name="OpenGross">Sent and unpaid, including what is overdue.</param>
/// <param name="OverdueGross">The part of <paramref name="OpenGross"/> whose due date has passed.</param>
/// <param name="IssuedGross">Dated in <paramref name="Year"/> and sent, paid or not. No drafts, no voided ones.</param>
/// <param name="PaidGross">Payments dated in <paramref name="Year"/>.</param>
/// <param name="VoidedGross">Dated in <paramref name="Year"/> and voided since (BR-9 keeps the number).</param>
public sealed record ReceivablesSummaryDto(
    int Year,
    decimal DraftGross,
    int DraftCount,
    decimal OpenGross,
    int OpenCount,
    decimal OverdueGross,
    int OverdueCount,
    decimal IssuedGross,
    int IssuedCount,
    decimal PaidGross,
    decimal VoidedGross);
