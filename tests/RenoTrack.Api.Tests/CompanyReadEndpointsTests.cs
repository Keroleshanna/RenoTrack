using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Api.Tests.Angebote;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Api.Tests;

/// <summary>
/// The company-wide reads (Cockpit summary, search, timeline, export) and the conflict codes over real
/// HTTP: who may ask, and what an Inspector's answer leaves out (PermissionMatrix.md §1 and §5).
/// </summary>
[Collection("Api")]
public sealed class CompanyReadEndpointsTests(RenoTrackApiFactory factory)
{
    private Task<HttpClient> AdminAsync() => ClientAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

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

    private async Task<int> LeadAsync(string assignedTo, string name = "Company read lead")
    {
        var inspectorId = await factory.GetUserIdAsync(assignedTo);
        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        var lead = Lead.Create(name, "0221 5550001", "company-read@example.com", LeadSource.Phone);
        lead.AssignInspector(inspectorId);
        lead.MarkInspectionScheduled();
        lead.MarkInspectionDone();
        context.Leads.Add(lead);
        await context.SaveChangesAsync();
        return lead.Id;
    }

    private static async Task<JsonElement> ReadAsync(HttpClient client, string path)
    {
        var response = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    [Theory]
    [InlineData("/api/v1/dashboard/summary")]
    [InlineData("/api/v1/dashboard/board")]
    [InlineData("/api/v1/dashboard/board/Quote")]
    [InlineData("/api/v1/search?searchTerm=ab")]
    [InlineData("/api/v1/leads/1/timeline")]
    [InlineData("/api/v1/inspections/overdue")]
    [InlineData("/api/v1/invoices/export?from=2026-01-01&to=2026-01-31")]
    public async Task Without_a_login_nothing_is_answered(string path)
    {
        using var client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(path)).StatusCode);
    }

    /// <summary>A signed-in account without a role must land on a refusal, never on the unrestricted scope.</summary>
    [Theory]
    [InlineData("/api/v1/dashboard/summary")]
    [InlineData("/api/v1/dashboard/board")]
    [InlineData("/api/v1/dashboard/board/Quote")]
    [InlineData("/api/v1/search?searchTerm=ab")]
    [InlineData("/api/v1/leads/1/timeline")]
    [InlineData("/api/v1/inspections/overdue")]
    public async Task An_account_without_a_role_is_refused(string path)
    {
        using var client = await ClientAsync(RenoTrackApiFactory.NoRoleEmail, RenoTrackApiFactory.NoRolePassword);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(path)).StatusCode);
    }

    [Fact]
    public async Task The_summary_carries_the_money_for_an_admin_only()
    {
        using var admin = await AdminAsync();
        using var inspector = await InspectorAsync();

        var full = await ReadAsync(admin, "/api/v1/dashboard/summary");
        var scoped = await ReadAsync(inspector, "/api/v1/dashboard/summary");

        Assert.Equal(JsonValueKind.Object, full.GetProperty("receivables").ValueKind);
        Assert.Equal(JsonValueKind.Object, full.GetProperty("awaitingProject").ValueKind);
        Assert.Equal(JsonValueKind.Null, scoped.GetProperty("receivables").ValueKind);
        Assert.Equal(JsonValueKind.Null, scoped.GetProperty("awaitingProject").ValueKind);
        Assert.True(full.GetProperty("leads").TryGetProperty("InspectionDone", out _));
    }

    /// <summary>PermissionMatrix.md §5: neither the invoices nor another Inspector's Leads.</summary>
    [Fact]
    public async Task The_board_gives_an_inspector_their_own_stations_and_leads()
    {
        var mine = await LeadAsync(RenoTrackApiFactory.InspectorEmail);
        var theirs = await LeadAsync(RenoTrackApiFactory.SecondInspectorEmail);
        using var admin = await AdminAsync();
        using var inspector = await InspectorAsync();

        static string[] Stations(JsonElement board) =>
            [.. board.GetProperty("stations").EnumerateArray().Select(s => s.GetProperty("station").GetString()!)];
        static int[] Leads(JsonElement page) =>
            [.. page.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("leadId").GetInt32())];

        Assert.Equal(
            ["New", "Visit", "Quote", "Deciding", "Site", "Invoice"],
            Stations(await ReadAsync(admin, "/api/v1/dashboard/board")));
        Assert.Equal(
            ["Visit", "Quote", "Deciding", "Site"],
            Stations(await ReadAsync(inspector, "/api/v1/dashboard/board")));

        var own = Leads(await ReadAsync(inspector, "/api/v1/dashboard/board/Quote?pageSize=100"));
        Assert.Contains(mine, own);
        Assert.DoesNotContain(theirs, own);

        Assert.Empty(Leads(await ReadAsync(inspector, "/api/v1/dashboard/board/Invoice")));
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync("/api/v1/dashboard/board/Nowhere")).StatusCode);
    }

    [Fact]
    public async Task The_search_finds_an_inspector_only_their_own_leads_and_no_invoices()
    {
        var name = $"Suchkunde {Guid.NewGuid():N}";
        var mine = await LeadAsync(RenoTrackApiFactory.InspectorEmail, name);
        var theirs = await LeadAsync(RenoTrackApiFactory.SecondInspectorEmail, name);
        using var admin = await AdminAsync();
        using var inspector = await InspectorAsync();

        static int[] Leads(JsonElement body) =>
            [.. body.GetProperty("leads").GetProperty("items").EnumerateArray().Select(l => l.GetProperty("id").GetInt32()).Order()];

        var all = await ReadAsync(admin, $"/api/v1/search?searchTerm={Uri.EscapeDataString(name)}");
        var scoped = await ReadAsync(inspector, $"/api/v1/search?searchTerm={Uri.EscapeDataString(name)}");

        Assert.Equal([mine, theirs], Leads(all));
        Assert.Equal([mine], Leads(scoped));
        Assert.Equal(JsonValueKind.Object, all.GetProperty("invoices").ValueKind);
        Assert.Equal(JsonValueKind.Null, scoped.GetProperty("invoices").ValueKind);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync("/api/v1/search?searchTerm=a")).StatusCode);
    }

    [Fact]
    public async Task A_colleagues_lead_has_no_timeline_for_an_inspector()
    {
        var leadId = await LeadAsync(RenoTrackApiFactory.SecondInspectorEmail);
        using var admin = await AdminAsync();
        using var inspector = await InspectorAsync();

        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/api/v1/leads/{leadId}/timeline")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await inspector.GetAsync($"/api/v1/leads/{leadId}/timeline")).StatusCode);
        Assert.Empty((await ReadAsync(inspector, $"/api/v1/leads/{leadId}/inspections")).EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/api/v1/leads/999999/timeline")).StatusCode);
    }

    [Fact]
    public async Task The_invoice_export_is_a_csv_download_for_an_admin_only()
    {
        const string path = "/api/v1/invoices/export?from=2026-01-01&to=2026-12-31";
        using var admin = await AdminAsync();
        using var inspector = await InspectorAsync();

        var response = await admin.GetAsync(path);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/csv", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal("attachment", response.Content.Headers.ContentDisposition!.DispositionType);
        Assert.Equal(HttpStatusCode.Forbidden, (await inspector.GetAsync(path)).StatusCode);
        Assert.Equal(
            HttpStatusCode.BadRequest,
            (await admin.GetAsync("/api/v1/invoices/export?from=2026-12-31&to=2026-01-01")).StatusCode);
    }

    /// <summary>D132: the Dashboard explains this refusal in German, so it needs to know which one it is.</summary>
    [Fact]
    public async Task A_conflict_with_a_known_cause_carries_its_code()
    {
        var leadId = await LeadAsync(RenoTrackApiFactory.InspectorEmail);
        using var inspector = await InspectorAsync();
        var body = new { inspectionId = (int?)null };
        Assert.Equal(HttpStatusCode.Created, (await inspector.PostAsJsonAsync($"/api/v1/leads/{leadId}/angebote", body)).StatusCode);

        var second = await inspector.PostAsJsonAsync($"/api/v1/leads/{leadId}/angebote", body);

        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        var problem = await second.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("LeadHasActiveAngebot", problem.GetProperty("code").GetString());
    }

    [Fact]
    public async Task A_section_is_renamed_and_a_stale_or_overlong_one_is_refused_without_a_code()
    {
        var leadId = await LeadAsync(RenoTrackApiFactory.InspectorEmail);
        using var inspector = await InspectorAsync();
        var created = await inspector.PostAsJsonAsync($"/api/v1/leads/{leadId}/angebote", new { inspectionId = (int?)null });
        var angebotId = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var section = await inspector.PostVersionedAsync(angebotId, "sections", new { title = "Bda", sortOrder = 1 });
        var path = $"sections/{(await section.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32()}";
        var version = await inspector.CurrentVersionAsync(angebotId);

        var renamed = await inspector.PutVersionedAsync(angebotId, path, version, new { title = "Bad", position = 1 });
        var stale = await inspector.PutVersionedAsync(angebotId, path, version, new { title = "Küche", position = 1 });
        var tooLong = await inspector.PutVersionedAsync(angebotId, path, new { title = new string('x', 201), position = 1 });

        Assert.Equal(HttpStatusCode.OK, renamed.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        Assert.False((await stale.Content.ReadFromJsonAsync<JsonElement>()).TryGetProperty("code", out _));
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
        var read = await ReadAsync(inspector, $"/api/v1/angebote/{angebotId}");
        Assert.Equal("Bad", read.GetProperty("sections")[0].GetProperty("title").GetString());
    }

    /// <summary>H1 over the wire: an instant ends in "Z", so the browser converts it to local time.</summary>
    [Fact]
    public async Task A_creation_time_says_that_it_is_utc()
    {
        var leadId = await LeadAsync(RenoTrackApiFactory.InspectorEmail);
        using var admin = await AdminAsync();

        var lead = await ReadAsync(admin, $"/api/v1/leads/{leadId}");

        Assert.EndsWith("Z", lead.GetProperty("createdAt").GetString(), StringComparison.Ordinal);
    }
}
