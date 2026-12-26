using Microsoft.EntityFrameworkCore;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <summary>EF Core implementation of <see cref="INewsFeed"/>.</summary>
public sealed class NewsFeed(RenoTrackDbContext dbContext, TimeProvider timeProvider) : INewsFeed
{
    private const int MaxItems = 20;

    /// <summary>What an account that has never looked is shown as new, instead of the company's whole past.</summary>
    private static readonly TimeSpan FirstLook = TimeSpan.FromDays(30);

    public async Task<NewsDto> GetAsync(int userId, CancellationToken cancellationToken)
    {
        var now = timeProvider.GetUtcNow().UtcDateTime;
        var seenAt = await dbContext.Users
            .Where(user => user.Id == userId)
            .Select(user => user.NewsSeenAt)
            .SingleOrDefaultAsync(cancellationToken) ?? now - FirstLook;

        // Only what came in by itself: a Lead somebody typed in is no news to the office. One that was
        // discarded, spam mostly, is not either.
        var leads = dbContext.Leads.AsNoTracking()
            .Where(lead => lead.Source == LeadSource.Website && lead.Status != LeadStatus.Disqualified && lead.CreatedAt <= now);
        var accepted = dbContext.Angebote.AsNoTracking()
            .Where(angebot => angebot.Status == AngebotStatus.CustomerApproved && angebot.DecisionAt != null && angebot.DecisionAt <= now);

        var unseenLeads = await leads.CountAsync(lead => lead.CreatedAt > seenAt, cancellationToken);
        var unseenAcceptances = await accepted.CountAsync(angebot => angebot.DecisionAt > seenAt, cancellationToken);

        var latestLeads = await leads
            .OrderByDescending(lead => lead.CreatedAt).ThenByDescending(lead => lead.Id)
            .Take(MaxItems)
            .Select(lead => new NewsItemDto(NewsKind.NewLead, lead.Id, lead.Name, null, lead.CreatedAt, lead.CreatedAt > seenAt))
            .ToListAsync(cancellationToken);
        var latestAccepted = await accepted
            .OrderByDescending(angebot => angebot.DecisionAt).ThenByDescending(angebot => angebot.Id)
            .Take(MaxItems)
            .Join(
                dbContext.Leads,
                angebot => angebot.LeadId,
                lead => lead.Id,
                (angebot, lead) => new NewsItemDto(
                    NewsKind.AngebotAccepted, angebot.Id, lead.Name, angebot.AngebotNumber, angebot.DecisionAt!.Value, angebot.DecisionAt > seenAt))
            .ToListAsync(cancellationToken);

        return new NewsDto(
            now,
            unseenLeads + unseenAcceptances,
            unseenLeads,
            unseenAcceptances,
            [.. latestLeads.Concat(latestAccepted).OrderByDescending(item => item.OccurredAt).Take(MaxItems)]);
    }

    public async Task MarkSeenAsync(int userId, DateTime seenThrough, CancellationToken cancellationToken)
    {
        var now = timeProvider.GetUtcNow().UtcDateTime;
        var through = seenThrough.ToUniversalTime() is var utc && utc < now ? utc : now;

        await dbContext.Users
            .Where(user => user.Id == userId && (user.NewsSeenAt == null || user.NewsSeenAt < through))
            .ExecuteUpdateAsync(update => update.SetProperty(user => user.NewsSeenAt, through), cancellationToken);
    }
}
