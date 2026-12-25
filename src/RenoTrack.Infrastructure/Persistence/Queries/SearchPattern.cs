namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <summary>
/// Turns what a person typed into a <c>LIKE</c> pattern that means "contains exactly this".
/// </summary>
/// <remarks>
/// Without the escaping, a search for <c>50%</c> or <c>B_12</c> would match far more than it says:
/// <c>%</c>, <c>_</c> and <c>[</c> are wildcards in SQL Server. The value stays a parameter either way,
/// so this is about correct results and not about injection.
/// </remarks>
internal static class SearchPattern
{
    public const string Escape = "\\";

    public static string? Contains(string? term)
    {
        var trimmed = term?.Trim();
        return string.IsNullOrEmpty(trimmed)
            ? null
            : "%" + trimmed.Replace(@"\", @"\\").Replace("%", @"\%").Replace("_", @"\_").Replace("[", @"\[") + "%";
    }

    /// <summary>
    /// The digits of a phone search, or <see langword="null"/> when the term is not one.
    /// </summary>
    /// <remarks>
    /// Numbers are stored as they were typed ("0221 / 12 34-5"), so they are compared with the usual
    /// separators removed on both sides. Four digits is the point from which a match says something.
    /// </remarks>
    public static string? PhoneDigits(string? term)
    {
        if (string.IsNullOrWhiteSpace(term) || term.Any(c => !char.IsDigit(c) && !" +-/().".Contains(c)))
        {
            return null;
        }

        var digits = new string([.. term.Where(char.IsDigit)]);

        // A leading 0 or +49/0049 differs between how a number is stored and how it is typed.
        digits = digits.StartsWith("0049", StringComparison.Ordinal) ? digits[4..]
            : term.TrimStart().StartsWith("+49", StringComparison.Ordinal) ? digits[2..]
            : digits.TrimStart('0');

        return digits.Length >= 4 ? $"%{digits}%" : null;
    }
}
