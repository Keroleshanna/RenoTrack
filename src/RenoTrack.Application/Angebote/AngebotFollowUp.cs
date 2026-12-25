namespace RenoTrack.Application.Angebote;

/// <summary>
/// When an unanswered quote is worth a telephone call (<b>D130</b>).
/// </summary>
/// <remarks>
/// A reading aid and nothing more: no status changes, no reminder is sent, and the customer's link is
/// untouched. It lives here so the Cockpit's figure and the filtered list can never use two different
/// numbers of days.
/// </remarks>
public static class AngebotFollowUp
{
    /// <summary>A week: long enough to have read the quote, early enough for the call to matter.</summary>
    public const int WaitingDays = 7;

    /// <summary>A quote sent before this instant and still <c>Sent</c> is due for a follow-up.</summary>
    public static DateTime SentBefore(TimeProvider clock) =>
        clock.GetUtcNow().UtcDateTime.AddDays(-WaitingDays);
}
