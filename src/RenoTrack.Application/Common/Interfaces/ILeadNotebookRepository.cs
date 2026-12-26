using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Common.Interfaces;

/// <summary>The notebook of a Lead. There is at most one, so it is found by the Lead and not by an id.</summary>
public interface ILeadNotebookRepository
{
    /// <summary>Null when nothing has been noted for this Lead yet.</summary>
    Task<LeadNotebook?> GetByLeadIdAsync(int leadId, CancellationToken cancellationToken);

    /// <summary>
    /// The Lead's notebook, created and stored empty when there is none.
    /// </summary>
    /// <remarks>
    /// Commits the empty notebook by itself. The first note and the first photo of a visit arrive at the
    /// same moment more often than not, and of two requests that both find no notebook the second would
    /// otherwise fail on the unique index and lose what it carried.
    /// </remarks>
    Task<LeadNotebook> GetOrCreateAsync(int leadId, CancellationToken cancellationToken);
}
