using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using RenoTrack.Api.RateLimiting;

namespace RenoTrack.Api.Tests.Auth;

/// <summary>Signing out ends the session on the server (D123), and sign-in attempts are limited (D128).</summary>
[Collection("Api")]
public sealed class LogoutAndLoginLimitTests(RenoTrackApiFactory factory)
{
    private static Task<HttpResponseMessage> LoginAsync(HttpClient client, string password = RenoTrackApiFactory.InspectorPassword) =>
        client.PostAsJsonAsync("/api/v1/auth/login", new { email = RenoTrackApiFactory.InspectorEmail, password });

    private static async Task<string> RefreshTokenAsync(HttpClient client) =>
        (await (await LoginAsync(client)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("refreshToken").GetString()!;

    private static async Task<HttpStatusCode> RefreshAsync(HttpClient client, string refreshToken) =>
        (await client.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken })).StatusCode;

    [Fact]
    public async Task After_a_logout_the_refresh_token_is_worthless_and_other_sessions_go_on()
    {
        using var client = factory.CreateClient();
        var here = await RefreshTokenAsync(client);
        var otherDevice = await RefreshTokenAsync(client);

        var logout = await client.PostAsJsonAsync("/api/v1/auth/logout", new { refreshToken = here });

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, await RefreshAsync(client, here));
        Assert.Equal(HttpStatusCode.OK, await RefreshAsync(client, otherDevice));
    }

    /// <summary>The same answer for a token nobody issued, so the endpoint cannot be used to test tokens.</summary>
    [Fact]
    public async Task Logging_out_with_an_unknown_token_answers_the_same()
    {
        using var client = factory.CreateClient();
        var logout = await client.PostAsJsonAsync("/api/v1/auth/logout", new { refreshToken = "nobody-issued-this" });
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
    }

    [Fact]
    public async Task Too_many_attempts_are_refused_even_with_the_right_password_and_refresh_still_works()
    {
        using var throttled = factory.WithWebHostBuilder(builder => builder.UseSetting(
            $"{LoginRateLimitOptions.SectionName}:{nameof(LoginRateLimitOptions.PermitLimit)}", "2"));
        using var client = throttled.CreateClient();
        var refreshToken = await RefreshTokenAsync(client);
        await client.PostAsJsonAsync("/api/v1/auth/login", new { email = "nobody@renotrack.test", password = "wrong" });

        var third = await LoginAsync(client);

        Assert.Equal(HttpStatusCode.TooManyRequests, third.StatusCode);
        Assert.Equal(LoginRateLimitOptions.DefaultWindowSeconds, third.Headers.RetryAfter!.Delta!.Value.TotalSeconds);
        Assert.Equal(HttpStatusCode.OK, await RefreshAsync(client, refreshToken));
    }
}
