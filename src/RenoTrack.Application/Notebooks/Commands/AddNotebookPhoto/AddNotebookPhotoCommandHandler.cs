using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Application.Notebooks.Dtos;

namespace RenoTrack.Application.Notebooks.Commands.AddNotebookPhoto;

public sealed class AddNotebookPhotoCommandHandler(
    IValidator<AddNotebookPhotoCommand> validator,
    NotebookAccess access,
    ILeadNotebookRepository notebookRepository,
    PhotoWriter photoWriter,
    TimeProvider timeProvider) : ICommandHandler<AddNotebookPhotoCommand, NotebookPhotoDto>
{
    public async Task<NotebookPhotoDto> HandleAsync(
        AddNotebookPhotoCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);
        await access.EnsureAsync(command.LeadId, command.RequestingInspectorId, cancellationToken);

        var notebook = await notebookRepository.GetOrCreateAsync(command.LeadId, cancellationToken);

        var fileUrl = $"notebooks/{command.LeadId}/{Guid.NewGuid()}{PhotoContent.ExtensionOf(command.FileContent)}";
        var photo = notebook.AddPhoto(fileUrl, command.Caption, timeProvider.GetUtcNow().UtcDateTime);

        await photoWriter.SaveAsync([(fileUrl, _ => Task.FromResult(command.FileContent))], cancellationToken);

        return photo.ToDto();
    }
}
