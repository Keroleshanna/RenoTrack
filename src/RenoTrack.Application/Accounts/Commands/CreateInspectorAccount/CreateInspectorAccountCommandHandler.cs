using FluentValidation;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Accounts.Commands.CreateInspectorAccount;

public sealed class CreateInspectorAccountCommandHandler(
    IValidator<CreateInspectorAccountCommand> validator,
    IStaffAccountService accounts,
    IAuditService auditService) : ICommandHandler<CreateInspectorAccountCommand, StaffAccountDto>
{
    public async Task<StaffAccountDto> HandleAsync(
        CreateInspectorAccountCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        // Trimmed here rather than in the service: the stored name and email are what the Admin
        // meant, and Identity's uniqueness check must compare the same text it stores.
        var result = await accounts.CreateInspectorAccountAsync(
            command.Name.Trim(),
            command.Email.Trim(),
            command.TemporaryPassword,
            cancellationToken);

        StaffAccountRules.ThrowIfFailed(result);
        var account = result.Account!;

        await auditService.LogAsync(
            entityType: StaffAuditing.EntityType,
            entityId: account.Id,
            action: AuditAction.InspectorAccountCreated,
            performedByUserId: command.PerformedByAdminId,
            details: StaffAuditing.RoleDetails(StaffRole.Inspector),
            cancellationToken);

        return account;
    }
}
