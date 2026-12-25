using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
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
    [Fact]
    public async Task Admin_sees_the_photos_the_inspector_uploaded_and_can_open_each_one()
    {
        var inspectionId = await SeedInspectionAsync();
        using (var inspector = await ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword))
        {
            Assert.Equal(HttpStatusCode.Created, (await TestPhotos.UploadAsync(inspector, inspectionId, TestPhotos.Jpeg, "bad.jpg")).StatusCode);
            Assert.Equal(HttpStatusCode.Created, (await TestPhotos.UploadAsync(inspector, inspectionId, TestPhotos.Png, "kueche.jpg")).StatusCode);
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
        Assert.Equal(TestPhotos.Jpeg, await first.Content.ReadAsByteArrayAsync());

        // Pictures of a customer's home must not stay in the cache of a shared office PC (D123).
        Assert.True(first.Headers.CacheControl?.NoStore);
        Assert.Equal("nosniff", Assert.Single(first.Headers.GetValues("X-Content-Type-Options")));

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
            var upload = await TestPhotos.UploadAsync(owner, inspectionId, TestPhotos.Jpeg, "privat.jpg");
            photoId = (await upload.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        }

        using var other = await ClientAsync(RenoTrackApiFactory.SecondInspectorEmail, RenoTrackApiFactory.SecondInspectorPassword);

        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/v1/inspections/{inspectionId}/photos")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/v1/inspections/{inspectionId}/photos/{photoId}/file")).StatusCode);
    }

    /// <summary>
    /// The gallery's small pictures (D144). The upload is a real 1600 x 1200 JPEG, and the second read must
    /// come from what the first one stored.
    /// </summary>
    [Fact]
    public async Task The_thumbnail_is_small_private_and_leaves_the_original_alone()
    {
        var inspectionId = await SeedInspectionAsync();
        var original = TestPhotos.RealJpeg(1600, 1200);
        int photoId;
        using (var owner = await ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword))
        {
            var upload = await TestPhotos.UploadAsync(owner, inspectionId, original);
            photoId = (await upload.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        }

        using var admin = await ClientAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);
        var path = $"/api/v1/inspections/{inspectionId}/photos/{photoId}";

        var first = await admin.GetAsync($"{path}/thumbnail");
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal("image/jpeg", first.Content.Headers.ContentType?.MediaType);
        Assert.True(first.Headers.CacheControl?.NoStore);
        Assert.Equal("nosniff", Assert.Single(first.Headers.GetValues("X-Content-Type-Options")));
        var thumbnail = await first.Content.ReadAsByteArrayAsync();
        Assert.True(thumbnail.Length < original.Length / 3, $"{thumbnail.Length} of {original.Length} bytes");

        Assert.Equal(thumbnail, await admin.GetByteArrayAsync($"{path}/thumbnail"));
        Assert.Equal(original, await admin.GetByteArrayAsync($"{path}/file"));

        using var other = await ClientAsync(RenoTrackApiFactory.SecondInspectorEmail, RenoTrackApiFactory.SecondInspectorPassword);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"{path}/thumbnail")).StatusCode);
        using var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync($"{path}/thumbnail")).StatusCode);
    }

    /// <summary>A file that says it is a JPEG and is not one: the gallery gets it as it was stored.</summary>
    [Fact]
    public async Task A_picture_that_cannot_be_scaled_is_served_as_it_is()
    {
        var inspectionId = await SeedInspectionAsync();
        using var owner = await ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword);
        var upload = await TestPhotos.UploadAsync(owner, inspectionId, TestPhotos.Png, "x.png");
        var photoId = (await upload.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();

        var response = await owner.GetAsync($"/api/v1/inspections/{inspectionId}/photos/{photoId}/thumbnail");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("image/png", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal(TestPhotos.Png, await response.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task A_photo_is_only_reachable_through_its_own_inspection()
    {
        var inspectionA = await SeedInspectionAsync();
        var inspectionB = await SeedInspectionAsync();
        int photoOfA;
        using (var inspector = await ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword))
        {
            var upload = await TestPhotos.UploadAsync(inspector, inspectionA, TestPhotos.Jpeg, "a.jpg");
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
