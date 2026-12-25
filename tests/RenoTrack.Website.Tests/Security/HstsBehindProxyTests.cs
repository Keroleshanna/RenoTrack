using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;

namespace RenoTrack.Website.Tests.Security;

/// <summary>
/// A real deployment: the proxy ends TLS and speaks plain HTTP to the Website. Only the proxy that configuration
/// names may say that the customer's request was HTTPS, and only then is HSTS sent (D146, as the API since D119).
/// </summary>
public sealed class HstsBehindProxyTests : IClassFixture<CustomerWebsiteFactory>
{
    private const string TrustedProxy = "10.20.30.40";

    private readonly WebApplicationFactory<Program> behindProxy;

    public HstsBehindProxyTests(CustomerWebsiteFactory factory) =>
        behindProxy = factory.WithWebHostBuilder(
            builder => builder.UseSetting("TrustedForwarders:KnownProxies:0", TrustedProxy));

    [Theory]
    [InlineData(TrustedProxy, true)]
    [InlineData("10.20.30.41", false)]
    public async Task Hsts_follows_the_trusted_forwarded_scheme(string peer, bool expected)
    {
        var context = await behindProxy.Server.SendAsync(request =>
        {
            request.Connection.RemoteIpAddress = IPAddress.Parse(peer);
            request.Request.Method = HttpMethods.Get;
            request.Request.Scheme = "http";
            request.Request.Host = new HostString("www.renotrack.test");
            request.Request.Path = "/angebot/some-token";
            request.Request.Headers["X-Forwarded-For"] = "203.0.113.7";
            request.Request.Headers["X-Forwarded-Proto"] = "https";
        });

        Assert.Equal(expected, context.Response.Headers.ContainsKey("Strict-Transport-Security"));
    }
}
