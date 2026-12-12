using RenoTrack.Application.Accounts.Commands.RemoveStaffAccount;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Tests.Fakes;

namespace RenoTrack.Application.Tests.Accounts;

/// <summary>
/// Removing an Inspector who left: only an Inspector, only with no open work, audited after success,
/// and the result says whether the account was deleted outright or kept hidden for its history.
/// </summary>
public sealed class RemoveStaffAccountCommandHandlerTests
{
    private const int AdminId = 7;

    private readonly FakeStaffAccountService _accounts = new();
    private readonly FakeAuditService _audit = new();

    private RemoveStaffAccountCommandHandler Handler() =>
        new(new RemoveStaffAccountCommandValidator(), _accounts, _audit);

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task An_inspector_without_open_work_is_removed_and_audited(bool deletedOutright)
    {
        var target = _accounts.Seed(StaffRole.Inspector);
        _accounts.OpenWork = new InspectorOpenWorkDto(0, 0, 2);
        _accounts.RemoveDeletesOutright = deletedOutright;

        var result = await Handler().HandleAsync(new RemoveStaffAccountCommand(target.Id, AdminId), CancellationToken.None);

        Assert.Equal(deletedOutright, result.Deleted);
        Assert.Contains(nameof(FakeStaffAccountService.RemoveInspectorAsync), _accounts.Calls);
        var call = Assert.Single(_audit.Calls);
        Assert.Equal(AuditAction.UserAccountRemoved, call.Action);
        Assert.Equal(target.Id, call.EntityId);
        Assert.Equal(AdminId, call.PerformedByUserId);
    }

    [Theory]
    [InlineData(1, 0)]
    [InlineData(0, 1)]
    public async Task An_inspector_with_open_leads_or_site_visits_is_refused(int openLeads, int openInspections)
    {
        var target = _accounts.Seed(StaffRole.Inspector);
        _accounts.OpenWork = new InspectorOpenWorkDto(openLeads, openInspections, 0);

        var exception = await Assert.ThrowsAsync<ConflictException>(() =>
            Handler().HandleAsync(new RemoveStaffAccountCommand(target.Id, AdminId), CancellationToken.None));

        Assert.Equal(RemoveStaffAccountCommandHandler.OpenWorkMessage, exception.Message);
        Assert.DoesNotContain(nameof(FakeStaffAccountService.RemoveInspectorAsync), _accounts.Calls);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task An_admin_account_is_refused()
    {
        var admin = _accounts.Seed(StaffRole.Admin);

        await Assert.ThrowsAsync<ConflictException>(() =>
            Handler().HandleAsync(new RemoveStaffAccountCommand(admin.Id, AdminId), CancellationToken.None));

        Assert.DoesNotContain(nameof(FakeStaffAccountService.RemoveInspectorAsync), _accounts.Calls);
        Assert.Empty(_audit.Calls);
    }

    [Fact]
    public async Task An_unknown_account_is_404()
    {
        await Assert.ThrowsAsync<NotFoundException>(() =>
            Handler().HandleAsync(new RemoveStaffAccountCommand(999, AdminId), CancellationToken.None));

        Assert.Empty(_audit.Calls);
    }
}
