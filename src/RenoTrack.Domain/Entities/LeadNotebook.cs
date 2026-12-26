namespace RenoTrack.Domain.Entities;

/// <summary>
/// The notebook of one Lead: free notes and pictures taken on site, before anything is written up
/// (FR-3.6, <b>D157</b>). The visit's record and the Angebot are written from it later.
/// </summary>
/// <remarks>
/// <para>
/// <b>It has no workflow.</b> It can be written before, during and after a visit and whatever the Lead's
/// status is, and it changes nothing else. That is the point: on site nobody should have to think about
/// which form is open.
/// </para>
/// <para>
/// <b><see cref="Version"/> covers the text only.</b> The text is one value two people can overwrite, so
/// every write of it counts up. Photos are rows of their own: adding one cannot undo anything, and if it
/// counted too, a photo uploaded while someone is typing would make their next save fail.
/// </para>
/// </remarks>
public sealed class LeadNotebook
{
    /// <summary>The same as <see cref="Inspection.MaxNotesLength"/>, so everything written here fits there.</summary>
    public const int MaxTextLength = 10_000;

    private readonly List<NotebookPhoto> _photos = [];

    public int Id { get; private set; }
    public int LeadId { get; private set; }
    public string Text { get; private set; }

    /// <summary>Counts the writes of <see cref="Text"/>; the optimistic-concurrency token.</summary>
    public int Version { get; private set; }

    public DateTime? UpdatedAt { get; private set; }
    public IReadOnlyList<NotebookPhoto> Photos => _photos;

    private LeadNotebook(int leadId, string text)
    {
        LeadId = leadId;
        Text = text;
    }

    public static LeadNotebook Create(int leadId) => new(leadId, string.Empty);

    /// <summary>Replaces the text. Kept exactly as typed: it is saved while someone is still writing.</summary>
    public void Write(string text, DateTime at)
    {
        ArgumentNullException.ThrowIfNull(text);

        if (text.Length > MaxTextLength)
        {
            throw new ArgumentException($"The text must not be longer than {MaxTextLength} characters.", nameof(text));
        }

        Text = text;
        UpdatedAt = at;
        Version++;
    }

    public NotebookPhoto AddPhoto(string fileUrl, string? caption, DateTime at)
    {
        if (string.IsNullOrWhiteSpace(fileUrl))
        {
            throw new ArgumentException("File URL is required.", nameof(fileUrl));
        }

        var photo = new NotebookPhoto(
            fileUrl, TextGuard.FitsOrNull(caption, NotebookPhoto.MaxCaptionLength, nameof(caption)), at);
        _photos.Add(photo);
        return photo;
    }

    public void RemovePhoto(NotebookPhoto photo)
    {
        if (!_photos.Remove(photo))
        {
            throw new InvalidOperationException($"The photo does not belong to the notebook of Lead {LeadId}.");
        }
    }
}
