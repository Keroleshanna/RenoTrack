using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Notebooks.Dtos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Notebooks.Queries.GetLeadNotebook;

/// <summary>The notebook of one Lead. One that was never written reads as an empty one, not as missing.</summary>
public sealed record GetLeadNotebookQuery(int LeadId, int? RequestingInspectorId);

public sealed class GetLeadNotebookQueryHandler(
    NotebookAccess access,
    ILeadNotebookRepository notebookRepository) : IQueryHandler<GetLeadNotebookQuery, LeadNotebookDto>
{
    public async Task<LeadNotebookDto> HandleAsync(GetLeadNotebookQuery query, CancellationToken cancellationToken)
    {
        await access.EnsureAsync(query.LeadId, query.RequestingInspectorId, cancellationToken);

        var notebook = await notebookRepository.GetByLeadIdAsync(query.LeadId, cancellationToken)
            ?? LeadNotebook.Create(query.LeadId);

        return notebook.ToDto();
    }
}
