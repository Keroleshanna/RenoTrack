using System.Reflection;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Domain.Tests.Entities;

public class LeadNotebookTests
{
    private static readonly DateTime At = new(2026, 12, 26, 10, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void A_new_notebook_is_empty_and_has_never_been_written()
    {
        var notebook = LeadNotebook.Create(7);

        Assert.Equal((7, string.Empty, 0), (notebook.LeadId, notebook.Text, notebook.Version));
        Assert.Null(notebook.UpdatedAt);
        Assert.Empty(notebook.Photos);
    }

    /// <summary>It is saved in the middle of a sentence, so nothing may be tidied up under the writer's hands.</summary>
    [Fact]
    public void The_text_is_kept_exactly_as_typed_and_every_write_counts()
    {
        var notebook = LeadNotebook.Create(7);

        notebook.Write("Bad 2,40 x 1,80\n", At);
        notebook.Write("Bad 2,40 x 1,80\n  Fliesen ", At.AddMinutes(1));

        Assert.Equal("Bad 2,40 x 1,80\n  Fliesen ", notebook.Text);
        Assert.Equal(2, notebook.Version);
        Assert.Equal(At.AddMinutes(1), notebook.UpdatedAt);
    }

    [Fact]
    public void A_text_that_is_too_long_is_refused_and_changes_nothing()
    {
        var notebook = LeadNotebook.Create(7);
        notebook.Write(new string('x', LeadNotebook.MaxTextLength), At);

        Assert.Throws<ArgumentException>(() => notebook.Write(new string('x', LeadNotebook.MaxTextLength + 1), At));

        Assert.Equal(1, notebook.Version);
    }

    /// <summary>Otherwise a photo uploaded while someone types would make their next save fail.</summary>
    [Fact]
    public void Photos_do_not_count_as_a_change_of_the_text()
    {
        var notebook = LeadNotebook.Create(7);

        var photo = notebook.AddPhoto("notebooks/7/a.jpg", "  Bad ", At);
        Assert.Equal("Bad", Assert.Single(notebook.Photos).Caption);
        notebook.RemovePhoto(photo);

        Assert.Empty(notebook.Photos);
        Assert.Equal(0, notebook.Version);
    }

    [Fact]
    public void A_photo_of_another_notebook_cannot_be_removed_here()
    {
        var foreign = LeadNotebook.Create(8).AddPhoto("notebooks/8/a.jpg", null, At);

        Assert.Throws<InvalidOperationException>(() => LeadNotebook.Create(7).RemovePhoto(foreign));
    }

    [Fact]
    public void A_caption_that_is_too_long_is_refused() =>
        Assert.Throws<ArgumentException>(() => LeadNotebook.Create(7)
            .AddPhoto("notebooks/7/a.jpg", new string('x', NotebookPhoto.MaxCaptionLength + 1), At));

    /// <summary>What was noted on site can be taken over into the visit without being cut.</summary>
    [Fact]
    public void Everything_that_fits_in_a_notebook_fits_in_a_visit() =>
        Assert.True(LeadNotebook.MaxTextLength <= Inspection.MaxNotesLength);

    [Fact]
    public void A_photo_can_only_be_made_through_its_notebook() =>
        Assert.Empty(typeof(NotebookPhoto).GetConstructors(BindingFlags.Public | BindingFlags.Instance));
}
