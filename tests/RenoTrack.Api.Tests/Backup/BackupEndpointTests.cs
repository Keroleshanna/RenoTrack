using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace RenoTrack.Api.Tests.Backup;

/// <summary>
/// The Admin's backup page. The test host has no backup folder configured, which is also how CI and
/// any other installation without one behave: the page reports the feature as off and the button
/// is refused, while startup is unaffected.
/// </summary>
[Collection("Api")]
public sealed class BackupEndpointTests(RenoTrackApiFactory factory)
{
    private const string Endpoint = "/api/v1/backup";

    [Fact]
    public async Task Admin_sees_that_backups_are_not_set_up_here()
    {
        using var client = await ClientAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

        var response = await client.GetAsync(Endpoint);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body.GetProperty("configured").GetBoolean());
        Assert.Equal(0, body.GetProperty("recent").GetArrayLength());
    }

    [Fact]
    public async Task Backing_up_without_a_backup_folder_is_a_conflict()
    {
        using var client = await ClientAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

        var response = await client.PostAsync(Endpoint, content: null);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
    }

    [Theory]
    [InlineData("GET")]
    [InlineData("POST")]
    public async Task Inspector_is_forbidden(string method)
    {
        using var client = await ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword);

        var response = await client.SendAsync(new HttpRequestMessage(new HttpMethod(method), Endpoint));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Anonymous_is_unauthorized()
    {
        using var client = factory.CreateClient();

        var response = await client.PostAsync(Endpoint, content: null);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    private async Task<HttpClient> ClientAsync(string email, string password)
    {
        var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password });
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var token = body.GetProperty("accessToken").GetString();

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }
}
