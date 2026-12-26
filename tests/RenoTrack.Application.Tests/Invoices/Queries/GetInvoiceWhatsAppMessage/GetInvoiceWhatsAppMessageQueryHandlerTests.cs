using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Invoices.Queries.GetInvoiceWhatsAppMessage;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Application.Tests.Invoices.Queries.GetInvoiceWhatsAppMessage;

public class GetInvoiceWhatsAppMessageQueryHandlerTests
{
    private readonly FakeInvoiceRepository _invoices = new();
    private readonly FakeProjectRepository _projects = new();
    private readonly FakeCustomerRepository _customers = new();
    private readonly FakeTokenLinkRepository _links = new();

    private Task<Application.Common.WhatsAppMessageDto> ReadAsync(int id) =>
        new GetInvoiceWhatsAppMessageQueryHandler(
            new GetInvoiceWhatsAppMessageQueryValidator(), _invoices, _projects, _customers, _links,
            new FakeWhatsAppMessageComposer(), TimeProvider.System)
        .HandleAsync(new GetInvoiceWhatsAppMessageQuery(id), CancellationToken.None);

    private Invoice Seed()
    {
        var customer = _customers.Seed(Customer.Create(1, "M. Klein", null, "0176 1234567"));
        _projects.Seed(Project.Create(customer.Id, 3, Money.FromExact(1_000m)), 77);
        var invoice = _invoices.Seed(TestInvoices.AtStandardRate(77, "RE-2026-00017", DateTime.UtcNow.AddDays(14), 100m), 55);
        _links.AddedTokenLinks.Add(
            TokenLink.Create(TokenLinkEntityType.Invoice, invoice.Id, "current", DateTime.UtcNow.AddDays(30)));
        return invoice;
    }

    [Fact]
    public async Task TheMessageCarriesTheCustomersLinkAndNumber()
    {
        Seed().Send("invoices/55/a.pdf");

        var message = await ReadAsync(55);

        Assert.Equal("0176 1234567", message.Phone);
        Assert.Equal("RE-2026-00017|M. Klein|current", message.Text);
    }

    [Theory]
    [InlineData("draft")]
    [InlineData("void")]
    public async Task OnlyAnInvoiceThatAwaitsPaymentHasAMessage(string state)
    {
        var invoice = Seed();
        if (state == "void")
        {
            invoice.Send("invoices/55/a.pdf");
            invoice.Void("wrong amount");
        }

        var refusal = await Assert.ThrowsAsync<ConflictException>(() => ReadAsync(55));

        Assert.Equal(ConflictReason.CustomerLinkUnavailable, refusal.Reason);
    }
}
