using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Leads.Dtos;

namespace RenoTrack.Application.Leads.Commands.DisqualifyLead;

/// <summary>
/// Disqualifies a Lead (BR-16, D120). Admin <c>F</c>, so no ownership check (CLAUDE.md §16), and no
/// notification: none is documented.
/// </summary>
/// <remarks>
/// <b>The <c>ExpectedStatus</c> comparison is a recorded exception to CLAUDE.md §6</b>, on
/// <c>AngebotFreshness</c>' footing: it asks whether the <i>request</i> is fresh, not whether the
/// transition is legal, which <c>Lead.Disqualify</c> decides alone. It closes the gap between two
/// requests; the concurrency token on <c>Leads.Status</c> closes the gap between this read and the
/// commit. Neither is enough without the other.
/// </remarks>
public sealed class DisqualifyLeadCommandHandler(
    IValidator<DisqualifyLeadCommand> validator,
    ILeadRepository leadRepository,
    TimeProvider timeProvider,
    IUnitOfWork unitOfWork,
    IAuditService auditService) : ICommandHandler<DisqualifyLeadCommand, LeadDto>
{
    /// <summary>Names no id (the endpoint's 404 follows D117's id-free convention).</summary>
    public const string LeadNotFoundMessage = "The Lead was not found.";

    public async Task<LeadDto> HandleAsync(DisqualifyLeadCommand command, CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var lead = await leadRepository.GetByIdAsync(command.LeadId, cancellationToken)
            ?? throw new NotFoundException(LeadNotFoundMessage);

        var previousStatus = lead.Status;
        if (previousStatus != command.ExpectedStatus)
        {
            throw new ConflictException(ConflictException.ConcurrentChangeMessage);
        }

        lead.Disqualify(command.Reason, timeProvider.GetUtcNow().UtcDateTime);

        await unitOfWork.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            entityType: nameof(Domain.Entities.Lead),
            entityId: lead.Id,
            action: AuditAction.LeadDisqualified,
            performedByUserId: command.DisqualifiedByAdminId,
            details: $"From={previousStatus}; Reason={command.Reason}",
            cancellationToken);

        return lead.ToDto();
    }
}
