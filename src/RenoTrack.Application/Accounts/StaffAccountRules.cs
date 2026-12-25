using FluentValidation;
using FluentValidation.Results;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Accounts;

/// <summary>
/// The account-management refusals (D117), shared by every handler so the contract cannot drift:
/// 404 for an unknown account, then 409 for a target that is not a manageable Inspector, then 409
/// for a target already in the requested state. Every message is fixed and names no id, email or role
/// internal — the Dashboard maps the status code, never this text (CLAUDE.md §23).
/// </summary>
/// <remarks>
/// These checks live in Application, not in Identity's store or in a controller: they are business
/// rules about which accounts an Admin may act on (D62's "a database FK is not a business rule").
/// There is no Domain aggregate to defer to — user accounts are Infrastructure-only (D53) — so the
/// handler is the rule's owner, recorded in D117.
/// </remarks>
public static class StaffAccountRules
{
    /// <summary>Mirrors <c>ApplicationUser.MaxNameLength</c>; a test pins the two together.</summary>
    public const int MaxNameLength = 200;

    /// <summary>Identity's own <c>AspNetUsers.Email</c> column length.</summary>
    public const int MaxEmailLength = 256;

    public const string AccountNotFoundMessage = "The user account was not found.";
    public const string OnlyInspectorsMessage = "Only Inspector accounts can be managed here.";
    public const string AlreadyInactiveMessage = "The account is already inactive.";
    public const string AlreadyActiveMessage = "The account is already active.";
    public const string ReactivateFirstMessage = "Reactivate the account first.";
    public const string DuplicateEmailMessage = "An account with this email already exists.";
    public const string OwnAccountInactiveMessage = "The account is inactive.";

    public static async Task<StaffAccountDto> LoadManageableInspectorAsync(
        IStaffAccountService accounts,
        int userId,
        CancellationToken cancellationToken)
    {
        var account = await accounts.FindAsync(userId, cancellationToken)
            ?? throw new NotFoundException(AccountNotFoundMessage);

        // An Admin target — including the caller, who is an Admin — is refused before its state is
        // even considered: Admin accounts are managed only by the provisioning tool.
        if (account.Role != StaffRole.Inspector)
        {
            throw new ConflictException(OnlyInspectorsMessage);
        }

        return account;
    }

    /// <summary>
    /// Turns a failed write into the API's field-keyed 400 (or the duplicate-email 409). Each failure
    /// carries the Identity error <i>code</i> as its message: no password, no attempted value, and no
    /// Identity prose that could one day include one.
    /// </summary>
    public static void ThrowIfFailed(StaffAccountWriteResult result)
    {
        if (result.DuplicateEmail)
        {
            throw new ConflictException(DuplicateEmailMessage, ConflictReason.AccountEmailInUse);
        }

        if (result.Errors.Count > 0)
        {
            throw new ValidationException(
                result.Errors.Select(error => new ValidationFailure(error.Field, error.Code) { ErrorCode = error.Code }));
        }

        // A defect, not a refusal: UnreachableException derives from Exception directly, so it reaches
        // D59's 500 arm — an InvalidOperationException would be mis-reported as a 409.
        if (result.Account is null)
        {
            throw new System.Diagnostics.UnreachableException("An account write reported neither success nor a failure.");
        }
    }
}
