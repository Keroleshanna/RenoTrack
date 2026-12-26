using FluentValidation;
using Microsoft.Extensions.Logging.Abstractions;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Application.Inspections.Commands.UploadInspectionPhoto;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Inspections.Commands.UploadInspectionPhoto;

public class UploadInspectionPhotoCommandHandlerTests
{
    private static readonly DateTime ScheduledAt = new(2026, 8, 15, 10, 0, 0, DateTimeKind.Utc);
    private const int AssignedInspectorId = 5;

    private readonly FakeInspectionRepository _inspectionRepository = new();
    private readonly FakeLeadRepository _leadRepository = new();
    private readonly FakeFileStorage _fileStorage = new();
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly UploadInspectionPhotoCommandHandler _handler;

    public UploadInspectionPhotoCommandHandlerTests()
    {
        // The Lead (id 1) every seeded Inspection belongs to: the handler asks it BR-16's question.
        _leadRepository.Seed(Lead.Create("Jane Doe", "0176 1234567", "jane@example.com", LeadSource.Phone));

        _handler = new UploadInspectionPhotoCommandHandler(
            new UploadInspectionPhotoCommandValidator(),
            _inspectionRepository,
            _leadRepository,
            new PhotoWriter(_fileStorage, _unitOfWork, NullLogger<PhotoWriter>.Instance),
            new OwnershipValidator());
    }

    private Inspection SeedInspection() =>
        _inspectionRepository.Seed(Inspection.Schedule(leadId: 1, ScheduledAt, AssignedInspectorId));

    private static UploadInspectionPhotoCommand ValidCommand(int inspectionId, int uploadedByInspectorId = AssignedInspectorId, string? caption = "Bathroom floor") =>
        new(inspectionId, TestPhotos.Jpeg(), caption, uploadedByInspectorId);

    // ---- Happy path -------------------------------------------------------

    [Fact]
    public async Task HandleAsync_StoresThePhotoUnderAGeneratedFileUrl()
    {
        var inspection = SeedInspection();

        var result = await _handler.HandleAsync(ValidCommand(inspection.Id), CancellationToken.None);

        var fileUrl = Assert.Single(inspection.Photos).FileUrl;
        Assert.StartsWith($"inspections/{inspection.Id}/", fileUrl);
        Assert.EndsWith(".jpg", fileUrl);
        Assert.Equal("Bathroom floor", result.Caption);
    }

    [Fact]
    public async Task HandleAsync_AddsPhotoToInspection()
    {
        var inspection = SeedInspection();

        await _handler.HandleAsync(ValidCommand(inspection.Id), CancellationToken.None);

        Assert.Single(inspection.Photos);
    }

    [Fact]
    public async Task HandleAsync_SavesChangesExactlyOnce()
    {
        var inspection = SeedInspection();

        await _handler.HandleAsync(ValidCommand(inspection.Id), CancellationToken.None);

        Assert.Equal(1, _unitOfWork.SaveChangesCallCount);
    }

    [Fact]
    public async Task HandleAsync_SavesToStorageWithTheSameFileUrlUsedForThePhoto()
    {
        var inspection = SeedInspection();

        await _handler.HandleAsync(ValidCommand(inspection.Id), CancellationToken.None);

        // The whole file, although its first bytes were read before to recognise the format.
        var saved = Assert.Single(_fileStorage.SavedFiles);
        Assert.Equal(Assert.Single(inspection.Photos).FileUrl, saved.FileUrl);
        Assert.Equal(TestPhotos.Jpeg().Length, saved.ContentLength);
    }

    // No AuditLog assertion is needed: the handler doesn't even take an IAuditService
    // dependency, so logging is structurally impossible here, not just unobserved.

    // ---- Not found / ownership / BR-10 --------------------------------

    [Fact]
    public async Task HandleAsync_InspectionDoesNotExist_ThrowsNotFoundException()
    {
        await Assert.ThrowsAsync<NotFoundException>(
            () => _handler.HandleAsync(ValidCommand(inspectionId: 999), CancellationToken.None));
    }

    [Fact]
    public async Task HandleAsync_WrongInspector_ThrowsForbiddenException()
    {
        var inspection = SeedInspection();

        await Assert.ThrowsAsync<ForbiddenException>(
            () => _handler.HandleAsync(ValidCommand(inspection.Id, uploadedByInspectorId: 999), CancellationToken.None));
    }

    [Fact]
    public async Task HandleAsync_InspectionAlreadyCompleted_ThrowsAndNeverTouchesFileStorage_BR10()
    {
        var inspection = SeedInspection();
        inspection.Complete();

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => _handler.HandleAsync(ValidCommand(inspection.Id), CancellationToken.None));

        // The whole point of computing FileUrl before calling AddPhoto: BR-10's rejection
        // happens before any I/O, so no orphaned file is ever written to storage.
        Assert.Empty(_fileStorage.SavedFiles);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
    }

    // ---- Validation ----------------------------------------------------

    [Theory]
    [InlineData(0, 5)]
    [InlineData(1, 0)]
    public async Task HandleAsync_InvalidIds_ThrowsValidationException(int inspectionId, int uploadedByInspectorId)
    {
        var command = ValidCommand(inspectionId, uploadedByInspectorId);

        await Assert.ThrowsAsync<ValidationException>(() => _handler.HandleAsync(command, CancellationToken.None));
    }

    // ---- The content decides, not the name (D126) -------------------------

    [Fact]
    public async Task HandleAsync_TheExtensionFollowsTheContent()
    {
        var inspection = SeedInspection();

        await _handler.HandleAsync(ValidCommand(inspection.Id) with { FileContent = TestPhotos.Png() }, CancellationToken.None);
        await _handler.HandleAsync(ValidCommand(inspection.Id) with { FileContent = TestPhotos.WebP() }, CancellationToken.None);

        Assert.EndsWith(".png", inspection.Photos[0].FileUrl);
        Assert.EndsWith(".webp", inspection.Photos[1].FileUrl);
    }

    public static TheoryData<byte[]> NotAPhoto => new()
    {
        "<svg onload='alert(1)'/>"u8.ToArray(),
        "%PDF-1.7 not a photo"u8.ToArray(),
        "RIFF1234WAVEfmt "u8.ToArray(),
        new byte[] { 0xFF, 0xD8 },
        Array.Empty<byte>(),
    };

    [Theory]
    [MemberData(nameof(NotAPhoto))]
    public async Task HandleAsync_ContentThatIsNoPhoto_IsRejectedBeforeAnyIo(byte[] content)
    {
        var inspection = SeedInspection();
        var command = ValidCommand(inspection.Id) with { FileContent = new MemoryStream(content) };

        var thrown = await Assert.ThrowsAsync<ValidationException>(
            () => _handler.HandleAsync(command, CancellationToken.None));

        Assert.Equal("File", Assert.Single(thrown.Errors).PropertyName);
        Assert.Empty(_fileStorage.SavedFiles);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
    }

    [Fact]
    public async Task HandleAsync_AnOversizedPhoto_IsRejected()
    {
        var inspection = SeedInspection();
        using var content = new MemoryStream();
        TestPhotos.Jpeg().CopyTo(content);
        content.SetLength(PhotoContent.MaxBytes + 1);

        await Assert.ThrowsAsync<ValidationException>(
            () => _handler.HandleAsync(ValidCommand(inspection.Id) with { FileContent = content }, CancellationToken.None));
    }

    /// <summary>The column holds 500 characters; a longer caption used to surface as a 500 error.</summary>
    [Fact]
    public async Task HandleAsync_ACaptionLongerThanTheColumn_IsAValidationError()
    {
        var inspection = SeedInspection();
        var caption = new string('x', InspectionPhoto.MaxCaptionLength + 1);

        await Assert.ThrowsAsync<ValidationException>(
            () => _handler.HandleAsync(ValidCommand(inspection.Id, caption: caption), CancellationToken.None));
    }

    // ---- Consistency between storage and the database (Slice 8) ---------

    [Fact]
    public async Task HandleAsync_FileWriteFails_NothingIsCommitted()
    {
        var inspection = SeedInspection();
        _fileStorage.SaveFailure = new IOException("disk unavailable");

        await Assert.ThrowsAsync<IOException>(
            () => _handler.HandleAsync(ValidCommand(inspection.Id), CancellationToken.None));

        // The aggregate was mutated in memory before the write, but the commit never happens, so
        // the change dies with the request-scoped DbContext.
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
    }

    [Fact]
    public async Task HandleAsync_CommitFails_TheWrittenFileIsRemoved()
    {
        var inspection = SeedInspection();
        _unitOfWork.SaveFailure = new InvalidOperationException("commit failed");

        var thrown = await Assert.ThrowsAsync<InvalidOperationException>(
            () => _handler.HandleAsync(ValidCommand(inspection.Id), CancellationToken.None));

        // The original database failure reaches the caller, not a cleanup error.
        Assert.Equal("commit failed", thrown.Message);

        // And the file that would otherwise have been orphaned is gone. Asserting on the storage's
        // contents rather than on "delete was called" is what makes this meaningful.
        Assert.Empty(_fileStorage.SavedFiles);
        Assert.Single(_fileStorage.DeletedFileUrls);
    }

    [Fact]
    public async Task HandleAsync_CommitFailsAndCompensationAlsoFails_TheOriginalFailureStillSurfaces()
    {
        var inspection = SeedInspection();
        _unitOfWork.SaveFailure = new InvalidOperationException("commit failed");
        _fileStorage.DeleteFailure = new IOException("delete failed");

        var thrown = await Assert.ThrowsAsync<InvalidOperationException>(
            () => _handler.HandleAsync(ValidCommand(inspection.Id), CancellationToken.None));

        // A failed cleanup must never replace the real reason the request failed — otherwise the
        // caller is told something misleading about what went wrong.
        Assert.Equal("commit failed", thrown.Message);

        // Compensation was attempted, and the orphan genuinely remains: this is compensation, not
        // atomicity, and the test says so rather than pretending otherwise.
        Assert.Single(_fileStorage.DeletedFileUrls);
        Assert.Single(_fileStorage.SavedFiles);
    }
}
