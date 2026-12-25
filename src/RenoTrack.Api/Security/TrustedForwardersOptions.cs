using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

namespace RenoTrack.Api.Security;

/// <summary>
/// The explicit allowlist of proxies whose <c>X-Forwarded-*</c> headers the API will believe,
/// bound from the <c>TrustedForwarders</c> configuration section (D97).
/// </summary>
/// <remarks>
/// <para>
/// <b>This is the trust boundary D65 declined to invent.</b> The public rate limiter partitions on
/// <c>Connection.RemoteIpAddress</c> and has always refused to read <c>X-Forwarded-For</c>, because
/// believing a forwarded header with no known proxy trust boundary lets any caller mint a fresh
/// partition per request and defeat the limiter entirely. D97 supplies the missing half: with a
/// forwarder named here, and only then, the limiter sees the real customer again instead of
/// collapsing every customer behind the Website into one bucket.
/// </para>
/// <para>
/// <b>Empty means trust nothing, and empty is the default.</b> ASP.NET Core's own
/// <c>ForwardedHeadersOptions</c> ships with loopback pre-trusted; this type clears that and adds
/// only what an operator names, so a deployment that has configured nothing behaves exactly as the
/// system did before D97 rather than quietly believing a header. For a trust boundary, "fails
/// closed when unconfigured" is the only safe default — the same stance
/// <c>LeadsController.RequestingInspectorId()</c> takes on role scope, and the same reason
/// <c>DevelopmentBootstrap</c> refuses rather than assumes.
/// </para>
/// <para>
/// <b>Deliberately duplicated between the API and the Website</b> rather than shared. The Website
/// references no backend project (<c>CLAUDE.md</c> §1), and inventing a shared library to hold two
/// short lists would breach that boundary to save a few lines — the speculative abstraction §4
/// forbids, applied to configuration.
/// </para>
/// </remarks>
public sealed class TrustedForwardersOptions
{
    public const string SectionName = "TrustedForwarders";

    /// <summary>Individual proxy addresses, e.g. <c>10.0.0.7</c>.</summary>
    public string[] KnownProxies { get; init; } = [];

    /// <summary>
    /// Proxy networks in CIDR form, e.g. <c>10.0.0.0/8</c>. The address must be the canonical
    /// network address for its prefix: <c>10.0.0.1/8</c> is refused at startup rather than
    /// silently widened to <c>10.0.0.0/8</c>. A single host belongs in
    /// <see cref="KnownProxies"/>.
    /// </summary>
    public string[] KnownNetworks { get; init; } = [];

    /// <summary>Whether any forwarder is trusted at all.</summary>
    public bool IsConfigured => KnownProxies.Length > 0 || KnownNetworks.Length > 0;

    /// <summary>
    /// Builds the framework options, failing startup on a malformed entry rather than skipping it.
    /// A typo in a proxy address must not silently shrink the trust list — the result would be a
    /// limiter that looks configured and is not.
    /// </summary>
    /// <exception cref="InvalidOperationException">An entry is not a valid address or network.</exception>
    public ForwardedHeadersOptions Build()
    {
        var options = new ForwardedHeadersOptions
        {
            ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto,

            // One hop by default: the API expects exactly one trusted forwarder in front of it — the Website, or a
            // reverse proxy.
            // A larger value would let a proxy that is trusted for one hop assert a chain.
            ForwardLimit = 1,
        };

        // The framework pre-trusts loopback. Cleared, so the only trusted forwarders are the ones
        // configuration names.
        options.KnownProxies.Clear();
        options.KnownIPNetworks.Clear();

        foreach (var proxy in KnownProxies)
        {
            if (!IPAddress.TryParse(proxy, out var address))
            {
                throw new InvalidOperationException(
                    $"Configuration '{SectionName}:{nameof(KnownProxies)}' contains '{proxy}', which is not a " +
                    "valid IP address.");
            }

            options.KnownProxies.Add(address);
        }

        foreach (var network in KnownNetworks)
        {
            // System.Net.IPNetwork.TryParse, fully qualified: `IPNetwork` also exists in
            // Microsoft.AspNetCore.HttpOverrides (imported here for the ForwardedHeaders flags), and
            // that older type is what the now-obsolete KnownNetworks property held. KnownIPNetworks
            // is its replacement and takes the System.Net type.
            if (!System.Net.IPNetwork.TryParse(network, out var parsed))
            {
                throw new InvalidOperationException(
                    $"Configuration '{SectionName}:{nameof(KnownNetworks)}' contains '{network}', which is not a " +
                    "valid CIDR network, e.g. '10.0.0.0/8'.");
            }

            // A /0 is canonical and trusts every address there is, so any caller could state its own address and
            // walk around every rate limit (D146).
            if (parsed.PrefixLength == 0)
            {
                throw new InvalidOperationException(
                    $"Configuration '{SectionName}:{nameof(KnownNetworks)}' contains '{network}', which trusts every " +
                    "address on the internet. Name the proxy itself or its own network.");
            }

            // Canonicality is enforced here because the framework does not enforce it, despite
            // documenting that it does. `System.Net.IPNetwork`'s own type remark claims "the
            // constructor and the parsing methods will throw in case there are non-zero bits after
            // the prefix", and its constructor declares an ArgumentException for exactly that. The
            // shipped implementation does neither: it calls ClearNonZeroBitsAfterNetworkPrefix and
            // silently normalises. Verified by reading dotnet/runtime at tag v10.0.11 — the version
            // CI installs — not inferred from the documentation, which is what got this wrong once
            // already.
            //
            // The consequence is a silent widening: TryParse("10.0.0.1/8") succeeds with
            // BaseAddress 10.0.0.0, so an operator who wrote a host address with a network prefix
            // would trust all 16,777,216 addresses in 10.0.0.0/8 rather than the one host they
            // meant. D97's principle is that a trust list must mean exactly what it says — "a list
            // that silently shrinks yields a limiter that looks configured and is not", and silently
            // *widening* is the same failure pointed the other way, with the worse blast radius.
            // Refusing at startup is the only reading under which the configuration is honest.
            //
            // A single host belongs in KnownProxies, which is exact-match and unaffected by this.
            var separatorIndex = network.LastIndexOf('/');
            var suppliedAddress = separatorIndex >= 0 ? network[..separatorIndex] : network;

            // TryParse succeeded above on this same slice, so this parse cannot fail; it is written
            // as a condition rather than an assumption so a future change to either side surfaces
            // as a refusal rather than as a silently skipped check.
            if (!IPAddress.TryParse(suppliedAddress, out var supplied) || !supplied.Equals(parsed.BaseAddress))
            {
                throw new InvalidOperationException(
                    $"Configuration '{SectionName}:{nameof(KnownNetworks)}' contains '{network}', whose address is " +
                    $"not the canonical network address for a /{parsed.PrefixLength} prefix. It would silently be " +
                    $"widened to '{parsed.BaseAddress}/{parsed.PrefixLength}', trusting every address in that " +
                    "range. Write the network address itself, with no bits set beyond the prefix length — or, to " +
                    $"trust a single host, put it in '{SectionName}:{nameof(KnownProxies)}' instead.");
            }

            options.KnownIPNetworks.Add(parsed);
        }

        return options;
    }
}
