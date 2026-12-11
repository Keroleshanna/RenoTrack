using FluentValidation;
using RenoTrack.Application.Angebote.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Angebote.Commands.MarkAngebotSent;

public sealed class MarkAngebotSentCommandHandler(
    IValidator<MarkAngebotSentCommand> validator,
    IAngebotRepository angebotRepository,
    ILeadRepository leadRepository,
    IUnitOfWork unitOfWork,
    IAuditService auditService) : ICommandHandler<MarkAngebotSentCommand, AngebotDto>
{
    public async Task<AngebotDto> HandleAsync(MarkAngebotSentCommand command, CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var angebot = await angebotRepository.GetByIdAsync(command.AngebotId, cancellationToken)
            ?? throw new NotFoundException(nameof(Angebot), command.AngebotId);

        var lead = await leadRepository.GetByIdAsync(angebot.LeadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), angebot.LeadId);

        // The Domain guards are the same as for a send through RenoTrack: ApprovedInternally only,
        // and the Lead must still be AngebotInProgress (409 otherwise, D59).
        angebot.Send();
        lead.MarkAngebotSent();

        await unitOfWork.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            entityType: nameof(Lead),
            entityId: lead.Id,
            action: AuditAction.AngebotSent,
            performedByUserId: command.MarkedByAdminId,
            details: $"Angebot {angebot.AngebotNumber} marked as sent; it was sent to the customer outside RenoTrack.",
            cancellationToken);

        return angebot.ToDto();
    }
}
