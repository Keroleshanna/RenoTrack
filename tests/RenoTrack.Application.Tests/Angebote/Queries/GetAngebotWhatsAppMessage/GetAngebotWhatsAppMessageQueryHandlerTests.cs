using RenoTrack.Application.Angebote.Queries.GetAngebotWhatsAppMessage;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Application.Tests.Angebote.Queries.GetAngebotWhatsAppMessage;

public class GetAngebotWhatsAppMessageQueryHandlerTests
{
    private readonly FakeAngebotRepository _angebote = new();
    private readonly FakeLeadRepository _leads = new();
    private readonly FakeTokenLinkRepository _links = new();

    private Task<Application.Common.WhatsAppMessageDto> ReadAsync(int id) =>
        new GetAngebotWhatsAppMessageQueryHandler(
            new GetAngebotWhatsAppMessageQueryValidator(), _angebote, _leads, _links,
            new FakeWhatsAppMessageComposer(), TimeProvider.System)
        .HandleAsync(new GetAngebotWhatsAppMessageQuery(id), CancellationToken.None);

    private Angebot Seed(bool sent = true)
    {
        var lead = _leads.Seed(Lead.Create("Jane Doe", "0176 1234567", null, LeadSource.Phone));
        var angebot = _angebote.Seed(Angebot.Create(lead.Id, null, "ANG-2026-00001", 5));
        angebot.AddItemToSection(angebot.AddSection("Bad", 1), "Item", 1m, ItemUnit.Piece(), Money.FromExact(10m), VatRate.Standard);
        angebot.SubmitForReview();
        angebot.Approve(2);
        if (sent)
        {
            angebot.Send();
        }
        return angebot;
    }

    private TokenLink Link(Angebot angebot, string token = "current")
    {
        var link = TokenLink.Create(TokenLinkEntityType.Angebot, angebot.Id, token, DateTime.UtcNow.AddDays(30));
        _links.AddedTokenLinks.Add(link);
        return link;
    }

    [Fact]
    public async Task TheMessageCarriesTheCustomersLinkAndNumber()
    {
        var angebot = Seed();
        Link(angebot);

        var message = await ReadAsync(angebot.Id);

        Assert.Equal("0176 1234567", message.Phone);
        Assert.Equal("ANG-2026-00001|Jane Doe|current", message.Text);
    }

    [Fact]
    public async Task ALinkThatNoLongerWorksIsNeverHandedOut()
    {
        var angebot = Seed();
        await AssertUnavailableAsync(angebot);

        var link = Link(angebot);
        link.Expire();
        await AssertUnavailableAsync(angebot);
    }

    [Fact]
    public async Task AUsedLinkIsNeverHandedOut()
    {
        var angebot = Seed();
        Link(angebot).MarkUsed();

        await AssertUnavailableAsync(angebot);
    }

    [Fact]
    public async Task OnlyAnAngebotThatAwaitsTheCustomerHasAMessage()
    {
        var angebot = Seed(sent: false);
        Link(angebot);

        await AssertUnavailableAsync(angebot);
    }

    [Fact]
    public async Task AnUnknownAngebotIsNotFound() =>
        await Assert.ThrowsAsync<NotFoundException>(() => ReadAsync(404));

    private async Task AssertUnavailableAsync(Angebot angebot) =>
        Assert.Equal(
            ConflictReason.CustomerLinkUnavailable,
            (await Assert.ThrowsAsync<ConflictException>(() => ReadAsync(angebot.Id))).Reason);
}
