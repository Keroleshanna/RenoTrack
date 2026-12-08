using System.Reflection;
using FluentValidation;
using RenoTrack.Application.Accounts;
using RenoTrack.Application.Accounts.Commands.ChangeOwnPassword;
using RenoTrack.Application.Accounts.Commands.CreateInspectorAccount;
using RenoTrack.Application.Accounts.Commands.DeactivateStaffAccount;
using RenoTrack.Application.Accounts.Commands.ReactivateStaffAccount;
using RenoTrack.Application.Accounts.Commands.ResetStaffPassword;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Tests.Fakes;

namespace RenoTrack.Application.Tests.Accounts;

/// <summary>
/// D117's account commands: the fixed role, the refusal order (404 → role 409 → state 409), audit
/// only after success, session revocation, and that no password ever reaches an audit row or an
/// exception message.
/// </summary>
public sealed class StaffAccountCommandHandlerTests
{
    private const int AdminId = 7;
    private const string TemporaryPassword = "Temp#Password-4711";

    private readonly FakeStaffAccountService _accounts = new();
    private readonly FakeAuditService _audit = new();

    private CreateInspectorAccountCommandHandler CreateHandler() =>
        new(new CreateInspectorAccountCommandValidator(), _accounts, _audit);

    private DeactivateStaffAccountCommandHandler DeactivateHandler() =>
        new(new DeactivateStaffAccountCommandValidator(), _accounts, _audit);

    private ReactivateStaffAccountCommandHandler ReactivateHandler() =>
        new(new ReactivateStaffAccountCommandValidator(), _accounts, _audit);

    private ResetStaffPasswordCommandHandler ResetHandler() =>
        new(new ResetStaffPasswordCommandValidator(), _accounts, _audit);

    private ChangeOwnPasswordCommandHandler ChangeHandler() =>
        new(new ChangeOwnPasswordCommandValidator(), _accounts, _audit);

    // ---- Create ---------------------------------------------------------------------------------

    [Fact]
    public async Task Create_makes_an_inspector_with_a_forced_change_and_audits_the_role_only()
    {
        var account = await CreateHandler().HandleAsync(
            new CreateInspectorAccountCommand("  Erika Muster  ", " erika@renotrack.test ", TemporaryPassword, AdminId),
            CancellationToken.None);

        Assert.Equal(StaffRole.Inspector, account.Role);
        Assert.True(account.MustChangePassword);
        Assert.Equal("Erika Muster", account.Name);
        Assert.Equal("erika@renotrack.test", account.Email);

        var call = Assert.Single(_audit.Calls);
        Assert.Equal(StaffAuditing.EntityType, call.EntityType);
        Assert.Equal(account.Id, call.EntityId);
        Assert.Equal(AuditAction.InspectorAccountCreated, call.Action);
        Assert.Equal(AdminId, call.PerformedByUserId);
        Assert.Equal("role=Inspector", call.Details);
    }

    /// <summary>D64's lesson: whatever chooses the role can mint an Admin. The command cannot carry one.</summary>
    [Fact]
    public void The_create_command_has_no_role_and_no_actor_from_the_body()
    {
        var properties = typeof(CreateInspectorAccountCommand)
            .GetProperties(BindingFlags.Public | BindingFlags.Instance)
            .Select(p => p.Name)
            .Order()
            .ToArray();

        Assert.Equal(["Email", "Name", "PerformedByAdminId", "TemporaryPassword"], properties);
    }

    /// <summary>The Application boundary offers no way to create an Admin at all.</summary>
    [Fact]
    public void The_account_service_boundary_has_no_admin_creation()
    {
        var methods = typeof(IStaffAccountService).GetMethods().Select(m => m.Name).ToArray();

        Assert.DoesNotContain(methods, name => name.Contains("Admin", StringComparison.Ordinal));
        Assert.DoesNotContain(methods, name => name.Contains("Role", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Create_reports_a_duplicate_email_as_409_and_audits_nothing()
    {
        _accounts.NextWriteResult = StaffAccountWriteResult.Duplicate();

        var exception = await Assert.ThrowsAsync<ConflictException>(() => CreateHandler().HandleAsync(
            new CreateInspectorAccountCommand("Erika", "erika@renotrack.test", TemporaryPassword, AdminId),
            CancellationToken.None));

        Assert.Equal(StaffAccountRules.DuplicateEmailMessage, exception.Message);
        Assert.DoesNotContain("erika@renotrack.test", exception.Message, StringComparison.Ordinal);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task Create_reports_policy_failures_as_field_keyed_codes_without_the_password()
    {
        _accounts.NextWriteResult = StaffAccountWriteResult.Failure(
        [
            new StaffAccountError("TemporaryPassword", "PasswordTooShort"),
            new StaffAccountError("TemporaryPassword", "PasswordRequiresDigit"),
        ]);

        var exception = await Assert.ThrowsAsync<ValidationException>(() => CreateHandler().HandleAsync(
            new CreateInspectorAccountCommand("Erika", "erika@renotrack.test", TemporaryPassword, AdminId),
            CancellationToken.None));

        Assert.All(exception.Errors, failure => Assert.Equal("TemporaryPassword", failure.PropertyName));
        Assert.Equal(["PasswordTooShort", "PasswordRequiresDigit"], exception.Errors.Select(f => f.ErrorMessage));
        Assert.DoesNotContain(TemporaryPassword, exception.ToString(), StringComparison.Ordinal);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task Create_rejects_an_empty_password_before_reaching_the_service()
    {
        await Assert.ThrowsAsync<ValidationException>(() => CreateHandler().HandleAsync(
            new CreateInspectorAccountCommand("Erika", "erika@renotrack.test", "", AdminId),
            CancellationToken.None));

        Assert.Empty(_accounts.Calls);
    }

    // ---- Deactivate / reactivate ------------------------------------------------------------------

    [Fact]
    public async Task Deactivate_deactivates_revokes_and_audits()
    {
        var target = _accounts.Seed(StaffRole.Inspector);

        var result = await DeactivateHandler().HandleAsync(
            new DeactivateStaffAccountCommand(target.Id, AdminId), CancellationToken.None);

        Assert.False(result.IsActive);
        Assert.Equal([target.Id], _accounts.RevokedSessionsFor);
        var call = Assert.Single(_audit.Calls);
        Assert.Equal(AuditAction.UserAccountDeactivated, call.Action);
        Assert.Equal(target.Id, call.EntityId);
        Assert.Equal(AdminId, call.PerformedByUserId);
        Assert.Null(call.Details);
    }

    [Fact]
    public async Task Deactivate_an_unknown_account_is_404_and_changes_nothing()
    {
        var exception = await Assert.ThrowsAsync<NotFoundException>(() => DeactivateHandler().HandleAsync(
            new DeactivateStaffAccountCommand(9999, AdminId), CancellationToken.None));

        Assert.Equal(StaffAccountRules.AccountNotFoundMessage, exception.Message);
        Assert.DoesNotContain("9999", exception.Message, StringComparison.Ordinal);
        Assert.Empty(_accounts.Calls);
        Assert.Empty(_audit.Calls);
    }

    [Theory]
    [InlineData(StaffRole.Admin)]
    [InlineData(StaffRole.Unassigned)]
    public async Task Deactivate_a_non_inspector_is_409_and_changes_nothing(StaffRole role)
    {
        var target = _accounts.Seed(role);

        var exception = await Assert.ThrowsAsync<ConflictException>(() => DeactivateHandler().HandleAsync(
            new DeactivateStaffAccountCommand(target.Id, AdminId), CancellationToken.None));

        Assert.Equal(StaffAccountRules.OnlyInspectorsMessage, exception.Message);
        Assert.Empty(_accounts.Calls);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task Deactivating_an_already_inactive_inspector_is_409_and_changes_nothing()
    {
        var target = _accounts.Seed(StaffRole.Inspector, isActive: false);

        var exception = await Assert.ThrowsAsync<ConflictException>(() => DeactivateHandler().HandleAsync(
            new DeactivateStaffAccountCommand(target.Id, AdminId), CancellationToken.None));

        Assert.Equal(StaffAccountRules.AlreadyInactiveMessage, exception.Message);
        Assert.Empty(_accounts.Calls);
        Assert.Empty(_audit.Calls);
    }

    /// <summary>The role is checked before the state: an inactive Admin is refused as an Admin.</summary>
    [Fact]
    public async Task The_role_refusal_comes_before_the_state_refusal()
    {
        var target = _accounts.Seed(StaffRole.Admin, isActive: false);

        var exception = await Assert.ThrowsAsync<ConflictException>(() => DeactivateHandler().HandleAsync(
            new DeactivateStaffAccountCommand(target.Id, AdminId), CancellationToken.None));

        Assert.Equal(StaffAccountRules.OnlyInspectorsMessage, exception.Message);
    }

    [Fact]
    public async Task Reactivate_reactivates_and_audits()
    {
        var target = _accounts.Seed(StaffRole.Inspector, isActive: false);

        var result = await ReactivateHandler().HandleAsync(
            new ReactivateStaffAccountCommand(target.Id, AdminId), CancellationToken.None);

        Assert.True(result.IsActive);
        Assert.Equal(AuditAction.UserAccountReactivated, Assert.Single(_audit.Calls).Action);
    }

    [Fact]
    public async Task Reactivating_an_already_active_inspector_is_409_and_changes_nothing()
    {
        var target = _accounts.Seed(StaffRole.Inspector);

        var exception = await Assert.ThrowsAsync<ConflictException>(() => ReactivateHandler().HandleAsync(
            new ReactivateStaffAccountCommand(target.Id, AdminId), CancellationToken.None));

        Assert.Equal(StaffAccountRules.AlreadyActiveMessage, exception.Message);
        Assert.Empty(_accounts.Calls);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task Reactivate_an_admin_or_unknown_account_is_refused()
    {
        var admin = _accounts.Seed(StaffRole.Admin, isActive: false);

        await Assert.ThrowsAsync<ConflictException>(() => ReactivateHandler().HandleAsync(
            new ReactivateStaffAccountCommand(admin.Id, AdminId), CancellationToken.None));
        await Assert.ThrowsAsync<NotFoundException>(() => ReactivateHandler().HandleAsync(
            new ReactivateStaffAccountCommand(9999, AdminId), CancellationToken.None));

        Assert.Empty(_accounts.Calls);
        Assert.Empty(_audit.Calls);
    }

    // ---- Admin password reset ---------------------------------------------------------------------

    [Fact]
    public async Task Reset_forces_a_change_revokes_sessions_and_audits_without_details()
    {
        var target = _accounts.Seed(StaffRole.Inspector);

        var result = await ResetHandler().HandleAsync(
            new ResetStaffPasswordCommand(target.Id, TemporaryPassword, AdminId), CancellationToken.None);

        Assert.True(result.MustChangePassword);
        Assert.Equal([target.Id], _accounts.RevokedSessionsFor);
        var call = Assert.Single(_audit.Calls);
        Assert.Equal(AuditAction.UserPasswordResetByAdmin, call.Action);
        Assert.Equal(AdminId, call.PerformedByUserId);
        Assert.Null(call.Details);
    }

    [Fact]
    public async Task Reset_of_an_inactive_inspector_is_409_reactivate_first()
    {
        var target = _accounts.Seed(StaffRole.Inspector, isActive: false);

        var exception = await Assert.ThrowsAsync<ConflictException>(() => ResetHandler().HandleAsync(
            new ResetStaffPasswordCommand(target.Id, TemporaryPassword, AdminId), CancellationToken.None));

        Assert.Equal(StaffAccountRules.ReactivateFirstMessage, exception.Message);
        Assert.Empty(_accounts.Calls);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task Reset_of_an_admin_including_oneself_is_409()
    {
        var self = _accounts.Seed(StaffRole.Admin);

        var exception = await Assert.ThrowsAsync<ConflictException>(() => ResetHandler().HandleAsync(
            new ResetStaffPasswordCommand(self.Id, TemporaryPassword, self.Id), CancellationToken.None));

        Assert.Equal(StaffAccountRules.OnlyInspectorsMessage, exception.Message);
        Assert.Empty(_accounts.Calls);
    }

    [Fact]
    public async Task Reset_reports_policy_failures_and_audits_nothing()
    {
        var target = _accounts.Seed(StaffRole.Inspector);
        _accounts.NextWriteResult = StaffAccountWriteResult.Failure([new StaffAccountError("TemporaryPassword", "PasswordTooShort")]);

        var exception = await Assert.ThrowsAsync<ValidationException>(() => ResetHandler().HandleAsync(
            new ResetStaffPasswordCommand(target.Id, TemporaryPassword, AdminId), CancellationToken.None));

        Assert.DoesNotContain(TemporaryPassword, exception.ToString(), StringComparison.Ordinal);
        Assert.Empty(_audit.Calls);
    }

    // ---- Own password change ----------------------------------------------------------------------

    [Fact]
    public async Task Own_change_clears_the_flag_revokes_sessions_and_audits_the_holder()
    {
        var self = _accounts.Seed(StaffRole.Inspector, mustChangePassword: true);

        var result = await ChangeHandler().HandleAsync(
            new ChangeOwnPasswordCommand(self.Id, TemporaryPassword, "New#Password-0815"), CancellationToken.None);

        Assert.False(result.MustChangePassword);
        Assert.Equal([self.Id], _accounts.RevokedSessionsFor);
        var call = Assert.Single(_audit.Calls);
        Assert.Equal(AuditAction.UserPasswordChanged, call.Action);
        Assert.Equal(self.Id, call.EntityId);
        Assert.Equal(self.Id, call.PerformedByUserId);
        Assert.Null(call.Details);
    }

    [Fact]
    public async Task Own_change_with_a_wrong_current_password_is_400_and_audits_nothing()
    {
        var self = _accounts.Seed(StaffRole.Admin);
        _accounts.NextWriteResult = StaffAccountWriteResult.Failure([new StaffAccountError("CurrentPassword", "PasswordMismatch")]);

        var exception = await Assert.ThrowsAsync<ValidationException>(() => ChangeHandler().HandleAsync(
            new ChangeOwnPasswordCommand(self.Id, "Wrong#Password-1", "New#Password-0815"), CancellationToken.None));

        var failure = Assert.Single(exception.Errors);
        Assert.Equal("CurrentPassword", failure.PropertyName);
        Assert.Equal("PasswordMismatch", failure.ErrorMessage);
        Assert.DoesNotContain("Wrong#Password-1", exception.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain("New#Password-0815", exception.ToString(), StringComparison.Ordinal);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task Own_change_on_an_inactive_account_is_409_and_never_reaches_the_service()
    {
        var self = _accounts.Seed(StaffRole.Inspector, isActive: false);

        await Assert.ThrowsAsync<ConflictException>(() => ChangeHandler().HandleAsync(
            new ChangeOwnPasswordCommand(self.Id, TemporaryPassword, "New#Password-0815"), CancellationToken.None));

        Assert.Empty(_accounts.Calls);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task Own_change_is_available_to_admins_too()
    {
        var self = _accounts.Seed(StaffRole.Admin);

        var result = await ChangeHandler().HandleAsync(
            new ChangeOwnPasswordCommand(self.Id, TemporaryPassword, "New#Password-0815"), CancellationToken.None);

        Assert.Equal(StaffRole.Admin, result.Role);
    }

    // ---- Shared -----------------------------------------------------------------------------------

    /// <summary>No account event ever writes a password, an email or a name into an audit row.</summary>
    [Fact]
    public async Task No_audit_row_ever_carries_a_password_email_or_name()
    {
        var created = await CreateHandler().HandleAsync(
            new CreateInspectorAccountCommand("Erika Muster", "erika@renotrack.test", TemporaryPassword, AdminId),
            CancellationToken.None);
        await ResetHandler().HandleAsync(new ResetStaffPasswordCommand(created.Id, "Second#Temp-0042", AdminId), CancellationToken.None);
        await DeactivateHandler().HandleAsync(new DeactivateStaffAccountCommand(created.Id, AdminId), CancellationToken.None);
        await ReactivateHandler().HandleAsync(new ReactivateStaffAccountCommand(created.Id, AdminId), CancellationToken.None);
        await ChangeHandler().HandleAsync(new ChangeOwnPasswordCommand(created.Id, "Second#Temp-0042", "Own#Choice-77777"), CancellationToken.None);

        Assert.Equal(5, _audit.Calls.Count);
        foreach (var details in _audit.Calls.Select(call => call.Details ?? string.Empty))
        {
            foreach (var secret in new[] { TemporaryPassword, "Second#Temp-0042", "Own#Choice-77777", "erika@renotrack.test", "Erika" })
            {
                Assert.DoesNotContain(secret, details, StringComparison.Ordinal);
            }
        }
    }
}
