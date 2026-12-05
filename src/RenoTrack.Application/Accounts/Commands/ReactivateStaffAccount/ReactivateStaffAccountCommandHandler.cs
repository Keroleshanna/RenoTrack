using FluentValidation;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Accounts.Commands.ReactivateStaffAccount;

public sealed class ReactivateStaffAccountCommandHandler(
    IValidator<ReactivateStaffAccountCommand> validator,
    IStaffAccountService accounts,
    IAuditService auditService) : ICommandHandler<ReactivateStaffAccountCommand, StaffAccountDto>
{
    public async Task<StaffAccountDto> HandleAsync(
        ReactivateStaffAccountCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var account = await StaffAccountRules.LoadManageableInspectorAsync(accounts, command.UserId, cancellationToken);

        if (account.IsActive)
        {
            throw new ConflictException(StaffAccountRules.AlreadyActiveMessage);
        }

        await accounts.ReactivateAsync(account.Id, cancellationToken);

        await auditService.LogAsync(
            entityType: StaffAuditing.EntityType,
            entityId: account.Id,
            action: AuditAction.UserAccountReactivated,
            performedByUserId: command.PerformedByAdminId,
            details: null,
            cancellationToken);

        return await accounts.FindAsync(account.Id, cancellationToken)
            ?? throw new NotFoundException(StaffAccountRules.AccountNotFoundMessage);
    }
}
