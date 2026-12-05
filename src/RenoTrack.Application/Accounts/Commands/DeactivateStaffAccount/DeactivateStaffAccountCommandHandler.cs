using FluentValidation;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Accounts.Commands.DeactivateStaffAccount;

public sealed class DeactivateStaffAccountCommandHandler(
    IValidator<DeactivateStaffAccountCommand> validator,
    IStaffAccountService accounts,
    IAuditService auditService) : ICommandHandler<DeactivateStaffAccountCommand, StaffAccountDto>
{
    public async Task<StaffAccountDto> HandleAsync(
        DeactivateStaffAccountCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var account = await StaffAccountRules.LoadManageableInspectorAsync(accounts, command.UserId, cancellationToken);

        // 409 rather than an idempotent 200: a transition from the wrong state is a refusal in this
        // codebase, and a silent success would hide that another Admin had already acted (D117).
        if (!account.IsActive)
        {
            throw new ConflictException(StaffAccountRules.AlreadyInactiveMessage);
        }

        await accounts.DeactivateAsync(account.Id, cancellationToken);

        await auditService.LogAsync(
            entityType: StaffAuditing.EntityType,
            entityId: account.Id,
            action: AuditAction.UserAccountDeactivated,
            performedByUserId: command.PerformedByAdminId,
            details: null,
            cancellationToken);

        return await accounts.FindAsync(account.Id, cancellationToken)
            ?? throw new NotFoundException(StaffAccountRules.AccountNotFoundMessage);
    }
}
