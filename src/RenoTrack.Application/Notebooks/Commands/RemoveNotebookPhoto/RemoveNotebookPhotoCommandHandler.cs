using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Application.Notebooks.Dtos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Notebooks.Commands.RemoveNotebookPhoto;

public sealed class RemoveNotebookPhotoCommandHandler(
    IValidator<RemoveNotebookPhotoCommand> validator,
    NotebookAccess access,
    ILeadNotebookRepository notebookRepository,
    IUnitOfWork unitOfWork,
    PhotoWriter photoWriter) : ICommandHandler<RemoveNotebookPhotoCommand, LeadNotebookDto>
{
    public async Task<LeadNotebookDto> HandleAsync(
        RemoveNotebookPhotoCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);
        await access.EnsureAsync(command.LeadId, command.RequestingInspectorId, cancellationToken);

        var notebook = await notebookRepository.GetByLeadIdAsync(command.LeadId, cancellationToken);
        var photo = notebook?.Photos.SingleOrDefault(p => p.Id == command.PhotoId)
            ?? throw new NotFoundException(nameof(NotebookPhoto), command.PhotoId);

        notebook!.RemovePhoto(photo);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        // Only after the row is gone: the reverse could leave a row whose picture no longer exists.
        await photoWriter.RemoveAsync(photo.FileUrl);
        await photoWriter.RemoveAsync(StoredPhotoReader.ThumbnailUrlOf(photo.FileUrl));

        return notebook.ToDto();
    }
}
