using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace RenoTrack.Api.Tests.Notifications;

/// <summary>
/// <c>/api/v1/news</c>, the number on the Dashboard's badge (D160): the role gate, and that a real
/// enquiry from the website raises it and looking at it clears it. What counts is proven in <c>NewsFeedTests</c>.
/// </summary>
[Collection("Api")]
public sealed class NewsEndpointTests(RenoTrackApiFactory factory)
{
    private const string Endpoint = "/api/v1/news";

    [Fact]
    public async Task A_website_enquiry_is_new_until_it_was_looked_at()
    {
        using var client = await ClientAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);
        await SeeAsync(client, await ReadAsync(client));

        using var website = factory.CreateClient();
        var submitted = await website.PostAsJsonAsync(
            "/api/v1/leads", new { name = "Familie Neu", phone = "0221 1", email = "neu@example.test" });
        Assert.True(submitted.IsSuccessStatusCode);

        var news = await ReadAsync(client);
        Assert.Equal(1, news.GetProperty("unseen").GetInt32());
        Assert.Equal(1, news.GetProperty("unseenLeads").GetInt32());
        var first = news.GetProperty("items")[0];
        Assert.Equal("NewLead", first.GetProperty("kind").GetString());
        Assert.Equal("Familie Neu", first.GetProperty("customerName").GetString());
        Assert.True(first.GetProperty("isNew").GetBoolean());

        await SeeAsync(client, news);
        Assert.Equal(0, (await ReadAsync(client)).GetProperty("unseen").GetInt32());
    }

    [Fact]
    public async Task Inspector_is_forbidden_and_a_stranger_unauthorized()
    {
        using var inspector = await ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword);
        Assert.Equal(HttpStatusCode.Forbidden, (await inspector.GetAsync(Endpoint)).StatusCode);
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await inspector.PostAsJsonAsync($"{Endpoint}/seen", new { seenThrough = DateTimeOffset.UtcNow })).StatusCode);

        using var stranger = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await stranger.GetAsync(Endpoint)).StatusCode);
    }

    private static async Task<JsonElement> ReadAsync(HttpClient client)
    {
        var response = await client.GetAsync(Endpoint);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static async Task SeeAsync(HttpClient client, JsonElement news)
    {
        var seenThrough = news.GetProperty("asOf").GetString();
        var response = await client.PostAsJsonAsync($"{Endpoint}/seen", new { seenThrough });
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    private async Task<HttpClient> ClientAsync(string email, string password)
    {
        var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password });
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        return client;
    }
}
