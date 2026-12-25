using System.Globalization;

namespace RenoTrack.Application.Common;

/// <summary>
/// The audit details of a moved visit: written by <c>RescheduleInspection</c>, read by the Lead's
/// timeline (D121, D133). One place for both, so the reader cannot drift from the writer.
/// </summary>
public static class VisitMoveDetails
{
    private const string From = "From=";
    private const string To = "; To=";

    public static string Format(DateTime from, DateTime to) =>
        string.Create(CultureInfo.InvariantCulture, $"{From}{from:s}{To}{to:s}");

    public static (DateTime From, DateTime To)? Parse(string? details)
    {
        var separator = details?.IndexOf(To, StringComparison.Ordinal) ?? -1;
        if (details is null || separator < 0 || !details.StartsWith(From, StringComparison.Ordinal))
        {
            return null;
        }

        return TryRead(details[From.Length..separator], out var from)
            && TryRead(details[(separator + To.Length)..], out var to)
                ? (from, to)
                : null;
    }

    private static bool TryRead(string value, out DateTime result) =>
        DateTime.TryParseExact(value, "s", CultureInfo.InvariantCulture, DateTimeStyles.None, out result);
}
