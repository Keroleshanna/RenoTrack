using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Projects;

/// <summary>
/// Whether an Inspector may read one Project: the Lead it grew out of must be assigned to them
/// (PermissionMatrix.md §5, <b>D150</b>).
/// </summary>
/// <remarks>
/// A Project stores no Inspector, and copying one onto it would go stale the day the Admin reassigns the
/// Lead. The same rule as a list is the <c>WHERE</c> clause in <c>IProjectQueries.GetPagedAsync</c>.
/// </remarks>
public sealed class ProjectAccess(
    IProjectQueries projectQueries,
    ILeadRepository leadRepository,
    IOwnershipValidator ownershipValidator)
{
    /// <exception cref="NotFoundException">No such Project.</exception>
    /// <exception cref="ForbiddenException">The Project belongs to another Inspector's Lead.</exception>
    public async Task EnsureReadableByAsync(int projectId, int inspectorId, CancellationToken cancellationToken)
    {
        var leadId = await projectQueries.GetLeadIdAsync(projectId, cancellationToken)
            ?? throw new NotFoundException(nameof(Project), projectId);
        var lead = await leadRepository.GetByIdAsync(leadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), leadId);

        ownershipValidator.EnsureLeadOwnership(lead, inspectorId);
    }
}
