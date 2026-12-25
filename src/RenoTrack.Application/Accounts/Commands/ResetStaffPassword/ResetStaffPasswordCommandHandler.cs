using FluentValidation;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Accounts.Commands.ResetStaffPassword;

public sealed class ResetStaffPasswordCommandHandler(
    IValidator<ResetStaffPasswordCommand> validator,
    IStaffAccountService accounts,
    IAuditService auditService) : ICommandHandler<ResetStaffPasswordCommand, StaffAccountDto>
{
    public async Task<StaffAccountDto> HandleAsync(
        ResetStaffPasswordCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var account = await StaffAccountRules.LoadManageableInspectorAsync(accounts, command.UserId, cancellationToken);

        // A reset on an inactive account would hand out a credential nobody can use yet, and would
        // make reactivation an implicit second step. Reactivating first keeps the two decisions
        // separate and both audited.
        if (!account.IsActive)
        {
            throw new ConflictException(StaffAccountRules.ReactivateFirstMessage, ConflictReason.AccountInactive);
        }

        var result = await accounts.ResetPasswordAsync(account.Id, command.TemporaryPassword, cancellationToken);
        StaffAccountRules.ThrowIfFailed(result);

        await auditService.LogAsync(
            entityType: StaffAuditing.EntityType,
            entityId: account.Id,
            action: AuditAction.UserPasswordResetByAdmin,
            performedByUserId: command.PerformedByAdminId,
            details: null,
            cancellationToken);

        return result.Account!;
    }
}
