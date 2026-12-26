using FluentValidation;
using Microsoft.Extensions.Logging.Abstractions;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Application.Inspections.Commands.AddPhotosFromNotebook;
using RenoTrack.Application.Notebooks;
using RenoTrack.Application.Notebooks.Commands.AddNotebookPhoto;
using RenoTrack.Application.Notebooks.Commands.RemoveNotebookPhoto;
using RenoTrack.Application.Notebooks.Commands.SaveNotebookText;
using RenoTrack.Application.Notebooks.Queries.GetLeadNotebook;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Notebooks;

/// <summary>The notebook's use cases, and taking its photos over into a visit (<b>D157</b>).</summary>
public class NotebookHandlerTests
{
    private const int Owner = 5;
    private const int Stranger = 6;

    private readonly FakeLeadRepository _leads = new();
    private readonly FakeLeadNotebookRepository _notebooks = new();
    private readonly FakeInspectionRepository _inspections = new();
    private readonly FakeFileStorage _storage = new();
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly FakeTimeProvider _time = new(new DateTimeOffset(2026, 12, 26, 9, 0, 0, TimeSpan.Zero));
    private readonly OwnershipValidator _ownership = new();
    private readonly Lead _lead;

    public NotebookHandlerTests()
    {
        _lead = _leads.Seed(Lead.Create("Jane Doe", "0176 1234567", "jane@example.com", LeadSource.Phone));
        _lead.AssignInspector(Owner);
    }

    private NotebookAccess Access => new(_leads, _ownership);

    private PhotoWriter Writer => new(_storage, _unitOfWork, NullLogger<PhotoWriter>.Instance);

    private Task<RenoTrack.Application.Notebooks.Dtos.LeadNotebookDto> Save(
        string text, int expectedVersion, int? inspectorId = Owner) =>
        new SaveNotebookTextCommandHandler(
                new SaveNotebookTextCommandValidator(), Access, _notebooks, _unitOfWork, _time)
            .HandleAsync(new SaveNotebookTextCommand(_lead.Id, text, expectedVersion, inspectorId), default);

    [Fact]
    public async Task A_notebook_nobody_wrote_in_reads_as_an_empty_one()
    {
        var notebook = await new GetLeadNotebookQueryHandler(Access, _notebooks)
            .HandleAsync(new GetLeadNotebookQuery(_lead.Id, Owner), default);

        Assert.Equal((string.Empty, 0), (notebook.Text, notebook.Version));
        Assert.Null(await _notebooks.GetByLeadIdAsync(_lead.Id, default));
    }

    [Fact]
    public async Task Text_is_stored_with_the_time_and_a_new_version()
    {
        var saved = await Save("Bad 2,40 x 1,80", expectedVersion: 0);

        Assert.Equal(1, saved.Version);
        Assert.Equal(_time.UtcNow.UtcDateTime, saved.UpdatedAt);
        Assert.Equal(1, _unitOfWork.SaveChangesCallCount);
    }

    /// <summary>A phone that was offline must not undo what was written at the desk meanwhile.</summary>
    [Fact]
    public async Task An_older_text_never_replaces_a_newer_one()
    {
        await Save("am Schreibtisch", expectedVersion: 0);

        await Assert.ThrowsAsync<ConflictException>(() => Save("vom Handy", expectedVersion: 0));

        Assert.Equal("am Schreibtisch", (await _notebooks.GetByLeadIdAsync(_lead.Id, default))!.Text);
    }

    [Fact]
    public async Task Only_the_assigned_inspector_or_an_admin_may_write()
    {
        await Assert.ThrowsAsync<ForbiddenException>(() => Save("x", 0, Stranger));

        await Save("Büro", 0, inspectorId: null);
    }

    [Fact]
    public async Task A_photo_is_stored_under_a_key_of_its_own()
    {
        var added = await new AddNotebookPhotoCommandHandler(
                new AddNotebookPhotoCommandValidator(), Access, _notebooks, Writer, _time)
            .HandleAsync(new AddNotebookPhotoCommand(_lead.Id, TestPhotos.Png(), " Bad ", Owner), default);

        Assert.Equal("Bad", added.Caption);
        var file = Assert.Single(_storage.SavedFiles);
        Assert.StartsWith($"notebooks/{_lead.Id}/", file.FileUrl);
        Assert.EndsWith(".png", file.FileUrl);
    }

    [Fact]
    public async Task What_is_not_a_picture_is_refused()
    {
        var refused = await Assert.ThrowsAsync<ValidationException>(() => new AddNotebookPhotoCommandHandler(
                new AddNotebookPhotoCommandValidator(), Access, _notebooks, Writer, _time)
            .HandleAsync(new AddNotebookPhotoCommand(_lead.Id, new MemoryStream([1, 2, 3]), null, Owner), default));

        Assert.Equal("File", Assert.Single(refused.Errors).PropertyName);
        Assert.Empty(_storage.SavedFiles);
    }

    [Fact]
    public async Task Removing_a_photo_removes_its_file_and_its_preview()
    {
        var photo = _notebooks.SeedPhoto(_lead.Id, "notebooks/1/a.png");
        _storage.Seed("notebooks/1/a.png", [1]);
        _storage.Seed("thumbnails/notebooks/1/a.jpg", [2]);

        var left = await new RemoveNotebookPhotoCommandHandler(
                new RemoveNotebookPhotoCommandValidator(), Access, _notebooks, _unitOfWork, Writer)
            .HandleAsync(new RemoveNotebookPhotoCommand(_lead.Id, photo.Id, Owner), default);

        Assert.Empty(left.Photos);
        Assert.Empty(_storage.SavedFiles);
    }

    private Inspection SeedVisit(int inspectorId = Owner) =>
        _inspections.Seed(Inspection.Schedule(_lead.Id, new DateTime(2026, 12, 26, 9, 0, 0), inspectorId));

    private Task TakeOver(int inspectionId, params int[] photoIds) =>
        new AddPhotosFromNotebookCommandHandler(
                new AddPhotosFromNotebookCommandValidator(),
                _inspections, _leads, _notebooks, _storage, Writer, _ownership)
            .HandleAsync(new AddPhotosFromNotebookCommand(inspectionId, photoIds, Owner), default);

    /// <summary>Evidence must survive the notebook being tidied up (BR-10).</summary>
    [Fact]
    public async Task A_visit_gets_a_copy_with_a_file_of_its_own()
    {
        var photo = _notebooks.SeedPhoto(_lead.Id, "notebooks/1/a.png", "Bad");
        _storage.Seed("notebooks/1/a.png", [1, 2, 3]);
        var visit = SeedVisit();

        await TakeOver(visit.Id, photo.Id);

        var copy = Assert.Single(visit.Photos);
        Assert.Equal("Bad", copy.Caption);
        Assert.StartsWith($"inspections/{visit.Id}/", copy.FileUrl);
        Assert.Equal([1, 2, 3], Assert.Single(_storage.SavedFiles, f => f.FileUrl == copy.FileUrl).Content);
        Assert.Contains(_storage.SavedFiles, f => f.FileUrl == "notebooks/1/a.png");
        Assert.Contains(_lead, _leads.CommitRefusedIfStatusChanged); // BR-16
    }

    [Fact]
    public async Task A_completed_visit_accepts_nothing_from_the_notebook()
    {
        var photo = _notebooks.SeedPhoto(_lead.Id, "notebooks/1/a.png");
        _storage.Seed("notebooks/1/a.png", [1]);
        var visit = SeedVisit();
        visit.Complete();

        await Assert.ThrowsAsync<InvalidOperationException>(() => TakeOver(visit.Id, photo.Id));

        Assert.Single(_storage.SavedFiles);
    }

    [Fact]
    public async Task A_visit_of_another_inspector_is_refused()
    {
        var photo = _notebooks.SeedPhoto(_lead.Id, "notebooks/1/a.png");

        await Assert.ThrowsAsync<ForbiddenException>(() => TakeOver(SeedVisit(Stranger).Id, photo.Id));
    }

    [Fact]
    public async Task When_nothing_could_be_stored_no_copy_is_left_behind()
    {
        var first = _notebooks.SeedPhoto(_lead.Id, "notebooks/1/a.png");
        var gone = _notebooks.SeedPhoto(_lead.Id, "notebooks/1/gone.png");
        _storage.Seed("notebooks/1/a.png", [1]);

        await Assert.ThrowsAsync<FileNotFoundException>(() => TakeOver(SeedVisit().Id, first.Id, gone.Id));

        Assert.Equal("notebooks/1/a.png", Assert.Single(_storage.SavedFiles).FileUrl);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
    }
}
