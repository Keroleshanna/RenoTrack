using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Api.Tests.Inspections;
using RenoTrack.Domain.Entities;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Api.Tests.Notebooks;

/// <summary>The notebook of one Lead, <c>/api/v1/leads/{id}/notebook</c> (<b>D157</b>).</summary>
[Collection("Api")]
public sealed class LeadNotebookEndpointTests(RenoTrackApiFactory factory)
{
    [Fact]
    public async Task Notes_and_photos_taken_on_site_end_up_in_the_visit()
    {
        var (leadId, inspectionId) = await SeedAsync();
        using var inspector = await InspectorAsync();
        var notebook = $"/api/v1/leads/{leadId}/notebook";

        var empty = await inspector.GetFromJsonAsync<JsonElement>(notebook);
        Assert.Equal(0, empty.GetProperty("version").GetInt32());

        var saved = await inspector.PutAsJsonAsync(notebook, new { text = "Bad 2,40 x 1,80", expectedVersion = 0 });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        var stale = await inspector.PutAsJsonAsync(notebook, new { text = "alt", expectedVersion = 0 });
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);

        var uploaded = await UploadAsync(inspector, leadId, TestPhotos.RealJpeg(1600, 1200), "Bad");
        Assert.Equal(HttpStatusCode.Created, uploaded.StatusCode);
        var photoId = (await uploaded.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();

        var thumbnail = await inspector.GetAsync($"{notebook}/photos/{photoId}/thumbnail");
        Assert.Equal(HttpStatusCode.OK, thumbnail.StatusCode);
        Assert.True(thumbnail.Headers.CacheControl?.NoStore);

        var copied = await inspector.PostAsJsonAsync(
            $"/api/v1/inspections/{inspectionId}/photos/from-notebook", new { photoIds = new[] { photoId } });
        Assert.Equal(HttpStatusCode.Created, copied.StatusCode);
        var copyId = (await copied.Content.ReadFromJsonAsync<JsonElement>())[0].GetProperty("id").GetInt32();

        // The office tidies up the notebook; the visit keeps its picture.
        using var admin = await ClientAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);
        var removed = await admin.DeleteAsync($"{notebook}/photos/{photoId}");
        Assert.Equal(HttpStatusCode.OK, removed.StatusCode);
        var left = await removed.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0, left.GetProperty("photos").GetArrayLength());
        Assert.Equal("Bad 2,40 x 1,80", left.GetProperty("text").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"{notebook}/photos/{photoId}/file")).StatusCode);
        Assert.Equal(
            HttpStatusCode.OK,
            (await admin.GetAsync($"/api/v1/inspections/{inspectionId}/photos/{copyId}/file")).StatusCode);
    }

    [Fact]
    public async Task Nobody_else_reads_or_writes_it()
    {
        var (leadId, _) = await SeedAsync();
        var notebook = $"/api/v1/leads/{leadId}/notebook";
        using var other = await ClientAsync(
            RenoTrackApiFactory.SecondInspectorEmail, RenoTrackApiFactory.SecondInspectorPassword);

        Assert.Equal(HttpStatusCode.Forbidden, (await other.GetAsync(notebook)).StatusCode);
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await other.PutAsJsonAsync(notebook, new { text = "x", expectedVersion = 0 })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await UploadAsync(other, leadId, TestPhotos.Jpeg)).StatusCode);

        using var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(notebook)).StatusCode);
    }

    [Fact]
    public async Task A_text_that_is_too_long_is_a_bad_request()
    {
        var (leadId, _) = await SeedAsync();
        using var inspector = await InspectorAsync();

        var response = await inspector.PutAsJsonAsync(
            $"/api/v1/leads/{leadId}/notebook",
            new { text = new string('x', LeadNotebook.MaxTextLength + 1), expectedVersion = 0 });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    private static async Task<HttpResponseMessage> UploadAsync(
        HttpClient client, int leadId, byte[] content, string? caption = null)
    {
        using var form = new MultipartFormDataContent { { new ByteArrayContent(content), "file", "photo.jpg" } };
        if (caption is not null)
        {
            form.Add(new StringContent(caption), "caption");
        }

        return await client.PostAsync($"/api/v1/leads/{leadId}/notebook/photos", form);
    }

    private Task<HttpClient> InspectorAsync() =>
        ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword);

    private async Task<HttpClient> ClientAsync(string email, string password)
    {
        var client = factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password });
        var body = await login.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        return client;
    }

    private async Task<(int LeadId, int InspectionId)> SeedAsync()
    {
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        var inspectorId = await factory.GetUserIdAsync(RenoTrackApiFactory.InspectorEmail);

        var lead = Lead.Create($"Notebook {Guid.NewGuid():N}", "+49 151 77777777", "n@example.de", Domain.Enums.LeadSource.Phone);
        lead.AssignInspector(inspectorId);
        dbContext.Leads.Add(lead);
        await dbContext.SaveChangesAsync();

        var inspection = Inspection.Schedule(lead.Id, new DateTime(2026, 9, 2, 9, 0, 0), inspectorId);
        dbContext.Inspections.Add(inspection);
        await dbContext.SaveChangesAsync();
        return (lead.Id, inspection.Id);
    }
}
