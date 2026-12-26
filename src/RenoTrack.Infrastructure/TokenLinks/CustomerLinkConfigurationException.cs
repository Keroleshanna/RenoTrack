namespace RenoTrack.Infrastructure.TokenLinks;

/// <summary>
/// This deployment has no public address to put into a customer's link. A server defect, so it derives
/// from <see cref="Exception"/> and becomes a 500, never a 409 (D113's rule).
/// </summary>
public sealed class CustomerLinkConfigurationException(Exception cause)
    : Exception("A customer link cannot be written with the current configuration.", cause);
