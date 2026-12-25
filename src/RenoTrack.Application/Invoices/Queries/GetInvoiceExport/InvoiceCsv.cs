using System.Globalization;
using System.Text;
using RenoTrack.Application.Common;
using RenoTrack.Application.Invoices.Dtos;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Invoices.Queries.GetInvoiceExport;

/// <summary>
/// The invoice list as a file German Excel opens correctly: semicolons, decimal commas, a UTF-8 mark
/// (<b>D135</b>).
/// </summary>
/// <remarks>Every figure is the stored one, only formatted (D78). It is a list and not a DATEV export.</remarks>
internal static class InvoiceCsv
{
    private static readonly CultureInfo German = CultureInfo.GetCultureInfo("de-DE");

    private static readonly string[] Header =
    [
        "Rechnungsnummer", "Rechnungsdatum", "Fällig am", "Kunde", "Status",
        "Netto", "MwSt", "Brutto", "Bezahlt am", "Stornogrund",
    ];

    public static byte[] Write(IEnumerable<InvoiceListItemDto> invoices, InvoiceCalendar calendar)
    {
        var text = new StringBuilder();
        AppendRow(text, Header);

        foreach (var invoice in invoices)
        {
            AppendRow(text,
            [
                invoice.InvoiceNumber,
                calendar.DateOf(invoice.IssueDate).ToString("dd.MM.yyyy", German),
                invoice.DueDate.ToString("dd.MM.yyyy", German),
                invoice.CustomerName,
                StatusOf(invoice),
                Amount(invoice.NetAmount),
                Amount(invoice.VatAmount),
                Amount(invoice.GrossAmount),
                invoice.PaidAt?.ToString("dd.MM.yyyy", German) ?? string.Empty,
                invoice.VoidReason ?? string.Empty,
            ]);
        }

        return [.. Encoding.UTF8.Preamble, .. Encoding.UTF8.GetBytes(text.ToString())];
    }

    // Without thousands separators: Excel would otherwise read "1.234,50" as text.
    private static string Amount(decimal value) => value.ToString("0.00", German);

    private static string StatusOf(InvoiceListItemDto invoice) => invoice.Status switch
    {
        InvoiceStatus.Paid => "Bezahlt",
        InvoiceStatus.Void => "Storniert",
        InvoiceStatus.Draft => "Entwurf",
        _ => invoice.IsOverdue ? "Überfällig" : "Offen",
    };

    private static void AppendRow(StringBuilder text, IReadOnlyList<string> cells) =>
        text.AppendJoin(';', cells.Select(Cell)).Append("\r\n");

    /// <remarks>
    /// A cell that starts like a formula is executed by a spreadsheet. A customer types their own name on
    /// the website, so the name is untrusted here; a leading apostrophe makes it plain text.
    /// </remarks>
    private static string Cell(string value)
    {
        var safe = value.Length > 0 && value[0] is '=' or '+' or '-' or '@' or '\t' or '\r' ? "'" + value : value;

        return safe.AsSpan().IndexOfAny(";\"\r\n") >= 0
            ? $"\"{safe.Replace("\"", "\"\"")}\""
            : safe;
    }
}
