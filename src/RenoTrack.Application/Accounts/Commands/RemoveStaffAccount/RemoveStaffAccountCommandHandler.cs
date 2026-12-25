using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Accounts.Commands.RemoveStaffAccount;

/// <summary>
/// Removes an Inspector from the team. Only an Inspector (never an Admin), and only once nothing is
/// left for them to do: open Leads and unfinished site visits must be handed to someone else first,
/// or they would be left with an owner nobody can see. An Inspector with no work on record is deleted
/// outright; one with history is kept, hidden, so their site visits and Angebote keep their author.
/// </summary>
public sealed class RemoveStaffAccountCommandHandler(
    IValidator<RemoveStaffAccountCommand> validator,
    IStaffAccountService accounts,
    IAuditService auditService) : ICommandHandler<RemoveStaffAccountCommand, RemoveStaffAccountResult>
{
    public const string OpenWorkMessage =
        "The Inspector still has open Leads or site visits. Assign them to someone else first.";

    public async Task<RemoveStaffAccountResult> HandleAsync(
        RemoveStaffAccountCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var account = await StaffAccountRules.LoadManageableInspectorAsync(accounts, command.UserId, cancellationToken);

        var openWork = await accounts.GetOpenWorkAsync(account.Id, cancellationToken);
        if (openWork.OpenLeads > 0 || openWork.OpenInspections > 0)
        {
            throw new ConflictException(OpenWorkMessage, ConflictReason.AccountHasOpenWork);
        }

        var deleted = await accounts.RemoveInspectorAsync(account.Id, cancellationToken);

        await auditService.LogAsync(
            entityType: StaffAuditing.EntityType,
            entityId: account.Id,
            action: AuditAction.UserAccountRemoved,
            performedByUserId: command.PerformedByAdminId,
            details: deleted ? "deleted" : "hidden, kept for its history",
            cancellationToken);

        return new RemoveStaffAccountResult(deleted);
    }
}
