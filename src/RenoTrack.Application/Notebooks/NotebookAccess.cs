using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Notebooks;

/// <summary>
/// Who may open a Lead's notebook: whoever may open the Lead (PermissionMatrix.md §2 — Admin <c>F</c>,
/// Inspector <c>S</c>). One place, because every notebook use case starts with this question.
/// </summary>
public sealed class NotebookAccess(ILeadRepository leadRepository, IOwnershipValidator ownershipValidator)
{
    /// <param name="requestingInspectorId">Null only for an Admin, established by the controller (D88).</param>
    public async Task EnsureAsync(int leadId, int? requestingInspectorId, CancellationToken cancellationToken)
    {
        var lead = await leadRepository.GetByIdAsync(leadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), leadId);

        if (requestingInspectorId is { } inspectorId)
        {
            ownershipValidator.EnsureLeadOwnership(lead, inspectorId);
        }
    }
}
