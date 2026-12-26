using FluentValidation;
using RenoTrack.Application.Angebote.Queries.GetPublicAngebotDocumentByToken;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Documents;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Application.Tests.Angebote.Queries.GetPublicAngebotDocumentByToken;

/// <summary>The customer's PDF of the Angebot behind their link (D155), under the page's own token checks.</summary>
public class GetPublicAngebotDocumentByTokenQueryHandlerTests
{
    private readonly FakeTokenLinkRepository _tokenLinks = new();
    private readonly FakeAngebotRepository _angebote = new();
    private readonly FakeLeadRepository _leads = new();
    private readonly FakePdfGenerator _pdfGenerator = new();
    private readonly GetPublicAngebotDocumentByTokenQueryHandler _handler;

    public GetPublicAngebotDocumentByTokenQueryHandlerTests() =>
        _handler = new GetPublicAngebotDocumentByTokenQueryHandler(
            new GetPublicAngebotDocumentByTokenQueryValidator(),
            _tokenLinks,
            _angebote,
            _leads,
            new AngebotPdfRenderer(_pdfGenerator, InvoiceCalendar.ForEuropeBerlin(), TimeProvider.System));

    private Angebot SeedSentAngebot()
    {
        var lead = _leads.Seed(Lead.Create("Testkundin", "0176 1", "kundin@example.com", LeadSource.Phone, "Musterweg 7, 00001 Testort"));
        var angebot = _angebote.Seed(Angebot.Create(lead.Id, inspectionId: null, "ANG-2026-00042", createdByInspectorId: 5));
        var section = angebot.AddSection("Bad", 1);
        angebot.AddItemToSection(section, "Fliesen", 1m, ItemUnit.Piece(), Money.FromExact(10m), VatRate.Standard);
        angebot.SubmitForReview();
        angebot.Approve(2);
        angebot.Send();
        return angebot;
    }

    private async Task<TokenLink> SeedLinkAsync(
        int entityId,
        TokenLinkEntityType type = TokenLinkEntityType.Angebot,
        DateTime? expiresAt = null)
    {
        var link = TokenLink.Create(type, entityId, $"token-{Guid.NewGuid():N}", expiresAt ?? DateTime.UtcNow.AddDays(30));
        await _tokenLinks.AddAsync(link, CancellationToken.None);
        return link;
    }

    private Task<RenderedDocumentFile> Download(string token) =>
        _handler.HandleAsync(new GetPublicAngebotDocumentByTokenQuery(token), CancellationToken.None);

    [Fact]
    public async Task AValidLinkServesTheFinalDocument()
    {
        var link = await SeedLinkAsync(SeedSentAngebot().Id);

        var file = await Download(link.Token);

        Assert.Equal("Angebot-ANG-2026-00042.pdf", file.FileName);
        var document = Assert.Single(_pdfGenerator.RenderedAngebote);
        Assert.False(document.IsDraft);
        Assert.Equal("Testkundin", document.Customer.Name);
    }

    /// <summary>BR-4: a used link still reads, so what was accepted can be downloaded afterwards.</summary>
    [Fact]
    public async Task ALinkThatCarriedADecisionStillServesItAndIsNotConsumed()
    {
        var angebot = SeedSentAngebot();
        var used = await SeedLinkAsync(angebot.Id);
        used.MarkUsed();
        var open = await SeedLinkAsync(angebot.Id);

        await Download(used.Token);
        await Download(open.Token);

        Assert.Null(open.UsedAt);
    }

    [Fact]
    public async Task AnUnknownTokenAndAnInvoicesTokenAreTheSameAnswer()
    {
        var angebot = SeedSentAngebot();
        var invoiceLink = await SeedLinkAsync(angebot.Id, TokenLinkEntityType.Invoice);

        var unknown = await Assert.ThrowsAsync<NotFoundException>(() => Download("no-such-token"));
        var foreign = await Assert.ThrowsAsync<NotFoundException>(() => Download(invoiceLink.Token));

        Assert.Equal(unknown.Message, foreign.Message);
        Assert.Empty(_pdfGenerator.RenderedAngebote);
    }

    [Fact]
    public async Task AnExpiredLinkIsGone()
    {
        var link = await SeedLinkAsync(SeedSentAngebot().Id);
        link.Expire();

        await Assert.ThrowsAsync<GoneException>(() => Download(link.Token));
    }

    [Fact]
    public Task AnEmptyTokenIsRefusedAsMalformed() =>
        Assert.ThrowsAsync<ValidationException>(() => Download(string.Empty));

    /// <summary>A download is a read: nothing here could save, consume or audit.</summary>
    [Fact]
    public void TheHandlerHoldsNoUnitOfWork()
    {
        var dependencies = typeof(GetPublicAngebotDocumentByTokenQueryHandler)
            .GetConstructors().Single().GetParameters().Select(parameter => parameter.ParameterType).ToList();

        Assert.DoesNotContain(typeof(IUnitOfWork), dependencies);
        Assert.DoesNotContain(typeof(IAuditService), dependencies);
    }
}
