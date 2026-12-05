using FluentValidation;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Accounts.Commands.ChangeOwnPassword;

public sealed class ChangeOwnPasswordCommandHandler(
    IValidator<ChangeOwnPasswordCommand> validator,
    IStaffAccountService accounts,
    IAuditService auditService) : ICommandHandler<ChangeOwnPasswordCommand, StaffAccountDto>
{
    public async Task<StaffAccountDto> HandleAsync(
        ChangeOwnPasswordCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var account = await accounts.FindAsync(command.UserId, cancellationToken)
            ?? throw new NotFoundException(StaffAccountRules.AccountNotFoundMessage);

        // Reachable only inside the access-token tail after a deactivation. Refused, so a deactivated
        // holder cannot set a password and present a "changed" account to whoever reactivates it.
        if (!account.IsActive)
        {
            throw new ConflictException(StaffAccountRules.OwnAccountInactiveMessage);
        }

        var result = await accounts.ChangeOwnPasswordAsync(
            account.Id, command.CurrentPassword, command.NewPassword, cancellationToken);
        StaffAccountRules.ThrowIfFailed(result);

        await auditService.LogAsync(
            entityType: StaffAuditing.EntityType,
            entityId: account.Id,
            action: AuditAction.UserPasswordChanged,
            performedByUserId: account.Id,
            details: null,
            cancellationToken);

        return result.Account!;
    }
}
