using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Leads.Dtos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Leads.Commands.UpdateLeadNotes;

/// <summary>
/// Replaces a Lead's notes (<b>D143</b>). Admin <c>F</c>, so there is no ownership check
/// (CLAUDE.md §16): the endpoint's role is the whole authorization.
/// </summary>
public sealed class UpdateLeadNotesCommandHandler(
    IValidator<UpdateLeadNotesCommand> validator,
    ILeadRepository leadRepository,
    IUnitOfWork unitOfWork,
    IAuditService auditService) : ICommandHandler<UpdateLeadNotesCommand, LeadDto>
{
    public async Task<LeadDto> HandleAsync(UpdateLeadNotesCommand command, CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var lead = await leadRepository.GetByIdAsync(command.LeadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), command.LeadId);

        lead.UpdateNotes(command.Notes);

        await unitOfWork.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            entityType: nameof(Lead),
            entityId: lead.Id,
            action: AuditAction.LeadNotesUpdated,
            performedByUserId: command.PerformedByUserId,
            details: null,
            cancellationToken);

        return lead.ToDto();
    }
}
