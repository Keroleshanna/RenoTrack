using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using RenoTrack.Api.ErrorHandling;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Api.Tests.Leads;

/// <summary>
/// <c>POST /api/v1/leads/{id}/disqualify</c> (FR-2.6, BR-16, <b>D120</b>). The 409 assertions read the
/// whole body: an id could leak through <c>instance</c> as easily as through <c>detail</c>.
/// </summary>
[Collection("Api")]
public sealed class DisqualifyLeadEndpointTests(RenoTrackApiFactory factory)
{
    private const string RouteTemplate = "/api/v1/Leads/{id:int}/disqualify";

    [Theory]
    [InlineData(LeadStatus.New)]
    [InlineData(LeadStatus.InspectionScheduled)]
    [InlineData(LeadStatus.InspectionDone)]
    public async Task Admin_disqualifies_a_lead_that_has_no_angebot(LeadStatus from)
    {
        var (leadId, _) = await SeedAsync(from);
        using var admin = await AdminAsync();

        var response = await DisqualifyAsync(admin, leadId, "CustomerWithdrew", from.ToString());

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Disqualified", body.GetProperty("status").GetString());
        Assert.Equal("CustomerWithdrew", body.GetProperty("disqualificationReason").GetString());
        Assert.NotEqual(JsonValueKind.Null, body.GetProperty("disqualifiedAt").ValueKind);

        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        var entry = await context.AuditLogs.AsNoTracking().SingleAsync(
            a => a.EntityType == nameof(Lead) && a.EntityId == leadId && a.Action == AuditAction.LeadDisqualified);
        Assert.Equal($"From={from}; Reason=CustomerWithdrew", entry.Details);
        Assert.Equal(await factory.GetUserIdAsync(RenoTrackApiFactory.AdminEmail), entry.PerformedByUserId);
        Assert.False(await context.NotificationDeliveries.AnyAsync(d => d.EntityType == nameof(Lead) && d.EntityId == leadId));
    }

    // ---- The one generic 409 ------------------------------------------------------------------

    [Theory]
    [InlineData(LeadStatus.AngebotInProgress)]
    [InlineData(LeadStatus.AngebotSent)]
    [InlineData(LeadStatus.Won)]
    [InlineData(LeadStatus.Lost)]
    [InlineData(LeadStatus.Disqualified)]
    public async Task A_state_that_cannot_be_disqualified_is_the_generic_409(LeadStatus status)
    {
        var (leadId, _) = await SeedAsync(status);
        using var admin = await AdminAsync();

        // The expected status is correct, so it is the Domain's own guard that refuses.
        var response = await DisqualifyAsync(admin, leadId, "Duplicate", status.ToString());

        await AssertGenericConflictAsync(response);
        Assert.Equal(status, await StatusAsync(leadId));
    }

    [Fact]
    public async Task An_outdated_expected_status_is_the_generic_409_and_keeps_the_visit()
    {
        var (leadId, _) = await SeedAsync(LeadStatus.InspectionScheduled);
        using var admin = await AdminAsync();

        var response = await DisqualifyAsync(admin, leadId, "Duplicate", "New");

        await AssertGenericConflictAsync(response);
        Assert.Equal(LeadStatus.InspectionScheduled, await StatusAsync(leadId));
    }

    /// <summary>
    /// The real database refuses: another writer moves the row after every guard has passed and
    /// before the commit. Every transition the Lead can race with ends here.
    /// </summary>
    [Theory]
    [InlineData(LeadStatus.New, LeadStatus.InspectionScheduled)]
    [InlineData(LeadStatus.InspectionScheduled, LeadStatus.InspectionDone)]
    [InlineData(LeadStatus.InspectionDone, LeadStatus.AngebotInProgress)]
    [InlineData(LeadStatus.New, LeadStatus.Disqualified)]
    public async Task A_lost_race_is_the_generic_409(LeadStatus seen, LeadStatus movedTo)
    {
        var (leadId, _) = await SeedAsync(seen);
        using var isolated = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
        {
            services.RemoveAll<IUnitOfWork>();
            services.AddScoped<IUnitOfWork>(provider =>
                new OvertakenUnitOfWork(provider.GetRequiredService<RenoTrackDbContext>(), leadId, movedTo));
        }));
        using var admin = await ClientAsync(isolated, RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

        var response = await DisqualifyAsync(admin, leadId, "Duplicate", seen.ToString());

        await AssertGenericConflictAsync(response);
        Assert.Equal(movedTo, await StatusAsync(leadId));
    }

    /// <summary>
    /// The race the Lead's token also closes: two real requests, both past "no active Angebot yet"
    /// before either commits. Without the token both answer 201 and the Lead has two Angebote.
    /// </summary>
    [Fact]
    public async Task Two_simultaneous_angebot_requests_give_one_201_one_409_and_one_angebot()
    {
        for (var round = 0; round < 10; round++)
        {
            var (leadId, _) = await SeedAsync(LeadStatus.InspectionDone);
            var gate = new CommitGate();
            using var gated = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll<IUnitOfWork>();
                services.AddScoped<IUnitOfWork>(provider =>
                    new GatedUnitOfWork(provider.GetRequiredService<RenoTrackDbContext>(), gate));
            }));
            using var inspector = await ClientAsync(
                gated, RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword);

            var responses = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ =>
                inspector.PostAsJsonAsync($"/api/v1/leads/{leadId}/angebote", new { inspectionId = (int?)null })));

            using var scope = factory.Services.CreateScope();
            var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
            var angebote = await context.Angebote.CountAsync(a => a.LeadId == leadId);
            Assert.Equal(
                "201, 409; Angebote: 1; Lead: AngebotInProgress",
                $"{string.Join(", ", responses.Select(r => (int)r.StatusCode).Order())}; Angebote: {angebote}; Lead: {await StatusAsync(leadId)}");
        }
    }

    // ---- Who, and with what -------------------------------------------------------------------

    [Fact]
    public async Task An_inspector_is_forbidden_even_on_their_own_lead()
    {
        var (leadId, _) = await SeedAsync(LeadStatus.New);
        using var inspector = await InspectorAsync();

        Assert.Equal(HttpStatusCode.Forbidden, (await DisqualifyAsync(inspector, leadId, "Duplicate", "New")).StatusCode);
        Assert.Equal(LeadStatus.New, await StatusAsync(leadId));
    }

    [Fact]
    public async Task An_anonymous_caller_is_unauthorized()
    {
        using var anonymous = factory.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await DisqualifyAsync(anonymous, 1, "Duplicate", "New")).StatusCode);
    }

    [Fact]
    public async Task An_unknown_lead_is_404_without_the_id_anywhere()
    {
        using var admin = await AdminAsync();

        var response = await DisqualifyAsync(admin, 987654321, "Duplicate", "New");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var raw = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("987654321", raw);
        Assert.Equal(RouteTemplate, JsonDocument.Parse(raw).RootElement.GetProperty("instance").GetString());
    }

    /// <summary>A missing value must never silently become the enum's first member.</summary>
    [Theory]
    [InlineData("{}")]
    [InlineData("""{"reason":"Duplicate"}""")]
    [InlineData("""{"expectedStatus":"New"}""")]
    [InlineData("""{"reason":null,"expectedStatus":"New"}""")]
    [InlineData("""{"reason":"Other","expectedStatus":"New"}""")]
    [InlineData("""{"reason":99,"expectedStatus":"New"}""")]
    [InlineData("""{"reason":"Duplicate","expectedStatus":"Open"}""")]
    public async Task A_missing_or_unknown_value_is_400(string json)
    {
        var (leadId, _) = await SeedAsync(LeadStatus.New);
        using var admin = await AdminAsync();

        var response = await admin.PostAsync(
            $"/api/v1/leads/{leadId}/disqualify", new StringContent(json, Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(LeadStatus.New, await StatusAsync(leadId));
    }

    // ---- What it does to the rest -------------------------------------------------------------

    [Fact]
    public async Task The_default_list_leaves_it_out_and_the_status_filter_finds_it()
    {
        var (disqualifiedId, _) = await SeedAsync(LeadStatus.Disqualified);
        var (lostId, _) = await SeedAsync(LeadStatus.Lost);
        using var admin = await AdminAsync();

        var all = await LeadIdsAsync(admin, "");
        Assert.DoesNotContain(disqualifiedId, all);
        Assert.Contains(lostId, all);

        Assert.Contains(disqualifiedId, await LeadIdsAsync(admin, "status=Disqualified&"));
    }

    /// <summary>Every write is refused over real HTTP, and the photo's refusal leaves no file on disk.</summary>
    [Fact]
    public async Task Its_open_visit_can_no_longer_be_worked_on_but_stays_readable()
    {
        var (leadId, inspectionId) = await SeedAsync(LeadStatus.InspectionScheduled);
        using var admin = await AdminAsync();
        using var inspector = await InspectorAsync();
        Assert.Equal(HttpStatusCode.OK, (await DisqualifyAsync(admin, leadId, "Duplicate", "InspectionScheduled")).StatusCode);

        var visit = $"/api/v1/inspections/{inspectionId}";
        using var photo = new MultipartFormDataContent
        {
            { new ByteArrayContent(Inspections.TestPhotos.Jpeg) { Headers = { ContentType = new MediaTypeHeaderValue("image/jpeg") } }, "file", "late.jpg" },
        };
        var secondInspectorId = await factory.GetUserIdAsync(RenoTrackApiFactory.SecondInspectorEmail);

        Assert.Equal(HttpStatusCode.Conflict, (await inspector.PatchAsJsonAsync(visit, new { notes = "late" })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await inspector.PostAsync($"{visit}/photos", photo)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await inspector.PostAsync($"{visit}/complete", null)).StatusCode);
        Assert.Equal(
            HttpStatusCode.Conflict,
            (await admin.PutAsJsonAsync($"{visit}/inspector", new { inspectorId = secondInspectorId })).StatusCode);

        Assert.False(Directory.Exists(Path.Combine(factory.StorageRoot, "inspections", inspectionId.ToString())));

        var read = await inspector.GetAsync(visit);
        Assert.Equal(HttpStatusCode.OK, read.StatusCode);
        Assert.Equal("Disqualified", (await read.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("leadStatus").GetString());
    }

    /// <summary>
    /// The Lead is disqualified after the visit's own check has passed and before its commit. The
    /// refusal is the ordinary lost-race 409, and the photo's file is removed again.
    /// </summary>
    [Theory]
    [InlineData("notes")]
    [InlineData("photo")]
    [InlineData("reopen")]
    public async Task Work_on_its_visit_that_loses_the_race_is_409_and_leaves_nothing(string action)
    {
        var (leadId, inspectionId) = await SeedAsync(action == "reopen" ? LeadStatus.InspectionDone : LeadStatus.InspectionScheduled);
        using var isolated = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
        {
            services.RemoveAll<IUnitOfWork>();
            services.AddScoped<IUnitOfWork>(provider =>
                new OvertakenUnitOfWork(provider.GetRequiredService<RenoTrackDbContext>(), leadId, LeadStatus.Disqualified));
        }));
        using var inspector = await ClientAsync(
            isolated, RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword);
        var visit = $"/api/v1/inspections/{inspectionId}";
        using var photo = new MultipartFormDataContent
        {
            { new ByteArrayContent(Inspections.TestPhotos.Jpeg) { Headers = { ContentType = new MediaTypeHeaderValue("image/jpeg") } }, "file", "late.jpg" },
        };

        var response = action switch
        {
            "notes" => await inspector.PatchAsJsonAsync(visit, new { notes = "late" }),
            "photo" => await inspector.PostAsync($"{visit}/photos", photo),
            _ => await inspector.PostAsync($"{visit}/reopen", null),
        };

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(
            ConflictException.ConcurrentChangeMessage,
            (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
        Assert.Equal(LeadStatus.Disqualified, await StatusAsync(leadId));

        using var scope = factory.Services.CreateScope();
        var stored = await scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>()
            .Inspections.Include(i => i.Photos).SingleAsync(i => i.Id == inspectionId);
        Assert.Null(stored.Notes);
        Assert.Empty(stored.Photos);
        Assert.Equal(action == "reopen", stored.CompletedAt is not null);

        var folder = Path.Combine(factory.StorageRoot, "inspections", inspectionId.ToString());
        Assert.True(!Directory.Exists(folder) || Directory.GetFiles(folder).Length == 0);
    }

    [Fact]
    public async Task Its_completed_visit_cannot_be_reopened()
    {
        var (leadId, inspectionId) = await SeedAsync(LeadStatus.InspectionDone);
        using var admin = await AdminAsync();
        using var inspector = await InspectorAsync();
        Assert.Equal(HttpStatusCode.OK, (await DisqualifyAsync(admin, leadId, "Duplicate", "InspectionDone")).StatusCode);

        Assert.Equal(
            HttpStatusCode.Conflict,
            (await inspector.PostAsync($"/api/v1/inspections/{inspectionId}/reopen", null)).StatusCode);
    }

    // ---- Helpers ------------------------------------------------------------------------------

    /// <summary>
    /// Exactly the six members of a sanitised ProblemDetails, the fixed detail, the route template,
    /// and no id, status, reason or database wording anywhere in the body.
    /// </summary>
    private static async Task AssertGenericConflictAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        var raw = await response.Content.ReadAsStringAsync();
        var problem = JsonDocument.Parse(raw).RootElement;

        Assert.Equal(
            ["detail", "instance", "status", "title", "traceId", "type"],
            problem.EnumerateObject().Select(member => member.Name).Order().ToArray());
        Assert.Equal(GenericConflictResponseAttribute.Detail, problem.GetProperty("detail").GetString());
        Assert.Equal(RouteTemplate, problem.GetProperty("instance").GetString());
        Assert.Equal("Conflict", problem.GetProperty("title").GetString());
        Assert.DoesNotContain(problem.GetProperty("detail").GetString()!, char.IsDigit);

        string[] forbidden =
        [
            .. Enum.GetNames<LeadStatus>(), .. Enum.GetNames<LeadDisqualificationReason>(),
            "Angebot", "EntityFramework", "DbUpdate", "Leads SET",
        ];
        Assert.All(forbidden, word => Assert.DoesNotContain(word, raw, StringComparison.Ordinal));
    }

    private static Task<HttpResponseMessage> DisqualifyAsync(HttpClient client, int leadId, string reason, string expectedStatus) =>
        client.PostAsJsonAsync($"/api/v1/leads/{leadId}/disqualify", new { reason, expectedStatus });

    private static async Task<List<int>> LeadIdsAsync(HttpClient client, string filter)
    {
        // Newest first, and both Leads were just created, so the first page holds them.
        var page = await client.GetFromJsonAsync<JsonElement>($"/api/v1/leads?{filter}page=1&pageSize=20");
        return [.. page.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("id").GetInt32())];
    }

    private async Task<LeadStatus> StatusAsync(int leadId)
    {
        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        return (await context.Leads.AsNoTracking().SingleAsync(l => l.Id == leadId)).Status;
    }

    /// <summary>Drives the Lead there through its own transitions, with a visit from the moment one exists.</summary>
    private async Task<(int LeadId, int InspectionId)> SeedAsync(LeadStatus status)
    {
        var inspectorId = await factory.GetUserIdAsync(RenoTrackApiFactory.InspectorEmail);
        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();

        var lead = Lead.Create("Disqualify Lead", "0176 5550120", "disqualify@example.com", LeadSource.Phone);
        lead.AssignInspector(inspectorId);
        context.Leads.Add(lead);
        await context.SaveChangesAsync();

        if (status == LeadStatus.Disqualified)
        {
            lead.Disqualify(LeadDisqualificationReason.SpamOrInvalid, DateTime.UtcNow);
        }

        if (status is LeadStatus.New or LeadStatus.Disqualified)
        {
            await context.SaveChangesAsync();
            return (lead.Id, 0);
        }

        var inspection = Inspection.Schedule(lead.Id, DateTime.UtcNow.AddDays(1), inspectorId);
        context.Inspections.Add(inspection);
        Action[] path = [lead.MarkInspectionScheduled, lead.MarkInspectionDone, lead.MarkAngebotInProgress, lead.MarkAngebotSent];
        foreach (var step in path)
        {
            if (lead.Status != status)
            {
                step();
            }
        }

        if (status == LeadStatus.Won)
        {
            lead.MarkWon();
        }
        else if (status == LeadStatus.Lost)
        {
            lead.MarkLost();
        }

        if (status != LeadStatus.InspectionScheduled)
        {
            inspection.Complete();
        }

        await context.SaveChangesAsync();
        Assert.Equal(status, lead.Status);
        return (lead.Id, inspection.Id);
    }

    private Task<HttpClient> AdminAsync() =>
        ClientAsync(factory, RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

    private Task<HttpClient> InspectorAsync() =>
        ClientAsync(factory, RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword);

    private static async Task<HttpClient> ClientAsync(WebApplicationFactory<Program> host, string email, string password)
    {
        var client = host.CreateClient();
        var login = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password });
        var body = await login.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        return client;
    }

    /// <summary>Opens once two writers have arrived.</summary>
    private sealed class CommitGate
    {
        private readonly TaskCompletionSource _bothArrived = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private int _remaining = 2;

        public Task ArriveAndWaitAsync()
        {
            if (Interlocked.Decrement(ref _remaining) == 0)
            {
                _bothArrived.SetResult();
            }

            return _bothArrived.Task.WaitAsync(TimeSpan.FromSeconds(30));
        }
    }

    /// <summary>The real <see cref="UnitOfWork"/>, held at its commit until the other request is there too.</summary>
    private sealed class GatedUnitOfWork(RenoTrackDbContext context, CommitGate gate) : IUnitOfWork
    {
        private readonly UnitOfWork _inner = new(context);

        public async Task SaveChangesAsync(CancellationToken cancellationToken)
        {
            await gate.ArriveAndWaitAsync();
            await _inner.SaveChangesAsync(cancellationToken);
        }

        public Task<IUnitOfWorkTransaction> BeginTransactionAsync(CancellationToken cancellationToken) =>
            _inner.BeginTransactionAsync(cancellationToken);
    }

    /// <summary>The real <see cref="UnitOfWork"/>, overtaken by another writer just before it commits.</summary>
    private sealed class OvertakenUnitOfWork(RenoTrackDbContext context, int leadId, LeadStatus movedTo) : IUnitOfWork
    {
        private readonly UnitOfWork _inner = new(context);

        public async Task SaveChangesAsync(CancellationToken cancellationToken)
        {
            var status = movedTo.ToString();
            await context.Database.ExecuteSqlAsync($"UPDATE Leads SET Status = {status} WHERE Id = {leadId}", cancellationToken);
            await _inner.SaveChangesAsync(cancellationToken);
        }

        public Task<IUnitOfWorkTransaction> BeginTransactionAsync(CancellationToken cancellationToken) =>
            _inner.BeginTransactionAsync(cancellationToken);
    }
}
