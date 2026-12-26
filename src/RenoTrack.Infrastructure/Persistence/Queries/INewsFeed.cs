namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <summary>
/// The two events the company wants to hear about at once: a new enquiry from the website and an Angebot a
/// customer has accepted (<b>D160</b>).
/// </summary>
/// <remarks>
/// Owned by Infrastructure end to end, like <see cref="INotificationDeliveryQueries"/> and for the same
/// reason (D60): no aggregate, no invariant and no audit milestone. "Seen" is a mark on the account.
/// </remarks>
public interface INewsFeed
{
    Task<NewsDto> GetAsync(int userId, CancellationToken cancellationToken);

    /// <summary>
    /// Marks everything up to <paramref name="seenThrough"/> as seen. It never moves the mark back, nor
    /// past the present, so what arrives while the page is open still counts.
    /// </summary>
    Task MarkSeenAsync(int userId, DateTime seenThrough, CancellationToken cancellationToken);
}

/// <param name="AsOf">When this was read. Sent back to say what was seen.</param>
/// <param name="Unseen">The number on the badge.</param>
public sealed record NewsDto(
    DateTime AsOf,
    int Unseen,
    int UnseenLeads,
    int UnseenAcceptances,
    IReadOnlyList<NewsItemDto> Items);

/// <param name="EntityId">The Lead's or the Angebot's id, depending on <paramref name="Kind"/>.</param>
/// <param name="Reference">The Angebot's number. A Lead has none.</param>
public sealed record NewsItemDto(
    NewsKind Kind,
    int EntityId,
    string CustomerName,
    string? Reference,
    DateTime OccurredAt,
    bool IsNew);

public enum NewsKind
{
    NewLead,

    AngebotAccepted,
}
