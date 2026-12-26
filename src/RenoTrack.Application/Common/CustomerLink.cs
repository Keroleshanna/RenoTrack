using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Common;

/// <summary>Whether a customer's link may still be handed over.</summary>
internal static class CustomerLink
{
    /// <summary>Never makes a new link: reading a message must not change anything (D163).</summary>
    public static TokenLink RequireUsable(TokenLink? link, DateTime now, string document) =>
        link is not null && link.UsedAt is null && !link.IsExpired(now)
            ? link
            : throw Unavailable(document);

    public static ConflictException Unavailable(string document) =>
        new($"{document} has no link that can be sent to the customer.", ConflictReason.CustomerLinkUnavailable);
}
