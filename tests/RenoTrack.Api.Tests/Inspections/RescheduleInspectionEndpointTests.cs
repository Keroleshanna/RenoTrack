using System.Globalization;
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
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Api.Tests.Inspections;

/// <summary>
/// <c>PUT /api/v1/inspections/{id}/appointment</c> (FR-2.3, <b>D121</b>). The error assertions read the
/// whole body: an id could leak through <c>instance</c> as easily as through <c>detail</c>.
/// </summary>
[Collection("Api")]
public sealed class RescheduleInspectionEndpointTests(RenoTrackApiFactory factory)
{
    private const string RouteTemplate = "/api/v1/Inspections/{id:int}/appointment";
    private const string Old = "2027-03-26T09:00:00";
    private const string New = "2027-03-29T09:00:00";

    /// <summary>Across the clock change of 28 March 2027: nine o'clock stays nine o'clock, without a zone.</summary>
    [Fact]
    public async Task Admin_moves_a_visit_and_everything_else_stays()
    {
        var (inspectionId, leadId) = await SeedAsync();
        using var admin = await AdminAsync();

        var response = await MoveAsync(admin, inspectionId, New, Old);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(
            ["completedAt", "id", "inspectorId", "leadId", "notes", "scheduledAt"],
            body.EnumerateObject().Select(member => member.Name).Order().ToArray());
        Assert.Equal(New, body.GetProperty("scheduledAt").GetString());

        var read = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/inspections/{inspectionId}");
        Assert.Equal(New, read.GetProperty("scheduledAt").GetString());
        Assert.Equal("Notiz", read.GetProperty("notes").GetString());
        Assert.Equal(1, read.GetProperty("photoCount").GetInt32());
        Assert.Equal(
            await factory.GetUserIdAsync(RenoTrackApiFactory.InspectorEmail), read.GetProperty("inspectorId").GetInt32());
        Assert.Equal("InspectionScheduled", read.GetProperty("leadStatus").GetString());

        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        Assert.Equal(1, await context.Inspections.CountAsync(i => i.LeadId == leadId));
        var entry = await context.AuditLogs.SingleAsync(a => a.EntityType == nameof(Lead) && a.EntityId == leadId);
        Assert.Equal((AuditAction.InspectionRescheduled, $"From={Old}; To={New}"), (entry.Action, entry.Details));
        Assert.Equal(await factory.GetUserIdAsync(RenoTrackApiFactory.AdminEmail), entry.PerformedByUserId);
        Assert.False(await context.NotificationDeliveries.AnyAsync(d => d.EntityType == nameof(Lead) && d.EntityId == leadId));
    }

    // ---- The one generic 409 ------------------------------------------------------------------

    [Theory]
    [InlineData("completed")]
    [InlineData("reopened")]
    [InlineData("disqualified")]
    public async Task A_visit_that_can_no_longer_be_moved_is_the_generic_409(string state)
    {
        var (inspectionId, leadId) = await SeedAsync(state);
        using var admin = await AdminAsync();

        await AssertRefusedAsync(await MoveAsync(admin, inspectionId, New, Old), inspectionId, leadId);
    }

    [Fact]
    public async Task An_outdated_expected_appointment_is_the_generic_409()
    {
        var (inspectionId, leadId) = await SeedAsync();
        using var admin = await AdminAsync();

        await AssertRefusedAsync(await MoveAsync(admin, inspectionId, New, "2027-03-25T09:00:00"), inspectionId, leadId);
    }

    /// <summary>Another writer changes the Lead or the appointment after every guard has passed.</summary>
    [Theory]
    [InlineData("UPDATE Leads SET Status = 'Disqualified' WHERE Id = {0}", Old)]
    [InlineData("UPDATE Leads SET Status = 'InspectionDone' WHERE Id = {0}", Old)]
    [InlineData("UPDATE Inspections SET ScheduledAt = '2027-04-01T09:00:00' WHERE LeadId = {0}", "2027-04-01T09:00:00")]
    public async Task A_lost_race_is_the_generic_409(string sql, string remaining)
    {
        var (inspectionId, leadId) = await SeedAsync();
        using var isolated = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
        {
            services.RemoveAll<IUnitOfWork>();
            services.AddScoped<IUnitOfWork>(provider =>
                new OvertakenUnitOfWork(provider.GetRequiredService<RenoTrackDbContext>(), sql, leadId));
        }));
        using var admin = await ClientAsync(isolated, RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

        await AssertRefusedAsync(await MoveAsync(admin, inspectionId, New, Old), inspectionId, leadId, remaining);
    }

    // ---- Who, and with what -------------------------------------------------------------------

    [Fact]
    public async Task An_inspector_is_forbidden_even_on_their_own_visit()
    {
        var (inspectionId, _) = await SeedAsync();
        using var inspector = await ClientAsync(
            factory, RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword);

        Assert.Equal(HttpStatusCode.Forbidden, (await MoveAsync(inspector, inspectionId, New, Old)).StatusCode);
        Assert.Equal(Old, await StoredAsync(inspectionId));
    }

    [Fact]
    public async Task An_anonymous_caller_is_unauthorized()
    {
        using var anonymous = factory.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await MoveAsync(anonymous, 1, New, Old)).StatusCode);
    }

    [Fact]
    public async Task An_unknown_visit_is_404_without_the_id_anywhere()
    {
        using var admin = await AdminAsync();

        var response = await MoveAsync(admin, 987654321, New, Old);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var raw = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("987654321", raw);
        Assert.Equal(RouteTemplate, JsonDocument.Parse(raw).RootElement.GetProperty("instance").GetString());
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"scheduledAt":"2027-03-29T09:00:00"}""")]
    [InlineData("""{"expectedScheduledAt":"2027-03-26T09:00:00"}""")]
    [InlineData("""{"scheduledAt":null,"expectedScheduledAt":"2027-03-26T09:00:00"}""")]
    [InlineData("""{"scheduledAt":"soon","expectedScheduledAt":"2027-03-26T09:00:00"}""")]
    [InlineData("""{"scheduledAt":"2027-03-26T09:00:00","expectedScheduledAt":"2027-03-26T09:00:00"}""")]
    public async Task A_missing_invalid_or_unchanged_time_is_400(string json)
    {
        var (inspectionId, _) = await SeedAsync();
        using var admin = await AdminAsync();

        var response = await admin.PutAsync(
            $"/api/v1/inspections/{inspectionId}/appointment", new StringContent(json, Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(Old, await StoredAsync(inspectionId));
    }

    // ---- Helpers ------------------------------------------------------------------------------

    /// <summary>The sanitised ProblemDetails and nothing else, the appointment untouched, and no audit entry.</summary>
    private async Task AssertRefusedAsync(
        HttpResponseMessage response, int inspectionId, int leadId, string remaining = Old)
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

        string[] forbidden = [.. Enum.GetNames<LeadStatus>(), "2027-", "BR-1", "EntityFramework", "DbUpdate", "ScheduledAt"];
        Assert.All(forbidden, word => Assert.DoesNotContain(word, raw, StringComparison.Ordinal));

        Assert.Equal(remaining, await StoredAsync(inspectionId));
        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        Assert.False(await context.AuditLogs.AnyAsync(a => a.EntityType == nameof(Lead) && a.EntityId == leadId));
    }

    private static Task<HttpResponseMessage> MoveAsync(
        HttpClient client, int id, string scheduledAt, string expectedScheduledAt) =>
        client.PutAsJsonAsync($"/api/v1/inspections/{id}/appointment", new { scheduledAt, expectedScheduledAt });

    private async Task<string> StoredAsync(int inspectionId)
    {
        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        return (await context.Inspections.AsNoTracking().SingleAsync(i => i.Id == inspectionId))
            .ScheduledAt.ToString("s", CultureInfo.InvariantCulture);
    }

    private async Task<(int InspectionId, int LeadId)> SeedAsync(string state = "open")
    {
        var inspectorId = await factory.GetUserIdAsync(RenoTrackApiFactory.InspectorEmail);
        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();

        var lead = Lead.Create("Move Lead", "0176 5550121", "move@example.com", LeadSource.Phone);
        lead.AssignInspector(inspectorId);
        lead.MarkInspectionScheduled();
        context.Leads.Add(lead);
        await context.SaveChangesAsync();

        var inspection = Inspection.Schedule(lead.Id, DateTime.Parse(Old, CultureInfo.InvariantCulture), inspectorId);
        inspection.UpdateNotes("Notiz");
        inspection.AddPhoto($"inspections/seed/{Guid.NewGuid():N}.jpg");
        context.Inspections.Add(inspection);

        if (state is "completed" or "reopened")
        {
            inspection.Complete();
            lead.MarkInspectionDone();
        }

        if (state == "reopened")
        {
            inspection.Reopen();
        }
        else if (state == "disqualified")
        {
            lead.Disqualify(LeadDisqualificationReason.Duplicate, DateTime.UtcNow);
        }

        await context.SaveChangesAsync();
        return (inspection.Id, lead.Id);
    }

    private Task<HttpClient> AdminAsync() =>
        ClientAsync(factory, RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

    private static async Task<HttpClient> ClientAsync(WebApplicationFactory<Program> host, string email, string password)
    {
        var client = host.CreateClient();
        var login = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password });
        var body = await login.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        return client;
    }

    /// <summary>The real <see cref="UnitOfWork"/>, overtaken by another writer just before it commits.</summary>
    private sealed class OvertakenUnitOfWork(RenoTrackDbContext context, string sql, int leadId) : IUnitOfWork
    {
        private readonly UnitOfWork _inner = new(context);

        public async Task SaveChangesAsync(CancellationToken cancellationToken)
        {
            Assert.Equal(1, await context.Database.ExecuteSqlRawAsync(sql, [leadId], cancellationToken));
            await _inner.SaveChangesAsync(cancellationToken);
        }

        public Task<IUnitOfWorkTransaction> BeginTransactionAsync(CancellationToken cancellationToken) =>
            _inner.BeginTransactionAsync(cancellationToken);
    }
}
