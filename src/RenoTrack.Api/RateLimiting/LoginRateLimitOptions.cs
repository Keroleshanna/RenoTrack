namespace RenoTrack.Api.RateLimiting;

/// <summary>
/// How often one address may try to sign in (<b>D128</b>, SRS FR-10.3).
/// </summary>
/// <remarks>
/// <para>
/// Account lockout stops many guesses at one account. It does nothing against one common password tried
/// on many accounts, and each attempt costs a deliberately slow password hash. This limit is per client
/// address and covers both.
/// </para>
/// <para>
/// Twenty in five minutes leaves room for a whole office behind one address on a Monday morning.
/// <c>refresh</c> has no such limit: its credential is 256 random bits, and throttling it would only
/// interrupt people who are already signed in.
/// </para>
/// </remarks>
public sealed class LoginRateLimitOptions
{
    public const string SectionName = "RateLimiting:Login";

    public const string PolicyName = "login";

    public const int DefaultPermitLimit = 20;
    public const int DefaultWindowSeconds = 300;

    public int PermitLimit { get; init; } = DefaultPermitLimit;

    public int WindowSeconds { get; init; } = DefaultWindowSeconds;

    public TimeSpan Window => TimeSpan.FromSeconds(WindowSeconds);

    /// <summary>Fails startup naming the offending key, like the other two policies.</summary>
    public void Validate()
    {
        if (PermitLimit <= 0)
        {
            throw new InvalidOperationException(
                $"Configuration '{SectionName}:{nameof(PermitLimit)}' must be greater than zero.");
        }

        if (WindowSeconds <= 0)
        {
            throw new InvalidOperationException(
                $"Configuration '{SectionName}:{nameof(WindowSeconds)}' must be greater than zero.");
        }
    }
}
