using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Invoices.Queries.GetInvoiceDraftDocument;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Application.Tests.Invoices.Queries.GetInvoiceDraftDocument;

public class GetInvoiceDraftDocumentQueryHandlerTests
{
    private const int InvoiceId = 55;
    private const int ProjectId = 77;

    private readonly FakeInvoiceRepository _invoiceRepository = new();
    private readonly FakeProjectRepository _projectRepository = new();
    private readonly FakeCustomerRepository _customerRepository = new();
    private readonly FakePdfGenerator _pdfGenerator = new();
    private readonly GetInvoiceDraftDocumentQueryHandler _handler;

    public GetInvoiceDraftDocumentQueryHandlerTests()
    {
        _handler = new GetInvoiceDraftDocumentQueryHandler(
            new GetInvoiceDraftDocumentQueryValidator(),
            _invoiceRepository,
            _projectRepository,
            _customerRepository,
            _pdfGenerator,
            InvoiceCalendar.ForEuropeBerlin());
    }

    private Invoice SeedDraft(string? address = "Musterstraße 1\n12345 Musterstadt")
    {
        var customer = _customerRepository.Seed(
            Customer.Create(leadId: 1, "M. Klein", "m.klein@example.com", "0176 1234567", address));

        _projectRepository.Seed(Project.Create(customer.Id, angebotId: 3, Money.FromExact(10_000m)), ProjectId);

        return _invoiceRepository.Seed(
            TestInvoices.AtStandardRate(ProjectId, "RE-2026-00017", DateTime.UtcNow.AddDays(14), 1_190m),
            InvoiceId);
    }

    private Task<Application.Common.Documents.RenderedDocumentFile> Preview() =>
        _handler.HandleAsync(new GetInvoiceDraftDocumentQuery(InvoiceId), CancellationToken.None);

    [Fact]
    public async Task ADraftIsRenderedAsADraftAndNothingIsIssued()
    {
        var invoice = SeedDraft();

        var file = await Preview();

        var document = Assert.Single(_pdfGenerator.RenderedInvoiceDrafts);
        Assert.Equal("RE-2026-00017", document.InvoiceNumber);
        Assert.Empty(_pdfGenerator.RenderedInvoices);
        Assert.Equal("Rechnung-RE-2026-00017-Entwurf.pdf", file.FileName);
        Assert.Equal(Domain.Enums.InvoiceStatus.Draft, invoice.Status);
        Assert.Null(invoice.DocumentFileUrl);
    }

    [Fact]
    public async Task AnIssuedInvoiceIsAConflict()
    {
        SeedDraft().Send("invoices/55/x.pdf");

        var ex = await Assert.ThrowsAsync<ConflictException>(Preview);

        Assert.Contains("RE-2026-00017", ex.Message);
        Assert.Empty(_pdfGenerator.RenderedInvoiceDrafts);
    }

    [Fact]
    public async Task AMissingAddressIsRefusedAsSendingWouldRefuseIt()
    {
        SeedDraft(address: null);

        // The factory's refusal type, which the API maps to 409 (D59) — the same as on send.
        await Assert.ThrowsAsync<InvalidOperationException>(Preview);

        Assert.Empty(_pdfGenerator.RenderedInvoiceDrafts);
    }

    [Fact]
    public async Task AnUnknownInvoiceIsNotFound()
    {
        await Assert.ThrowsAsync<NotFoundException>(Preview);
    }
}
