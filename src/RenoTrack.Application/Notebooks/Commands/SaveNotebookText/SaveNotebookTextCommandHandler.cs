using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Notebooks.Dtos;

namespace RenoTrack.Application.Notebooks.Commands.SaveNotebookText;

public sealed class SaveNotebookTextCommandHandler(
    IValidator<SaveNotebookTextCommand> validator,
    NotebookAccess access,
    ILeadNotebookRepository notebookRepository,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider) : ICommandHandler<SaveNotebookTextCommand, LeadNotebookDto>
{
    public async Task<LeadNotebookDto> HandleAsync(
        SaveNotebookTextCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);
        await access.EnsureAsync(command.LeadId, command.RequestingInspectorId, cancellationToken);

        var notebook = await notebookRepository.GetOrCreateAsync(command.LeadId, cancellationToken);

        // Freshness of the request, not a business rule: D115's recorded exception to CLAUDE.md §6.
        if (notebook.Version != command.ExpectedVersion)
        {
            throw new ConflictException(ConflictException.ConcurrentChangeMessage);
        }

        notebook.Write(command.Text, timeProvider.GetUtcNow().UtcDateTime);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return notebook.ToDto();
    }
}
