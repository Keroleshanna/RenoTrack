using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using RenoTrack.Api.Auth;
using RenoTrack.Application.Accounts;
using RenoTrack.Application.Common;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Api.Tests.Accounts;

/// <summary>
/// D117 end to end through the real API and LocalDB: the Admin-only role gates, the forced password
/// change enforced on the server, the documented access-token tail after a reset or a change, the
/// 404/409 contract, the audit rows, and that no password ever comes back in a response or a log.
/// </summary>
[Collection("Api")]
public sealed class StaffAccountEndpointsTests(RenoTrackApiFactory factory)
{
    private const string TemporaryPassword = "Temp#Password-4711";
    private const string ChosenPassword = "Chosen#Password-0815";

    // ---- Role gates -----------------------------------------------------------------------------

    public static TheoryData<string, string> AdminOnlyEndpoints => new()
    {
        { "GET", "/api/v1/users/accounts" },
        { "GET", "/api/v1/users/{target}/open-work" },
        { "POST", "/api/v1/users/inspectors" },
        { "POST", "/api/v1/users/{target}/deactivate" },
        { "POST", "/api/v1/users/{target}/reactivate" },
        { "POST", "/api/v1/users/{target}/password-reset" },
        { "DELETE", "/api/v1/users/{target}" },
    };

    /// <summary>
    /// An empty-body 403 proves the role gate refused it, not a handler (NEXT_STEPS.md §4): a
    /// ForbiddenException would carry a ProblemDetails body.
    /// </summary>
    [Theory]
    [MemberData(nameof(AdminOnlyEndpoints))]
    public async Task An_inspector_is_refused_by_the_role_gate(string method, string path)
    {
        var target = await factory.GetUserIdAsync(RenoTrackApiFactory.SecondInspectorEmail);
        using var inspector = await ClientAsync(RenoTrackApiFactory.InspectorEmail, RenoTrackApiFactory.InspectorPassword);

        var response = await SendAsync(inspector, method, path.Replace("{target}", target.ToString()));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Empty(await response.Content.ReadAsStringAsync());
    }

    [Theory]
    [MemberData(nameof(AdminOnlyEndpoints))]
    public async Task An_anonymous_caller_is_refused(string method, string path)
    {
        using var anonymous = factory.CreateClient();

        var response = await SendAsync(anonymous, method, path.Replace("{target}", "1"));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task The_own_password_change_needs_authentication()
    {
        using var anonymous = factory.CreateClient();

        var response = await anonymous.PutAsJsonAsync("/api/v1/account/password", new { currentPassword = "a", newPassword = "b" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // ---- Create + forced change -----------------------------------------------------------------

    [Fact]
    public async Task An_admin_creates_an_inspector_and_the_response_never_carries_the_password()
    {
        using var admin = await AdminClientAsync();
        var email = UniqueEmail();

        var response = await admin.PostAsJsonAsync("/api/v1/users/inspectors",
            new { name = "Erika Muster", email, temporaryPassword = TemporaryPassword });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var text = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain(TemporaryPassword, text, StringComparison.Ordinal);

        var body = JsonDocument.Parse(text).RootElement;
        Assert.Equal(
            ["createdAt", "email", "id", "isActive", "mustChangePassword", "name", "role"],
            body.EnumerateObject().Select(p => p.Name).Order().ToArray());
        Assert.Equal("Inspector", body.GetProperty("role").GetString());
        Assert.True(body.GetProperty("mustChangePassword").GetBoolean());
        Assert.True(body.GetProperty("isActive").GetBoolean());
        Assert.Null(response.Headers.Location);
    }

    /// <summary>D64's lesson at the HTTP boundary: a body naming a role or an actor changes neither.</summary>
    [Fact]
    public async Task The_body_cannot_choose_the_role()
    {
        using var admin = await AdminClientAsync();

        var response = await admin.PostAsJsonAsync("/api/v1/users/inspectors",
            new { name = "Sneaky", email = UniqueEmail(), temporaryPassword = TemporaryPassword, role = "Admin", performedByAdminId = 1 });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Equal("Inspector", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("role").GetString());
    }

    /// <summary>
    /// Guardrail 2: a forced-change token reaches only the password change and the refresh, while
    /// login, the contact form and every anonymous route keep working exactly as before.
    /// </summary>
    [Fact]
    public async Task A_forced_change_token_reaches_only_the_password_change_and_refresh()
    {
        var (email, _) = await CreateInspectorAsync();
        var login = await LoginAsync(email, TemporaryPassword);
        Assert.True(login.GetProperty("mustChangePassword").GetBoolean());
        var token = login.GetProperty("accessToken").GetString()!;
        Assert.Equal("true", ClaimValue(token, StaffClaims.PasswordChangeRequired));

        using var restricted = Bearer(token);

        foreach (var path in new[] { "/api/v1/leads", "/api/v1/users", "/api/v1/angebote", "/api/v1/inspections?from=2026-01-01&to=2026-01-31" })
        {
            var blocked = await restricted.GetAsync(path);
            Assert.Equal(HttpStatusCode.Forbidden, blocked.StatusCode);
            var problem = await blocked.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal(ForcedPasswordChangeMiddleware.Detail, problem.GetProperty("detail").GetString());
        }

        // Anonymous routes are never restricted, even when the forced-change token is attached.
        var contactForm = await restricted.PostAsJsonAsync("/api/v1/leads",
            new { name = "Website Visitor", phone = "+49 000 123", email = UniqueEmail() });
        Assert.Equal(HttpStatusCode.Created, contactForm.StatusCode);

        var refreshed = await restricted.PostAsJsonAsync("/api/v1/auth/refresh",
            new { refreshToken = login.GetProperty("refreshToken").GetString() });
        Assert.Equal(HttpStatusCode.OK, refreshed.StatusCode);
        var refreshedBody = await refreshed.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(refreshedBody.GetProperty("mustChangePassword").GetBoolean());
        Assert.Equal("true", ClaimValue(refreshedBody.GetProperty("accessToken").GetString()!, StaffClaims.PasswordChangeRequired));

        using var stillRestricted = Bearer(refreshedBody.GetProperty("accessToken").GetString()!);
        var changed = await stillRestricted.PutAsJsonAsync("/api/v1/account/password",
            new { currentPassword = TemporaryPassword, newPassword = ChosenPassword });
        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        var changedBody = await changed.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(changedBody.GetProperty("mustChangePassword").GetBoolean());
        var freeToken = changedBody.GetProperty("accessToken").GetString()!;
        Assert.Null(ClaimValue(freeToken, StaffClaims.PasswordChangeRequired));

        using var free = Bearer(freeToken);
        Assert.Equal(HttpStatusCode.OK, (await free.GetAsync("/api/v1/leads")).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await LoginResponseAsync(email, TemporaryPassword)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await LoginResponseAsync(email, ChosenPassword)).StatusCode);
    }

    /// <summary>Accounts that never had a forced change log in and work exactly as before D117.</summary>
    [Fact]
    public async Task Existing_accounts_are_unaffected()
    {
        var login = await LoginAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

        Assert.False(login.GetProperty("mustChangePassword").GetBoolean());
        Assert.Null(ClaimValue(login.GetProperty("accessToken").GetString()!, StaffClaims.PasswordChangeRequired));
    }

    // ---- D117 point 1: the documented access-token tail -------------------------------------------

    /// <summary>
    /// After an Admin's reset, the Inspector's existing access token keeps working until it expires (it
    /// predates the reset and carries no forced-change claim) while their refresh token is dead at
    /// once. Their next login is restricted until they change the password.
    /// </summary>
    [Fact]
    public async Task After_an_admin_reset_the_old_access_token_works_until_expiry_and_refresh_is_refused()
    {
        var (email, id) = await CreateInspectorAsync();
        await ChangeOwnAsync(email, TemporaryPassword, ChosenPassword);
        var before = await LoginAsync(email, ChosenPassword);
        var oldAccess = before.GetProperty("accessToken").GetString()!;
        var oldRefresh = before.GetProperty("refreshToken").GetString()!;

        using var admin = await AdminClientAsync();
        var reset = await admin.PostAsJsonAsync($"/api/v1/users/{id}/password-reset", new { temporaryPassword = "Reset#Password-2222" });
        Assert.Equal(HttpStatusCode.OK, reset.StatusCode);

        using var oldSession = Bearer(oldAccess);
        Assert.Equal(HttpStatusCode.OK, (await oldSession.GetAsync("/api/v1/leads")).StatusCode);

        using var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anonymous.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = oldRefresh })).StatusCode);

        var afterReset = await LoginAsync(email, "Reset#Password-2222");
        Assert.True(afterReset.GetProperty("mustChangePassword").GetBoolean());
        using var restricted = Bearer(afterReset.GetProperty("accessToken").GetString()!);
        Assert.Equal(HttpStatusCode.Forbidden, (await restricted.GetAsync("/api/v1/leads")).StatusCode);

        var changed = await restricted.PutAsJsonAsync("/api/v1/account/password",
            new { currentPassword = "Reset#Password-2222", newPassword = "Again#Password-3333" });
        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        var changedPair = await changed.Content.ReadFromJsonAsync<JsonElement>();
        using var free = Bearer(changedPair.GetProperty("accessToken").GetString()!);
        Assert.Equal(HttpStatusCode.OK, (await free.GetAsync("/api/v1/leads")).StatusCode);

        // The pre-reset session presenting its revoked refresh token again — now that a newer pair
        // exists — is refused, and must not revoke that newer pair: a token revoked by the reset has no
        // successor, so it is not refresh-token reuse.
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anonymous.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = oldRefresh })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await anonymous.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = changedPair.GetProperty("refreshToken").GetString() })).StatusCode);
    }

    /// <summary>
    /// After the holder's own change, another session's access token keeps working until it expires,
    /// but its refresh is refused; the caller's new pair works; the old password no longer logs in.
    /// </summary>
    [Fact]
    public async Task After_an_own_change_other_sessions_keep_access_until_expiry_but_cannot_refresh()
    {
        var (email, _) = await CreateInspectorAsync();
        await ChangeOwnAsync(email, TemporaryPassword, ChosenPassword);

        var s1 = await LoginAsync(email, ChosenPassword);
        var s2 = await LoginAsync(email, ChosenPassword);

        using var session1 = Bearer(s1.GetProperty("accessToken").GetString()!);
        var changed = await session1.PutAsJsonAsync("/api/v1/account/password",
            new { currentPassword = ChosenPassword, newPassword = "Second#Choice-4444" });
        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        var newPair = await changed.Content.ReadFromJsonAsync<JsonElement>();

        using var session2 = Bearer(s2.GetProperty("accessToken").GetString()!);
        Assert.Equal(HttpStatusCode.OK, (await session2.GetAsync("/api/v1/leads")).StatusCode);

        using var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anonymous.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = s2.GetProperty("refreshToken").GetString() })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anonymous.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = s1.GetProperty("refreshToken").GetString() })).StatusCode);

        using var renewed = Bearer(newPair.GetProperty("accessToken").GetString()!);
        Assert.Equal(HttpStatusCode.OK, (await renewed.GetAsync("/api/v1/leads")).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await anonymous.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = newPair.GetProperty("refreshToken").GetString() })).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await LoginResponseAsync(email, ChosenPassword)).StatusCode);
    }

    /// <summary>The tail is bounded: an access token lives exactly Jwt:AccessTokenMinutes (default 15), read from the token.</summary>
    [Fact]
    public async Task The_access_token_tail_is_bounded_by_the_configured_lifetime()
    {
        var login = await LoginAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);
        var payload = Payload(login.GetProperty("accessToken").GetString()!);

        var lifetime = payload.GetProperty("exp").GetInt64() - payload.GetProperty("nbf").GetInt64();

        Assert.Equal(new JwtOptions().AccessTokenMinutes * 60, lifetime);
    }

    // ---- D117 point 2: the 404/409 contract -------------------------------------------------------

    [Theory]
    [InlineData("deactivate")]
    [InlineData("reactivate")]
    [InlineData("password-reset")]
    [InlineData("open-work")]
    public async Task An_unknown_account_is_404_naming_no_id(string action)
    {
        using var admin = await AdminClientAsync();

        var response = await SendAsync(admin, action == "open-work" ? "GET" : "POST", $"/api/v1/users/987654/{action}");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(StaffAccountRules.AccountNotFoundMessage, body.GetProperty("detail").GetString());
        Assert.Equal($"/api/v1/users/{{id:int}}/{action}", body.GetProperty("instance").GetString());

        // Every member, not only the ones named above: browser QA found the id in `instance` while this
        // test looked at `detail` alone. `traceId` is random hex and could contain the digits by chance.
        Assert.All(
            body.EnumerateObject().Where(member => member.Name != "traceId"),
            member => Assert.DoesNotContain("987654", member.Value.GetRawText()));
    }

    [Theory]
    [InlineData("deactivate")]
    [InlineData("reactivate")]
    [InlineData("password-reset")]
    [InlineData("open-work")]
    public async Task An_admin_target_including_oneself_is_409(string action)
    {
        var self = await factory.GetUserIdAsync(RenoTrackApiFactory.AdminEmail);
        using var admin = await AdminClientAsync();

        var response = await SendAsync(admin, action == "open-work" ? "GET" : "POST", $"/api/v1/users/{self}/{action}");

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(StaffAccountRules.OnlyInspectorsMessage,
            (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Deactivate_reactivate_and_reset_follow_the_state_contract()
    {
        var (_, id) = await CreateInspectorAsync();
        using var admin = await AdminClientAsync();

        Assert.Equal(StaffAccountRules.AlreadyActiveMessage, await ConflictDetailAsync(await admin.PostAsync($"/api/v1/users/{id}/reactivate", null)));

        var deactivated = await admin.PostAsync($"/api/v1/users/{id}/deactivate", null);
        Assert.Equal(HttpStatusCode.OK, deactivated.StatusCode);
        Assert.False((await deactivated.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("isActive").GetBoolean());

        Assert.Equal(StaffAccountRules.AlreadyInactiveMessage, await ConflictDetailAsync(await admin.PostAsync($"/api/v1/users/{id}/deactivate", null)));
        Assert.Equal(StaffAccountRules.ReactivateFirstMessage, await ConflictDetailAsync(
            await admin.PostAsJsonAsync($"/api/v1/users/{id}/password-reset", new { temporaryPassword = "Reset#Password-2222" })));

        var reactivated = await admin.PostAsync($"/api/v1/users/{id}/reactivate", null);
        Assert.Equal(HttpStatusCode.OK, reactivated.StatusCode);
        Assert.True((await reactivated.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("isActive").GetBoolean());
    }

    [Fact]
    public async Task A_deactivated_inspector_cannot_log_in_or_refresh_and_gets_the_uniform_401()
    {
        var (email, id) = await CreateInspectorAsync();
        await ChangeOwnAsync(email, TemporaryPassword, ChosenPassword);
        var session = await LoginAsync(email, ChosenPassword);

        using var admin = await AdminClientAsync();
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsync($"/api/v1/users/{id}/deactivate", null)).StatusCode);

        var login = await LoginResponseAsync(email, ChosenPassword);
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
        Assert.Equal("Invalid email or password.", (await login.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());

        using var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anonymous.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = session.GetProperty("refreshToken").GetString() })).StatusCode);
    }

    [Fact]
    public async Task A_duplicate_email_is_409_whatever_its_case()
    {
        var (email, _) = await CreateInspectorAsync();
        using var admin = await AdminClientAsync();

        var response = await admin.PostAsJsonAsync("/api/v1/users/inspectors",
            new { name = "Twin", email = email.ToUpperInvariant(), temporaryPassword = TemporaryPassword });

        Assert.Equal(StaffAccountRules.DuplicateEmailMessage, await ConflictDetailAsync(response));
    }

    [Fact]
    public async Task A_password_the_policy_refuses_is_400_keyed_by_error_code()
    {
        using var admin = await AdminClientAsync();
        const string weak = "weak#1";

        var response = await admin.PostAsJsonAsync("/api/v1/users/inspectors",
            new { name = "Weak", email = UniqueEmail(), temporaryPassword = weak });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var text = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain(weak, text, StringComparison.Ordinal);
        var codes = JsonDocument.Parse(text).RootElement.GetProperty("errors").GetProperty("TemporaryPassword")
            .EnumerateArray().Select(e => e.GetString()).ToArray();
        Assert.Contains("PasswordTooShort", codes);
    }

    /// <summary>A wrong current password is a 400 on the field — never 401, which would make the Dashboard try a refresh.</summary>
    [Fact]
    public async Task A_wrong_current_password_is_400_and_counts_as_a_failed_login()
    {
        var (email, id) = await CreateInspectorAsync();
        using var restricted = Bearer((await LoginAsync(email, TemporaryPassword)).GetProperty("accessToken").GetString()!);

        var response = await restricted.PutAsJsonAsync("/api/v1/account/password",
            new { currentPassword = "Wrong#Password-0", newPassword = ChosenPassword });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var codes = (await response.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("errors").GetProperty("CurrentPassword").EnumerateArray().Select(e => e.GetString());
        Assert.Equal(["PasswordMismatch"], codes);

        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        Assert.Equal(1, (await context.Users.AsNoTracking().SingleAsync(u => u.Id == id)).AccessFailedCount);
    }

    // ---- Audit and secrecy ----------------------------------------------------------------------

    [Fact]
    public async Task Every_account_event_is_audited_against_the_user_without_secrets()
    {
        var adminId = await factory.GetUserIdAsync(RenoTrackApiFactory.AdminEmail);
        var (email, id) = await CreateInspectorAsync();
        await ChangeOwnAsync(email, TemporaryPassword, ChosenPassword);
        using var admin = await AdminClientAsync();
        await admin.PostAsJsonAsync($"/api/v1/users/{id}/password-reset", new { temporaryPassword = "Reset#Password-2222" });
        await admin.PostAsync($"/api/v1/users/{id}/deactivate", null);
        await admin.PostAsync($"/api/v1/users/{id}/reactivate", null);

        using var scope = factory.Services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        var rows = await context.AuditLogs.AsNoTracking()
            .Where(row => row.EntityType == StaffAuditing.EntityType && row.EntityId == id)
            .OrderBy(row => row.Id)
            .ToListAsync();

        Assert.Equal(
            [AuditAction.InspectorAccountCreated, AuditAction.UserPasswordChanged, AuditAction.UserPasswordResetByAdmin,
             AuditAction.UserAccountDeactivated, AuditAction.UserAccountReactivated],
            rows.Select(row => row.Action));
        Assert.Equal(id, rows[1].PerformedByUserId);
        Assert.All(rows.Where(row => row.Action != AuditAction.UserPasswordChanged), row => Assert.Equal(adminId, row.PerformedByUserId));
        Assert.Equal("role=Inspector", rows[0].Details);
        Assert.All(rows, row =>
        {
            foreach (var secret in new[] { TemporaryPassword, ChosenPassword, "Reset#Password-2222", email })
            {
                Assert.DoesNotContain(secret, row.Details ?? string.Empty, StringComparison.Ordinal);
            }
        });
    }

    /// <summary>Guardrail 1: across a success and every failure path, no log message or logged exception carries a password.</summary>
    [Fact]
    public async Task No_password_ever_reaches_a_log()
    {
        var logs = new CapturingLoggerProvider();
        using var isolated = factory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services => services.AddSingleton<ILoggerProvider>(logs)));

        using var admin = await ClientAsync(isolated, RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);
        var email = UniqueEmail();
        await admin.PostAsJsonAsync("/api/v1/users/inspectors", new { name = "Logged", email, temporaryPassword = "short#1A" });
        var created = await admin.PostAsJsonAsync("/api/v1/users/inspectors", new { name = "Logged", email, temporaryPassword = TemporaryPassword });
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        await admin.PostAsJsonAsync("/api/v1/users/inspectors", new { name = "Again", email, temporaryPassword = "Duplicate#Pass-777" });

        using var restricted = await ClientAsync(isolated, email, TemporaryPassword);
        await restricted.PutAsJsonAsync("/api/v1/account/password", new { currentPassword = "Wrong#Guess-1234", newPassword = ChosenPassword });
        await restricted.PutAsJsonAsync("/api/v1/account/password", new { currentPassword = TemporaryPassword, newPassword = "tiny" });
        await restricted.PutAsJsonAsync("/api/v1/account/password", new { currentPassword = TemporaryPassword, newPassword = ChosenPassword });
        await admin.PostAsJsonAsync($"/api/v1/users/{id}/password-reset", new { temporaryPassword = "Reset#Password-2222" });
        await ClientAsync(isolated, email, "Wrong#Login-9876");

        var everything = string.Join('\n', logs.Entries);
        Assert.NotEmpty(logs.Entries);
        foreach (var secret in new[] { "short#1A", TemporaryPassword, "Duplicate#Pass-777", "Wrong#Guess-1234", "tiny", ChosenPassword, "Reset#Password-2222", "Wrong#Login-9876" })
        {
            Assert.DoesNotContain(secret, everything, StringComparison.Ordinal);
        }
    }

    [Fact]
    public async Task The_account_list_carries_emails_for_the_admin_only_and_never_a_secret()
    {
        var (email, _) = await CreateInspectorAsync();
        using var admin = await AdminClientAsync();

        var response = await admin.GetAsync("/api/v1/users/accounts");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var text = await response.Content.ReadAsStringAsync();
        Assert.Contains(email, text, StringComparison.Ordinal);
        foreach (var forbidden in new[] { "passwordHash", "securityStamp", "lockoutEnd", "accessFailedCount", TemporaryPassword })
        {
            Assert.DoesNotContain(forbidden, text, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public async Task Open_work_is_read_for_an_inspector()
    {
        var (_, id) = await CreateInspectorAsync();
        using var admin = await AdminClientAsync();

        var body = await (await admin.GetAsync($"/api/v1/users/{id}/open-work")).Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(0, body.GetProperty("openLeads").GetInt32());
        Assert.Equal(0, body.GetProperty("openInspections").GetInt32());
        Assert.Equal(0, body.GetProperty("activeAngebote").GetInt32());
    }

    // ---- Remove an Inspector who left ------------------------------------------------------------

    [Fact]
    public async Task An_inspector_without_history_is_deleted_outright_and_the_email_is_free_again()
    {
        var (email, id) = await CreateInspectorAsync();
        await ChangeOwnAsync(email, TemporaryPassword, ChosenPassword);
        using var admin = await AdminClientAsync();

        var response = await admin.DeleteAsync($"/api/v1/users/{id}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("deleted").GetBoolean());
        using (var scope = factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
            Assert.False(await context.Users.AnyAsync(user => user.Id == id));
        }

        Assert.Equal(HttpStatusCode.Unauthorized, (await LoginResponseAsync(email, ChosenPassword)).StatusCode);
        var again = await admin.PostAsJsonAsync("/api/v1/users/inspectors",
            new { name = "Test Staff", email, temporaryPassword = TemporaryPassword });
        Assert.Equal(HttpStatusCode.Created, again.StatusCode);
    }

    [Fact]
    public async Task An_inspector_with_history_is_kept_hidden_blocked_and_their_email_released()
    {
        var (email, id) = await CreateInspectorAsync();
        await ChangeOwnAsync(email, TemporaryPassword, ChosenPassword);
        using (var scope = factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
            var lead = Lead.Create("Removed inspector history", "0176 5550777", null, LeadSource.Phone);
            context.Leads.Add(lead);
            await context.SaveChangesAsync();
            lead.AssignInspector(id);
            lead.MarkInspectionScheduled();
            lead.MarkInspectionDone();
            lead.MarkAngebotInProgress();
            lead.MarkAngebotSent();
            lead.MarkLost();
            await context.SaveChangesAsync();
        }

        using var admin = await AdminClientAsync();
        var response = await admin.DeleteAsync($"/api/v1/users/{id}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.False((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("deleted").GetBoolean());
        using (var scope = factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
            var kept = await context.Users.AsNoTracking().SingleAsync(user => user.Id == id);
            Assert.NotNull(kept.RemovedAt);
            Assert.False(kept.IsActive);
            Assert.NotEqual(email, kept.Email);
            Assert.Equal("Test Staff", kept.Name);
        }

        var list = await (await admin.GetAsync("/api/v1/users/accounts")).Content.ReadAsStringAsync();
        Assert.DoesNotContain($"\"id\":{id},", list, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Unauthorized, (await LoginResponseAsync(email, ChosenPassword)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.DeleteAsync($"/api/v1/users/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await admin.PostAsJsonAsync("/api/v1/users/inspectors",
            new { name = "Test Staff", email, temporaryPassword = TemporaryPassword })).StatusCode);
    }

    [Fact]
    public async Task An_inspector_with_an_open_lead_is_refused_until_it_is_handed_over()
    {
        var (_, id) = await CreateInspectorAsync();
        using (var scope = factory.Services.CreateScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
            var lead = Lead.Create("Open lead of a leaving inspector", "0176 5550778", null, LeadSource.Phone);
            context.Leads.Add(lead);
            await context.SaveChangesAsync();
            lead.AssignInspector(id);
            await context.SaveChangesAsync();
        }

        using var admin = await AdminClientAsync();
        var response = await admin.DeleteAsync($"/api/v1/users/{id}");

        Assert.Contains("Assign them to someone else", await ConflictDetailAsync(response), StringComparison.Ordinal);
    }

    [Fact]
    public async Task An_admin_account_including_oneself_cannot_be_removed()
    {
        var self = await factory.GetUserIdAsync(RenoTrackApiFactory.AdminEmail);
        using var admin = await AdminClientAsync();

        var response = await admin.DeleteAsync($"/api/v1/users/{self}");

        Assert.Equal(StaffAccountRules.OnlyInspectorsMessage, await ConflictDetailAsync(response));
    }

    // ---- Helpers --------------------------------------------------------------------------------

    private static string UniqueEmail() => $"staff-{Guid.NewGuid():N}@renotrack.test";

    private async Task<(string Email, int Id)> CreateInspectorAsync()
    {
        using var admin = await AdminClientAsync();
        var email = UniqueEmail();
        var response = await admin.PostAsJsonAsync("/api/v1/users/inspectors",
            new { name = "Test Staff", email, temporaryPassword = TemporaryPassword });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (email, (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32());
    }

    private async Task ChangeOwnAsync(string email, string current, string next)
    {
        using var client = Bearer((await LoginAsync(email, current)).GetProperty("accessToken").GetString()!);
        var response = await client.PutAsJsonAsync("/api/v1/account/password", new { currentPassword = current, newPassword = next });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private Task<HttpResponseMessage> LoginResponseAsync(string email, string password) =>
        factory.CreateClient().PostAsJsonAsync("/api/v1/auth/login", new { email, password });

    private async Task<JsonElement> LoginAsync(string email, string password)
    {
        var response = await LoginResponseAsync(email, password);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private HttpClient Bearer(string accessToken)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return client;
    }

    private Task<HttpClient> AdminClientAsync() =>
        ClientAsync(RenoTrackApiFactory.AdminEmail, RenoTrackApiFactory.AdminPassword);

    private Task<HttpClient> ClientAsync(string email, string password) => ClientAsync(factory, email, password);

    private static async Task<HttpClient> ClientAsync(
        Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> host,
        string email,
        string password)
    {
        var client = host.CreateClient();
        var login = await client.PostAsJsonAsync("/api/v1/auth/login", new { email, password });
        if (login.IsSuccessStatusCode)
        {
            var body = await login.Content.ReadFromJsonAsync<JsonElement>();
            client.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", body.GetProperty("accessToken").GetString());
        }

        return client;
    }

    private static Task<HttpResponseMessage> SendAsync(HttpClient client, string method, string path) =>
        method switch
        {
            "GET" => client.GetAsync(path),
            "DELETE" => client.DeleteAsync(path),
            _ when path.EndsWith("/inspectors", StringComparison.Ordinal) =>
                client.PostAsJsonAsync(path, new { name = "X", email = UniqueEmail(), temporaryPassword = TemporaryPassword }),
            _ when path.EndsWith("/password-reset", StringComparison.Ordinal) =>
                client.PostAsJsonAsync(path, new { temporaryPassword = TemporaryPassword }),
            _ => client.PostAsync(path, null),
        };

    private static async Task<string?> ConflictDetailAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString();
    }

    private static JsonElement Payload(string jwt)
    {
        var segment = jwt.Split('.')[1].Replace('-', '+').Replace('_', '/');
        segment = segment.PadRight(segment.Length + (4 - segment.Length % 4) % 4, '=');
        return JsonDocument.Parse(Encoding.UTF8.GetString(Convert.FromBase64String(segment))).RootElement;
    }

    private static string? ClaimValue(string jwt, string claim) =>
        Payload(jwt).TryGetProperty(claim, out var value) ? value.GetString() : null;

    /// <summary>Collects every log message and every logged exception's full text.</summary>
    private sealed class CapturingLoggerProvider : ILoggerProvider
    {
        private readonly List<string> _entries = [];

        public List<string> Entries
        {
            get
            {
                lock (_entries)
                {
                    return [.. _entries];
                }
            }
        }

        public ILogger CreateLogger(string categoryName) => new CapturingLogger(_entries);

        public void Dispose()
        {
        }

        private sealed class CapturingLogger(List<string> entries) : ILogger
        {
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

            public bool IsEnabled(LogLevel logLevel) => true;

            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
            {
                lock (entries)
                {
                    entries.Add(formatter(state, exception));
                    if (exception is not null)
                    {
                        entries.Add(exception.ToString());
                    }
                }
            }
        }
    }
}
