using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.Persistence.Repositories;

namespace RenoTrack.Infrastructure.Tests.Persistence;

[Collection("Infrastructure Database")]
public sealed class LeadNotebookRepositoryTests(RenoTrackDbContextFixture fixture)
{
    private static readonly DateTime At = new(2026, 12, 26, 9, 0, 0, DateTimeKind.Utc);

    private async Task<int> SeedLeadAsync()
    {
        var lead = Lead.Create("Jane Doe", "0176 1234567", "jane@example.com", LeadSource.Phone);
        await using var context = fixture.CreateContext();
        context.Leads.Add(lead);
        await context.SaveChangesAsync();
        return lead.Id;
    }

    [Fact]
    public async Task Text_and_photos_survive_a_round_trip_and_a_photo_can_be_removed()
    {
        var leadId = await SeedLeadAsync();
        await using (var context = fixture.CreateContext())
        {
            var notebook = await new LeadNotebookRepository(context).GetOrCreateAsync(leadId, default);
            notebook.Write(new string('ä', LeadNotebook.MaxTextLength), At);
            notebook.AddPhoto("notebooks/1/a.jpg", "Bad", At);
            notebook.AddPhoto("notebooks/1/b.jpg", null, At);
            await context.SaveChangesAsync();
        }

        await using (var context = fixture.CreateContext())
        {
            var notebook = (await new LeadNotebookRepository(context).GetByLeadIdAsync(leadId, default))!;
            Assert.Equal(LeadNotebook.MaxTextLength, notebook.Text.Length);
            Assert.Equal(DateTimeKind.Utc, notebook.UpdatedAt!.Value.Kind);
            notebook.RemovePhoto(notebook.Photos.Single(p => p.Caption == "Bad"));
            await context.SaveChangesAsync();
        }

        await using var read = fixture.CreateContext();
        var reloaded = (await new LeadNotebookRepository(read).GetByLeadIdAsync(leadId, default))!;
        Assert.Equal("notebooks/1/b.jpg", Assert.Single(reloaded.Photos).FileUrl);
    }

    /// <summary>The first note and the first photo of a visit arrive together. Neither may be lost.</summary>
    [Fact]
    public async Task Requests_that_create_the_notebook_at_the_same_time_all_succeed()
    {
        for (var round = 0; round < 5; round++)
        {
            var leadId = await SeedLeadAsync();

            await Task.WhenAll(Enumerable.Range(0, 8).Select(n => Task.Run(async () =>
            {
                await using var context = fixture.CreateContext();
                var notebook = await new LeadNotebookRepository(context).GetOrCreateAsync(leadId, default);
                notebook.AddPhoto($"notebooks/{leadId}/{n}.jpg", null, At);
                await context.SaveChangesAsync();
            })));

            await using var read = fixture.CreateContext();
            var notebook = await read.LeadNotebooks.Include(n => n.Photos).SingleAsync(n => n.LeadId == leadId);
            Assert.Equal(8, notebook.Photos.Count);
        }
    }

    [Fact]
    public async Task Of_two_texts_written_on_the_same_version_the_second_is_refused()
    {
        var leadId = await SeedLeadAsync();
        await using var first = fixture.CreateContext();
        await using var second = fixture.CreateContext();
        var one = await new LeadNotebookRepository(first).GetOrCreateAsync(leadId, default);
        var two = await new LeadNotebookRepository(second).GetOrCreateAsync(leadId, default);

        one.Write("eins", At);
        await new UnitOfWork(first).SaveChangesAsync(default);
        two.Write("zwei", At);

        await Assert.ThrowsAsync<ConflictException>(() => new UnitOfWork(second).SaveChangesAsync(default));
    }
}
