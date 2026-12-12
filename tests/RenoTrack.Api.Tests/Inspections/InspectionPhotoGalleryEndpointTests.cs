using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Domain.Entities;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Api.Tests.Inspections;

/// <summary>
/// The gallery: <c>GET /api/v1/inspections/{id}/photos</c> and
/// <c>GET /api/v1/inspections/{id}/photos/{photoId}/file</c>. The office sees every visit's photos;
/// an Inspector only their own visits'.
/// </summary>
[Collection("Api")]
public sealed class InspectionPhotoGalleryEndpointTests(RenoTrackApiFactory factory)
{
    private const string PhotoContent = "gallery-image-bytes";

    [Fact]
    public async Task Admin_sees_the_photos_the_inspector_uploaded_and_can_open_each_one()
    {
        var inspectionId = await SeedInspectionAsync();
        using (var inspector = await ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword))
        {
            Assert.Equal(HttpStatusCode.Created, (await UploadAsync(inspector, inspectionId, "bad.jpg")).StatusCode);
            Assert.Equal(HttpStatusCode.Created, (await UploadAsync(inspector, inspectionId, "kueche.png")).StatusCode);
        }

        using var admin = await ClientAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);
        var list = await admin.GetAsync($"/api/v1/inspections/{inspectionId}/photos");

        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        var photos = (await list.Content.ReadFromJsonAsync<JsonElement>()).EnumerateArray().ToList();
        Assert.Equal(2, photos.Count);
        Assert.All(photos, p => Assert.False(p.TryGetProperty("fileUrl", out _)));

        var first = await admin.GetAsync($"/api/v1/inspections/{inspectionId}/photos/{photos[0].GetProperty("id").GetInt32()}/file");
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal("image/jpeg", first.Content.Headers.ContentType?.MediaType);
        Assert.Equal(PhotoContent, await first.Content.ReadAsStringAsync());

        var second = await admin.GetAsync($"/api/v1/inspections/{inspectionId}/photos/{photos[1].GetProperty("id").GetInt32()}/file");
        Assert.Equal("image/png", second.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Another_inspector_cannot_see_the_photos_of_a_visit_that_is_not_theirs()
    {
        var inspectionId = await SeedInspectionAsync();
        int photoId;
        using (var owner = await ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword))
        {
            var upload = await UploadAsync(owner, inspectionId, "privat.jpg");
            photoId = (await upload.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        }

        using var other = await ClientAsync(RenoTrackApiFactory.SecondInspectorEmail, RenoTrackApiFactory.SecondInspectorPassword);

        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/v1/inspections/{inspectionId}/photos")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/v1/inspections/{inspectionId}/photos/{photoId}/file")).StatusCode);
    }

    [Fact]
    public async Task A_photo_is_only_reachable_through_its_own_inspection()
    {
        var inspectionA = await SeedInspectionAsync();
        var inspectionB = await SeedInspectionAsync();
        int photoOfA;
        using (var inspector = await ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword))
        {
            var upload = await UploadAsync(inspector, inspectionA, "a.jpg");
            photoOfA = (await upload.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        }

        using var admin = await ClientAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/v1/inspections/{inspectionB}/photos/{photoOfA}/file")).StatusCode);
    }

    [Fact]
    public async Task A_visit_without_photos_has_an_empty_gallery()
    {
        var inspectionId = await SeedInspectionAsync();
        using var admin = await ClientAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

        var list = await admin.GetAsync($"/api/v1/inspections/{inspectionId}/photos");

        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        Assert.Equal(0, (await list.Content.ReadFromJsonAsync<JsonElement>()).GetArrayLength());
    }

    [Fact]
    public async Task Anonymous_cannot_open_a_photo()
    {
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/inspections/1/photos/1/file")).StatusCode);
    }

    private static async Task<HttpResponseMessage> UploadAsync(HttpClient client, int inspectionId, string fileName)
    {
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(PhotoContent));
        file.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        form.Add(file, "file", fileName);
        return await client.PostAsync($"/api/v1/inspections/{inspectionId}/photos", form);
    }

    private async Task<HttpClient> ClientAsync(string email, string password)
    {
        var client = factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password });
        var body = await login.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        return client;
    }

    private async Task<int> SeedInspectionAsync()
    {
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        var inspectorId = await factory.GetUserIdAsync(RenoTrackApiFactory.InspectorEmail);

        var lead = Lead.Create($"Gallery {Guid.NewGuid():N}", "+49 151 77777777", "gallery@example.de", Domain.Enums.LeadSource.Phone);
        dbContext.Leads.Add(lead);
        await dbContext.SaveChangesAsync();

        var inspection = Inspection.Schedule(lead.Id, new DateTime(2026, 9, 2, 9, 0, 0, DateTimeKind.Utc), inspectorId);
        dbContext.Inspections.Add(inspection);
        await dbContext.SaveChangesAsync();
        return inspection.Id;
    }
}
