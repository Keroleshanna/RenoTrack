using RenoTrack.Application.Angebote.Queries.GetAngebotDocument;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Documents;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Application.Tests.Angebote.Queries.GetAngebotDocument;

public class GetAngebotDocumentQueryHandlerTests
{
    private const int OwningInspectorId = 5;
    private const int OtherInspectorId = 6;

    private readonly FakeAngebotRepository _angebotRepository = new();
    private readonly FakeLeadRepository _leadRepository = new();
    private readonly FakePdfGenerator _pdfGenerator = new();
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 10, 9, 0, 0, TimeSpan.Zero));
    private readonly GetAngebotDocumentQueryHandler _handler;

    public GetAngebotDocumentQueryHandlerTests()
    {
        _handler = new GetAngebotDocumentQueryHandler(
            new GetAngebotDocumentQueryValidator(),
            _angebotRepository,
            _leadRepository,
            new OwnershipValidator(),
            new AngebotPdfRenderer(_pdfGenerator, InvoiceCalendar.ForEuropeBerlin(), _clock));
    }

    private Angebot SeedAngebot()
    {
        var lead = _leadRepository.Seed(
            Lead.Create("Testkundin Beispiel", "0176 0000000", "kundin@example.com", LeadSource.Phone, "Musterweg 7\n00001 Testort"));

        var angebot = _angebotRepository.Seed(
            Angebot.Create(lead.Id, inspectionId: 7, "ANG-2026-00042", OwningInspectorId));

        var second = angebot.AddSection("Boden", 2);
        var first = angebot.AddSection("Badezimmer", 1);

        angebot.AddItemToSection(first, "Fliesen Wand", 10.5m, ItemUnit.SquareMeter(), Money.FromExact(45.00m), VatRate.Standard, "Feinsteinzeug 30x60");
        angebot.AddItemToSection(first, "Silikonfugen", 1m, ItemUnit.LumpSum(), Money.FromExact(80.00m), VatRate.Standard);
        angebot.AddItemToSection(second, "Laminat", 20m, ItemUnit.SquareMeter(), Money.FromExact(30.00m), VatRate.Standard);

        angebot.AssignChildIds();
        return angebot;
    }

    private Task<RenderedDocumentFile> Download(Angebot angebot, int? inspectorId = null) =>
        _handler.HandleAsync(new GetAngebotDocumentQuery(angebot.Id, inspectorId), CancellationToken.None);

    [Fact]
    public async Task TheDocumentCarriesTheAggregatesOwnFiguresAndTheLeadAsRecipient()
    {
        var angebot = SeedAngebot();

        await Download(angebot);

        var document = Assert.Single(_pdfGenerator.RenderedAngebote);
        Assert.Equal("ANG-2026-00042", document.AngebotNumber);
        Assert.Equal("Testkundin Beispiel", document.Customer.Name);
        Assert.Equal("Musterweg 7\n00001 Testort", document.Customer.Address);
        Assert.Equal(["Badezimmer", "Boden"], document.Sections.Select(section => section.Title));

        var firstLine = document.Sections[0].Lines[0];
        Assert.Equal("1.1", firstLine.Position);
        Assert.Equal("10,50 m²", firstLine.Quantity);
        Assert.Equal("45,00 EUR", firstLine.UnitPrice);
        Assert.Equal("472,50 EUR", firstLine.LineTotal);
        Assert.Equal("Feinsteinzeug 30x60", firstLine.Specification);
        Assert.Equal("1,00 psch.", document.Sections[0].Lines[1].Quantity);

        Assert.Equal(DocumentFormattingOf(angebot.NetTotal.Amount), document.NetTotal);
        Assert.Equal(DocumentFormattingOf(angebot.GrossTotal.Amount), document.GrossTotal);
        Assert.Single(document.VatBreakdown);
    }

    private static string DocumentFormattingOf(decimal amount) =>
        Application.Common.Documents.DocumentFormatting.Money(amount);

    [Fact]
    public async Task AnUnapprovedAngebotIsADraftAndNamedSo()
    {
        var angebot = SeedAngebot();

        var file = await Download(angebot);

        Assert.True(Assert.Single(_pdfGenerator.RenderedAngebote).IsDraft);
        Assert.Equal("Angebot-ANG-2026-00042-Entwurf.pdf", file.FileName);
    }

    [Fact]
    public async Task AnApprovedAngebotIsNotADraft()
    {
        var angebot = SeedAngebot();
        angebot.SubmitForReview();
        angebot.Approve(reviewedByAdminId: 2);

        var file = await Download(angebot);

        Assert.False(Assert.Single(_pdfGenerator.RenderedAngebote).IsDraft);
        Assert.Equal("Angebot-ANG-2026-00042.pdf", file.FileName);
    }

    [Fact]
    public async Task BeforeSendingTheDateIsToday()
    {
        var angebot = SeedAngebot();

        await Download(angebot);

        Assert.Equal(new DateOnly(2026, 12, 10), Assert.Single(_pdfGenerator.RenderedAngebote).IssuedOn);
    }

    [Fact]
    public async Task TheOwningInspectorMayDownload()
    {
        var angebot = SeedAngebot();

        await Download(angebot, OwningInspectorId);

        Assert.Single(_pdfGenerator.RenderedAngebote);
    }

    [Fact]
    public async Task AnotherInspectorIsRefused()
    {
        var angebot = SeedAngebot();

        await Assert.ThrowsAsync<ForbiddenException>(() => Download(angebot, OtherInspectorId));

        Assert.Empty(_pdfGenerator.RenderedAngebote);
    }

    [Fact]
    public async Task AnUnknownAngebotIsNotFound()
    {
        await Assert.ThrowsAsync<NotFoundException>(
            () => _handler.HandleAsync(new GetAngebotDocumentQuery(999, null), CancellationToken.None));
    }
}
