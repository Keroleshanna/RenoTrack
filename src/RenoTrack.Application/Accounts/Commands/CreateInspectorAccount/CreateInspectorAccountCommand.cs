using FluentValidation;

namespace RenoTrack.Application.Accounts.Commands.CreateInspectorAccount;

/// <summary>
/// An Admin creates an Inspector account with a temporary password the Inspector must change at
/// first login (D117, <c>PermissionMatrix.md</c> §8 "Create/deactivate Inspector accounts — Admin F").
/// </summary>
/// <remarks>
/// <b>There is no role parameter.</b> The role is fixed to Inspector by this command's very name;
/// a request can never choose it (D64's lesson: whatever chooses the role can mint an Admin).
/// </remarks>
public sealed record CreateInspectorAccountCommand(
    string Name,
    string Email,
    string TemporaryPassword,
    int PerformedByAdminId);

/// <summary>
/// Shape only (CLAUDE.md §5). The password policy is Identity's and is reported from there; this
/// validator deliberately places no length rule on the password, so no rule's message could ever
/// echo anything about it.
/// </summary>
public sealed class CreateInspectorAccountCommandValidator : AbstractValidator<CreateInspectorAccountCommand>
{
    public CreateInspectorAccountCommandValidator()
    {
        RuleFor(c => c.Name).NotEmpty().MaximumLength(StaffAccountRules.MaxNameLength);
        RuleFor(c => c.Email).NotEmpty().EmailAddress().MaximumLength(StaffAccountRules.MaxEmailLength);
        RuleFor(c => c.TemporaryPassword).NotEmpty();
        RuleFor(c => c.PerformedByAdminId).GreaterThan(0);
    }
}
