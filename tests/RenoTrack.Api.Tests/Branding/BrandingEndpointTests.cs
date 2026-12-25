using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;

namespace RenoTrack.Api.Tests.Branding;

/// <summary>What the sign-in page learns before anybody has signed in (D145).</summary>
[Collection("Api")]
public sealed class BrandingEndpointTests(RenoTrackApiFactory factory)
{
    private const string Endpoint = "/api/v1/branding";

    [Fact]
    public async Task Without_configuration_the_product_name_is_left_to_the_dashboard()
    {
        using var client = factory.CreateClient();

        var body = await client.GetFromJsonAsync<JsonElement>(Endpoint);

        Assert.Equal(JsonValueKind.Null, body.GetProperty("companyName").ValueKind);
        Assert.False(body.GetProperty("hasLogo").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"{Endpoint}/logo")).StatusCode);
    }

    [Fact]
    public async Task The_configured_name_and_logo_are_served_without_signing_in()
    {
        var path = Path.GetTempFileName();
        try
        {
            byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4, 5];
            await File.WriteAllBytesAsync(path, png);
            await using var branded = factory.WithWebHostBuilder(builder => builder
                .UseSetting("Branding:CompanyName", "Alpha Bau GmbH")
                .UseSetting("Branding:LogoPath", path));
            using var client = branded.CreateClient();

            var body = await client.GetFromJsonAsync<JsonElement>(Endpoint);
            var logo = await client.GetAsync($"{Endpoint}/logo");

            Assert.Equal("Alpha Bau GmbH", body.GetProperty("companyName").GetString());
            Assert.True(body.GetProperty("hasLogo").GetBoolean());
            Assert.Equal("image/png", logo.Content.Headers.ContentType?.MediaType);
            Assert.Equal(["nosniff"], logo.Headers.GetValues("X-Content-Type-Options"));
            Assert.Equal(png, await logo.Content.ReadAsByteArrayAsync());
        }
        finally
        {
            File.Delete(path);
        }
    }
}
