namespace RenoTrack.Domain.Entities;

/// <summary>
/// The length guard every entity's text goes through (<b>D109</b>).
/// </summary>
/// <remarks>
/// A length that is only a column width passes every check and then fails at the database: an ordinary
/// over-long description answered as a 500. Measured after trimming, because that is what is stored.
/// Safe in a constructor: the column already limits every stored row, so it holds on every read too
/// (CLAUDE.md §2).
/// </remarks>
internal static class TextGuard
{
    public static string Fits(string value, int maxLength, string paramName)
    {
        var trimmed = value.Trim();

        return trimmed.Length <= maxLength
            ? trimmed
            : throw new ArgumentException($"The text must not be longer than {maxLength} characters.", paramName);
    }

    public static string? FitsOrNull(string? value, int maxLength, string paramName) =>
        value is null ? null : Fits(value, maxLength, paramName);
}
