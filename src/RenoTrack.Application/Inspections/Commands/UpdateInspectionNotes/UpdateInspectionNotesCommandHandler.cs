using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Inspections.Dtos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Inspections.Commands.UpdateInspectionNotes;

/// <summary>
/// Sequence Diagram §3 Step B. Reads the Lead only for BR-16's guard — no status
/// transition results from updating notes. No AuditLog entry, same reasoning as
/// UploadInspectionPhotoCommand (operational activity, not a workflow transition).
/// </summary>
public sealed class UpdateInspectionNotesCommandHandler(
    IValidator<UpdateInspectionNotesCommand> validator,
    IInspectionRepository inspectionRepository,
    ILeadRepository leadRepository,
    IUnitOfWork unitOfWork,
    IOwnershipValidator ownershipValidator) : ICommandHandler<UpdateInspectionNotesCommand, InspectionDto>
{
    public async Task<InspectionDto> HandleAsync(UpdateInspectionNotesCommand command, CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var inspection = await inspectionRepository.GetByIdAsync(command.InspectionId, cancellationToken)
            ?? throw new NotFoundException(nameof(Inspection), command.InspectionId);

        ownershipValidator.EnsureInspectionOwnership(inspection, command.UpdatedByInspectorId);

        var lead = await leadRepository.GetByIdAsync(inspection.LeadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), inspection.LeadId);

        lead.EnsureInspectionWorkAllowed(); // BR-16
        leadRepository.RefuseCommitIfStatusChanged(lead); // BR-16, until the commit

        inspection.UpdateNotes(command.Notes); // BR-10 self-guard

        await unitOfWork.SaveChangesAsync(cancellationToken);

        return inspection.ToDto();
    }
}
