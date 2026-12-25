using FluentValidation;
using RenoTrack.Application.Angebote.Commands.UpdateAngebotSection;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Application.Tests.Angebote.Commands.UpdateAngebotSection;

public class UpdateAngebotSectionCommandHandlerTests
{
    private const int OwningInspectorId = 5;
    private const int OtherInspectorId = 6;
    private const int AdminId = 2;

    private readonly FakeAngebotRepository _angebotRepository = new();
    private readonly OwnershipValidator _ownershipValidator = new();
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly FakeAuditService _auditService = new();
    private readonly UpdateAngebotSectionCommandHandler _handler;

    public UpdateAngebotSectionCommandHandlerTests()
    {
        _handler = new UpdateAngebotSectionCommandHandler(
            new UpdateAngebotSectionCommandValidator(),
            _angebotRepository,
            _ownershipValidator,
            _unitOfWork,
            _auditService);
    }

    private Angebot SeedAngebotWithOneSection(int createdByInspectorId = OwningInspectorId)
    {
        var angebot = _angebotRepository.Seed(
            Angebot.Create(leadId: 1, inspectionId: null, "ANG-2026-00001", createdByInspectorId));

        var section = angebot.AddSection("Pos. 1", 1);
        angebot.AddItemToSection(section, "Item", 2m, ItemUnit.Piece(), Money.FromExact(50.00m), VatRate.Standard);
        angebot.AssignChildIds();

        return angebot;
    }

    private static UpdateAngebotSectionCommand AsInspector(Angebot angebot, int sectionId, int inspectorId = OwningInspectorId) =>
        new(angebot.Id, sectionId, "Bad", 3, angebot.Version, inspectorId, inspectorId);

    private static UpdateAngebotSectionCommand AsAdmin(Angebot angebot, int sectionId) =>
        new(angebot.Id, sectionId, "Bad", 3, angebot.Version, RequestingInspectorId: null, PerformedByUserId: AdminId);

    [Fact]
    public async Task HandleAsync_RenamesAndMovesTheSectionWithoutTouchingTheMoney()
    {
        var angebot = SeedAngebotWithOneSection();
        var sectionId = angebot.Sections[0].Id;
        angebot.AddSection("Pos. 2", 2);
        angebot.AddSection("Pos. 3", 3);

        var summary = await _handler.HandleAsync(AsInspector(angebot, sectionId), CancellationToken.None);

        Assert.Equal(("Bad", 3), (angebot.Sections.Single(s => s.Id == sectionId).Title, angebot.Sections.Single(s => s.Id == sectionId).SortOrder));
        Assert.Equal(100m, summary.NetTotal);
        Assert.Equal(119m, summary.GrossTotal);
        Assert.Equal(1, _unitOfWork.SaveChangesCallCount);
        Assert.Empty(_auditService.Calls); // an Inspector's own edit is not audited
    }

    [Fact]
    public async Task HandleAsync_UnknownAngebot_ThrowsNotFound()
    {
        await Assert.ThrowsAsync<NotFoundException>(() => _handler.HandleAsync(
            new UpdateAngebotSectionCommand(999, 1, "Bad", 1, 0, OwningInspectorId, OwningInspectorId), CancellationToken.None));
    }

    [Fact]
    public async Task HandleAsync_UnknownSection_ThrowsNotFoundAndSavesNothing()
    {
        var angebot = SeedAngebotWithOneSection();

        await Assert.ThrowsAsync<NotFoundException>(() => _handler.HandleAsync(AsInspector(angebot, 9999), CancellationToken.None));

        Assert.Equal("Pos. 1", angebot.Sections[0].Title);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
    }

    /// <summary>PermissionMatrix.md §3 marks this scoped for an Inspector, so a non-owning Inspector is refused.</summary>
    [Fact]
    public async Task HandleAsync_NonOwningInspector_ThrowsForbiddenAndChangesNothing()
    {
        var angebot = SeedAngebotWithOneSection();

        await Assert.ThrowsAsync<ForbiddenException>(() => _handler.HandleAsync(
            AsInspector(angebot, angebot.Sections[0].Id, OtherInspectorId),
            CancellationToken.None));

        Assert.Equal("Pos. 1", angebot.Sections[0].Title);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
    }

    /// <summary>
    /// The edit-lock belongs to the Domain, not the handler: the handler calls straight through and
    /// lets the aggregate throw (CLAUDE.md §6). This proves it is not silently bypassed.
    /// </summary>
    [Fact]
    public async Task HandleAsync_WhileInReview_ThrowsAndSavesNothing()
    {
        var angebot = SeedAngebotWithOneSection();
        angebot.SubmitForReview();

        await Assert.ThrowsAsync<InvalidOperationException>(() => _handler.HandleAsync(
            AsInspector(angebot, angebot.Sections[0].Id),
            CancellationToken.None));

        Assert.Equal("Pos. 1", angebot.Sections[0].Title);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
    }

    [Fact]
    public async Task HandleAsync_InvalidCommand_ThrowsValidationException()
    {
        await Assert.ThrowsAsync<ValidationException>(() => _handler.HandleAsync(
            new UpdateAngebotSectionCommand(0, 0, "", 0, -1, 0, 0), CancellationToken.None));
    }

    // ---- Admin editing and freshness (D115) --------------------------------

    [Fact]
    public async Task HandleAsync_Admin_RenamesASectionInAnInspectorsDraft_AndIsAudited()
    {
        var angebot = SeedAngebotWithOneSection(createdByInspectorId: 77);
        var sectionId = angebot.Sections[0].Id;

        await _handler.HandleAsync(AsAdmin(angebot, sectionId), CancellationToken.None);

        Assert.Equal("Bad", angebot.Sections[0].Title);
        var call = Assert.Single(_auditService.Calls);
        Assert.Equal(AuditAction.AngebotEditedByAdmin, call.Action);
        Assert.Equal(AdminId, call.PerformedByUserId);
        Assert.Equal($"operation=SectionUpdated; sectionId={sectionId}", call.Details);
    }

    [Fact]
    public async Task HandleAsync_StaleExpectedVersion_ThrowsConflict_AndChangesNothing()
    {
        var angebot = SeedAngebotWithOneSection();
        var stale = AsAdmin(angebot, angebot.Sections[0].Id) with { ExpectedVersion = angebot.Version + 5 };

        await Assert.ThrowsAsync<ConflictException>(() => _handler.HandleAsync(stale, CancellationToken.None));

        Assert.Equal("Pos. 1", angebot.Sections[0].Title);
        Assert.Equal(0, _unitOfWork.SaveChangesCallCount);
        Assert.Empty(_auditService.Calls);
    }
}
