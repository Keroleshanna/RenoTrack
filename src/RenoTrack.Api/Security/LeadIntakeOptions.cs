using System.Security.Cryptography;
using System.Text;

namespace RenoTrack.Api.Security;

/// <summary>
/// The optional shared secret the company website's backend presents to
/// <c>POST /api/v1/leads</c>, bound from the <c>LeadIntake</c> configuration section (D118).
/// </summary>
/// <remarks>
/// <para>
/// <b>Not configured means the endpoint stays as anonymous as it was under D109.</b> That keeps
/// existing environments working. It is not a finished production state: the key must be configured
/// before a company website is connected (<c>DEPLOYMENT_CONFIGURATION.md</c>).
/// </para>
/// <para>
/// <b>Only a hash of the key is kept</b>, and no message built here contains the value.
/// </para>
/// </remarks>
public sealed class LeadIntakeOptions
{
    public const string SectionName = "LeadIntake";
    public const string WebsiteKeySetting = $"{SectionName}:WebsiteKey";

    /// <summary>Carries the shared secret. Not <c>Authorization</c>, which belongs to staff JWTs.</summary>
    public const string KeyHeaderName = "X-RenoTrack-Intake-Key";

    /// <summary>The website visitor's address. Believed only beside a valid key.</summary>
    public const string VisitorAddressHeaderName = "X-RenoTrack-Visitor-IP";

    public const int MinimumKeyLength = 32;

    private readonly byte[]? _keyHash;

    /// <exception cref="InvalidOperationException">The key is present but unusable.</exception>
    public LeadIntakeOptions(string? websiteKey)
    {
        // Absent is a choice. Present but empty is a secret that failed to arrive, and treating it
        // as "no key" would silently open an endpoint the operator meant to protect.
        if (websiteKey is null)
        {
            return;
        }

        // Printable ASCII without spaces: anything else cannot be relied on to survive an HTTP header.
        if (websiteKey.Length < MinimumKeyLength || websiteKey.Any(character => character is < '!' or > '~'))
        {
            throw new InvalidOperationException(
                $"Configuration '{WebsiteKeySetting}' must be at least {MinimumKeyLength} printable ASCII characters " +
                "without spaces. Remove the setting entirely to run without a website intake key.");
        }

        _keyHash = Hash(websiteKey);
    }

    /// <summary>Whether this deployment requires the key.</summary>
    public bool IsProtected => _keyHash is not null;

    /// <summary>
    /// Whether the request carries the configured key. Always false when none is configured, so an
    /// unprotected deployment never believes a visitor address either.
    /// </summary>
    /// <remarks>
    /// Hashing both sides first gives <see cref="CryptographicOperations.FixedTimeEquals"/> equal
    /// lengths, so the comparison discloses neither the key's content nor its length.
    /// </remarks>
    public bool HasValidKey(HttpRequest request) =>
        _keyHash is not null
        && request.Headers[KeyHeaderName] is [{ } supplied]
        && CryptographicOperations.FixedTimeEquals(Hash(supplied), _keyHash);

    private static byte[] Hash(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));
}
