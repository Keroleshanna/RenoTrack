using Microsoft.EntityFrameworkCore;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence.Queries;

namespace RenoTrack.Infrastructure.Tests.Persistence;

/// <summary>
/// <see cref="NewsFeed"/> against real SQL Server (D160). The database is shared with every other test,
/// so each test here lives in a month of its own, far in the future, where nobody else writes.
/// </summary>
[Collection("Infrastructure Database")]
public sealed class NewsFeedTests(RenoTrackDbContextFixture fixture)
{
    private static int _year = 2100;

    private readonly DateTime _now = new(Interlocked.Increment(ref _year), 6, 15, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public async Task Counts_enquiries_from_the_website_and_accepted_quotes_and_nothing_else()
    {
        var userId = await UserAsync();
        var website = await LeadAsync(LeadSource.Website, _now.AddHours(-3));
        await LeadAsync(LeadSource.Phone, _now.AddHours(-3));
        await LeadAsync(LeadSource.Website, _now.AddHours(-3), LeadStatus.Disqualified);
        var accepted = await AngebotAsync(website, userId, AngebotStatus.CustomerApproved, _now.AddHours(-1));
        await AngebotAsync(website, userId, AngebotStatus.CustomerRejected, _now.AddHours(-1));

        var news = await GetAsync(userId);

        Assert.Equal((2, 1, 1), (news.Unseen, news.UnseenLeads, news.UnseenAcceptances));
        Assert.Equal(
            [(NewsKind.AngebotAccepted, accepted.Id, accepted.AngebotNumber), (NewsKind.NewLead, website.Id, null)],
            news.Items.Where(item => item.IsNew).Select(item => (item.Kind, item.EntityId, item.Reference)));
        Assert.All(news.Items.Where(item => item.IsNew), item => Assert.Equal(website.Name, item.CustomerName));
    }

    [Fact]
    public async Task What_was_shown_is_seen_and_what_came_in_meanwhile_is_not()
    {
        var userId = await UserAsync();
        var colleague = await UserAsync();
        var shown = await LeadAsync(LeadSource.Website, _now.AddMinutes(-10));

        await MarkSeenAsync(userId, _now.AddMinutes(-5));
        var later = await LeadAsync(LeadSource.Website, _now.AddMinutes(-1));

        var news = await GetAsync(userId);
        Assert.Equal(1, news.Unseen);
        Assert.False(news.Items.Single(item => item.EntityId == shown.Id && item.Kind == NewsKind.NewLead).IsNew);
        Assert.True(news.Items.Single(item => item.EntityId == later.Id && item.Kind == NewsKind.NewLead).IsNew);

        // Seen by one person is not seen by the other.
        Assert.Equal(2, (await GetAsync(colleague)).Unseen);
    }

    [Fact]
    public async Task Seen_never_goes_back_and_never_reaches_into_the_future()
    {
        var userId = await UserAsync();
        await MarkSeenAsync(userId, _now.AddYears(50));
        await MarkSeenAsync(userId, _now.AddDays(-20));

        await using var context = fixture.CreateContext();
        Assert.Equal(_now, (await context.Users.AsNoTracking().SingleAsync(user => user.Id == userId)).NewsSeenAt);
    }

    [Fact]
    public async Task An_account_that_never_looked_is_not_shown_the_whole_past_as_new()
    {
        var userId = await UserAsync();
        await LeadAsync(LeadSource.Website, _now.AddDays(-31));
        await LeadAsync(LeadSource.Website, _now.AddDays(-29));

        Assert.Equal(1, (await GetAsync(userId)).Unseen);
    }

    private async Task<NewsDto> GetAsync(int userId)
    {
        await using var context = fixture.CreateContext();
        return await new NewsFeed(context, new FixedClock(_now)).GetAsync(userId, CancellationToken.None);
    }

    private async Task MarkSeenAsync(int userId, DateTime through)
    {
        await using var context = fixture.CreateContext();
        await new NewsFeed(context, new FixedClock(_now)).MarkSeenAsync(userId, through, CancellationToken.None);
    }

    private async Task<int> UserAsync()
    {
        await using var context = fixture.CreateContext();
        var user = new ApplicationUser { Name = "News reader" };
        context.Users.Add(user);
        await context.SaveChangesAsync();
        return user.Id;
    }

    private async Task<Lead> LeadAsync(LeadSource source, DateTime createdAt, LeadStatus status = LeadStatus.New)
    {
        await using var context = fixture.CreateContext();
        var lead = Lead.Create("Familie Neu", "0221 1", "neu@example.test", source);
        context.Leads.Add(lead);
        await context.SaveChangesAsync();
        await context.Leads.Where(l => l.Id == lead.Id).ExecuteUpdateAsync(
            update => update.SetProperty(l => l.CreatedAt, createdAt).SetProperty(l => l.Status, status));
        return lead;
    }

    private async Task<Angebot> AngebotAsync(Lead lead, int inspectorId, AngebotStatus status, DateTime decidedAt)
    {
        await using var context = fixture.CreateContext();
        var angebot = Angebot.Create(lead.Id, null, $"ANG-{Guid.NewGuid():N}"[..18], inspectorId);
        context.Angebote.Add(angebot);
        await context.SaveChangesAsync();
        await context.Angebote.Where(a => a.Id == angebot.Id).ExecuteUpdateAsync(
            update => update.SetProperty(a => a.Status, status).SetProperty(a => a.DecisionAt, decidedAt));
        return angebot;
    }

    private sealed class FixedClock(DateTime now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(now);
    }
}
