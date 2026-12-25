using FluentValidation;
using RenoTrack.Application.Angebote.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Angebote.Commands.UpdateAngebotSection;

/// <summary>
/// Returns the Angebot summary like the other section and item edits, although renaming and moving
/// change no money. Owning Inspector or any Admin (D115);
/// audited only when an Admin edits.
/// </summary>
public sealed class UpdateAngebotSectionCommandHandler(
    IValidator<UpdateAngebotSectionCommand> validator,
    IAngebotRepository angebotRepository,
    IOwnershipValidator ownershipValidator,
    IUnitOfWork unitOfWork,
    IAuditService auditService) : ICommandHandler<UpdateAngebotSectionCommand, AngebotSummaryDto>
{
    public async Task<AngebotSummaryDto> HandleAsync(
        UpdateAngebotSectionCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var angebot = await angebotRepository.GetByIdAsync(command.AngebotId, cancellationToken)
            ?? throw new NotFoundException(nameof(Angebot), command.AngebotId);

        if (command.RequestingInspectorId is { } inspectorId)
        {
            ownershipValidator.EnsureAngebotOwnership(angebot, inspectorId);
        }

        AngebotFreshness.EnsureExpectedVersion(angebot, command.ExpectedVersion);

        // Resolved from the already-loaded aggregate, then passed by reference — the Domain method
        // takes the instance, not an id (Architecture.md §6, and the aggregate re-verifies it).
        var section = angebot.Sections.SingleOrDefault(s => s.Id == command.SectionId)
            ?? throw new NotFoundException(nameof(AngebotSection), command.SectionId);

        angebot.UpdateSection(section, command.Title, command.Position);

        await unitOfWork.SaveChangesAsync(cancellationToken);

        if (command.RequestingInspectorId is null)
        {
            await auditService.LogAsync(
                entityType: nameof(Angebot),
                entityId: angebot.Id,
                action: AuditAction.AngebotEditedByAdmin,
                performedByUserId: command.PerformedByUserId,
                details: AngebotAdminEditAudit.Details(AngebotEditOperation.SectionUpdated, command.SectionId),
                cancellationToken);
        }

        return angebot.ToSummaryDto();
    }
}
