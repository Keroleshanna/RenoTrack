using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Tests.Fakes;

/// <summary>
/// In-memory <see cref="IStaffAccountService"/> (D117): a dictionary of accounts, a record of every
/// write call, and switches to make the next write fail the way Identity would.
/// </summary>
public sealed class FakeStaffAccountService : IStaffAccountService
{
    private readonly Dictionary<int, StaffAccountDto> _accounts = new();
    private int _nextId = 100;

    public List<string> Calls { get; } = [];

    /// <summary>Every password any write received, so a test can prove where passwords went — and did not go.</summary>
    public List<string> PasswordsReceived { get; } = [];

    public List<int> RevokedSessionsFor { get; } = [];

    public StaffAccountWriteResult? NextWriteResult { get; set; }

    public InspectorOpenWorkDto OpenWork { get; set; } = new(2, 1, 3);

    /// <summary>What <see cref="RemoveInspectorAsync"/> reports: deleted outright (true) or kept hidden (false).</summary>
    public bool RemoveDeletesOutright { get; set; } = true;

    public StaffAccountDto Seed(StaffRole role, bool isActive = true, bool mustChangePassword = false, string? email = null)
    {
        var id = _nextId++;
        var account = new StaffAccountDto(
            id,
            $"Person {id}",
            email ?? $"person{id}@renotrack.test",
            role,
            isActive,
            mustChangePassword,
            new DateTime(2026, 11, 1, 9, 0, 0, DateTimeKind.Utc));
        _accounts[id] = account;
        return account;
    }

    public StaffAccountDto Get(int id) => _accounts[id];

    public Task<IReadOnlyList<StaffAccountDto>> GetAllAsync(CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<StaffAccountDto>>(_accounts.Values.OrderBy(a => a.Id).ToList());

    public Task<StaffAccountDto?> FindAsync(int userId, CancellationToken cancellationToken) =>
        Task.FromResult(_accounts.GetValueOrDefault(userId));

    public Task<StaffAccountWriteResult> CreateInspectorAccountAsync(
        string name,
        string email,
        string temporaryPassword,
        CancellationToken cancellationToken)
    {
        Calls.Add(nameof(CreateInspectorAccountAsync));
        PasswordsReceived.Add(temporaryPassword);

        if (TakeNextResult() is { } forced)
        {
            return Task.FromResult(forced);
        }

        var id = _nextId++;
        var account = new StaffAccountDto(id, name, email, StaffRole.Inspector, true, true, DateTime.UtcNow);
        _accounts[id] = account;
        return Task.FromResult(StaffAccountWriteResult.Success(account));
    }

    public Task DeactivateAsync(int userId, CancellationToken cancellationToken)
    {
        Calls.Add(nameof(DeactivateAsync));
        _accounts[userId] = _accounts[userId] with { IsActive = false };
        RevokedSessionsFor.Add(userId);
        return Task.CompletedTask;
    }

    public Task<bool> RemoveInspectorAsync(int userId, CancellationToken cancellationToken)
    {
        Calls.Add(nameof(RemoveInspectorAsync));
        _accounts.Remove(userId);
        RevokedSessionsFor.Add(userId);
        return Task.FromResult(RemoveDeletesOutright);
    }

    public Task ReactivateAsync(int userId, CancellationToken cancellationToken)
    {
        Calls.Add(nameof(ReactivateAsync));
        _accounts[userId] = _accounts[userId] with { IsActive = true };
        return Task.CompletedTask;
    }

    public Task<StaffAccountWriteResult> ResetPasswordAsync(int userId, string temporaryPassword, CancellationToken cancellationToken)
    {
        Calls.Add(nameof(ResetPasswordAsync));
        PasswordsReceived.Add(temporaryPassword);

        if (TakeNextResult() is { } forced)
        {
            return Task.FromResult(forced);
        }

        _accounts[userId] = _accounts[userId] with { MustChangePassword = true };
        RevokedSessionsFor.Add(userId);
        return Task.FromResult(StaffAccountWriteResult.Success(_accounts[userId]));
    }

    public Task<StaffAccountWriteResult> ChangeOwnPasswordAsync(
        int userId,
        string currentPassword,
        string newPassword,
        CancellationToken cancellationToken)
    {
        Calls.Add(nameof(ChangeOwnPasswordAsync));
        PasswordsReceived.Add(currentPassword);
        PasswordsReceived.Add(newPassword);

        if (TakeNextResult() is { } forced)
        {
            return Task.FromResult(forced);
        }

        _accounts[userId] = _accounts[userId] with { MustChangePassword = false };
        RevokedSessionsFor.Add(userId);
        return Task.FromResult(StaffAccountWriteResult.Success(_accounts[userId]));
    }

    public Task<InspectorOpenWorkDto> GetOpenWorkAsync(int inspectorId, CancellationToken cancellationToken)
    {
        Calls.Add(nameof(GetOpenWorkAsync));
        return Task.FromResult(OpenWork);
    }

    private StaffAccountWriteResult? TakeNextResult()
    {
        var result = NextWriteResult;
        NextWriteResult = null;
        return result;
    }
}
