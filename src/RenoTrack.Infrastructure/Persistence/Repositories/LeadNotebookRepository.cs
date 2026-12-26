using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Infrastructure.Persistence.Repositories;

public sealed class LeadNotebookRepository(RenoTrackDbContext dbContext) : ILeadNotebookRepository
{
    public async Task<LeadNotebook?> GetByLeadIdAsync(int leadId, CancellationToken cancellationToken) =>
        await dbContext.LeadNotebooks
            .Include(n => n.Photos)
            .FirstOrDefaultAsync(n => n.LeadId == leadId, cancellationToken);

    public async Task<LeadNotebook> GetOrCreateAsync(int leadId, CancellationToken cancellationToken)
    {
        if (await GetByLeadIdAsync(leadId, cancellationToken) is { } existing)
        {
            return existing;
        }

        var created = dbContext.LeadNotebooks.Add(LeadNotebook.Create(leadId));

        try
        {
            await dbContext.SaveChangesAsync(cancellationToken);
            return created.Entity;
        }
        catch (DbUpdateException exception) when (exception.InnerException is SqlException { Number: 2601 or 2627 })
        {
            // Another request created it in between. Forget ours, or the next save would insert it again.
            created.State = EntityState.Detached;
        }

        return await GetByLeadIdAsync(leadId, cancellationToken)
            ?? throw new InvalidOperationException("The notebook exists but could not be read.");
    }
}
