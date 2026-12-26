using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Application.Inspections.Dtos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Inspections.Commands.AddPhotosFromNotebook;

public sealed class AddPhotosFromNotebookCommandHandler(
    IValidator<AddPhotosFromNotebookCommand> validator,
    IInspectionRepository inspectionRepository,
    ILeadRepository leadRepository,
    ILeadNotebookRepository notebookRepository,
    IFileStorage fileStorage,
    PhotoWriter photoWriter,
    IOwnershipValidator ownershipValidator)
    : ICommandHandler<AddPhotosFromNotebookCommand, IReadOnlyList<PhotoDto>>
{
    public async Task<IReadOnlyList<PhotoDto>> HandleAsync(
        AddPhotosFromNotebookCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var inspection = await inspectionRepository.GetByIdAsync(command.InspectionId, cancellationToken)
            ?? throw new NotFoundException(nameof(Inspection), command.InspectionId);

        ownershipValidator.EnsureInspectionOwnership(inspection, command.AddedByInspectorId);

        var lead = await leadRepository.GetByIdAsync(inspection.LeadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), inspection.LeadId);

        // The notebook has its own scope, the Lead's Inspector. A visit can belong to someone else.
        ownershipValidator.EnsureLeadOwnership(lead, command.AddedByInspectorId);

        lead.EnsureInspectionWorkAllowed(); // BR-16, before any file is written
        leadRepository.RefuseCommitIfStatusChanged(lead);

        var notebook = await notebookRepository.GetByLeadIdAsync(lead.Id, cancellationToken);

        var copies = new List<(string FileUrl, Func<CancellationToken, Task<Stream>> Open)>();
        var added = new List<InspectionPhoto>();

        foreach (var id in command.NotebookPhotoIds)
        {
            var source = notebook?.Photos.SingleOrDefault(p => p.Id == id)
                ?? throw new NotFoundException(nameof(NotebookPhoto), id);

            var fileUrl = $"inspections/{inspection.Id}/{Guid.NewGuid()}{Path.GetExtension(source.FileUrl)}";
            added.Add(inspection.AddPhoto(fileUrl, source.Caption)); // BR-10
            copies.Add((fileUrl, ct => fileStorage.OpenReadAsync(source.FileUrl, ct)));
        }

        await photoWriter.SaveAsync(copies, cancellationToken);

        return [.. added.Select(photo => photo.ToDto())];
    }
}
