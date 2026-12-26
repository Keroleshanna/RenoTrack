using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Tests.Fakes;

public sealed class FakeLeadNotebookRepository : ILeadNotebookRepository
{
    private readonly Dictionary<int, LeadNotebook> _notebooks = [];
    private int _nextPhotoId = 1;

    public Task<LeadNotebook?> GetByLeadIdAsync(int leadId, CancellationToken cancellationToken) =>
        Task.FromResult(_notebooks.GetValueOrDefault(leadId));

    public Task<LeadNotebook> GetOrCreateAsync(int leadId, CancellationToken cancellationToken)
    {
        if (!_notebooks.TryGetValue(leadId, out var notebook))
        {
            _notebooks[leadId] = notebook = LeadNotebook.Create(leadId);
        }

        return Task.FromResult(notebook);
    }

    /// <summary>A stored photo with a real id — see FakeLeadRepository.Seed for why this uses reflection.</summary>
    public NotebookPhoto SeedPhoto(int leadId, string fileUrl, string? caption = null)
    {
        var notebook = GetOrCreateAsync(leadId, CancellationToken.None).Result;
        var photo = notebook.AddPhoto(fileUrl, caption, DateTime.UtcNow);
        typeof(NotebookPhoto).GetProperty(nameof(NotebookPhoto.Id))!.SetValue(photo, _nextPhotoId++);
        return photo;
    }
}
