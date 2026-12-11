using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Documents;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Invoices.Queries.GetInvoiceDraftDocument;

/// <summary>
/// Renders a preview of a <c>Draft</c> Invoice, watermarked <c>ENTWURF</c>.
/// </summary>
/// <remarks>
/// <para>
/// <b>Draft only.</b> Once an invoice is sent, its archived document is the invoice (BR-15) and is
/// served by <c>GetInvoiceDocumentQuery</c>; a second rendering of an issued invoice would be a
/// different file claiming to be the same one. So anything but <c>Draft</c> is a 409.
/// </para>
/// <para>
/// <b>Nothing is stored and nothing changes.</b> The document is assembled by the same
/// <see cref="InvoiceDocumentFactory"/> as the real one, so a preview refuses exactly what sending
/// would refuse — a missing address or description surfaces here first, as the same 409.
/// </para>
/// </remarks>
public sealed class GetInvoiceDraftDocumentQueryHandler(
    IValidator<GetInvoiceDraftDocumentQuery> validator,
    IInvoiceRepository invoiceRepository,
    IProjectRepository projectRepository,
    ICustomerRepository customerRepository,
    IPdfGenerator pdfGenerator,
    InvoiceCalendar invoiceCalendar) : IQueryHandler<GetInvoiceDraftDocumentQuery, RenderedDocumentFile>
{
    public async Task<RenderedDocumentFile> HandleAsync(
        GetInvoiceDraftDocumentQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var invoice = await invoiceRepository.GetByIdAsync(query.InvoiceId, cancellationToken)
            ?? throw new NotFoundException(nameof(Invoice), query.InvoiceId);

        if (invoice.Status != InvoiceStatus.Draft)
        {
            throw new ConflictException(
                $"Invoice {invoice.InvoiceNumber} has already been issued; its archived document is the invoice.");
        }

        var project = await projectRepository.GetByIdAsync(invoice.ProjectId, cancellationToken)
            ?? throw new NotFoundException(nameof(Project), invoice.ProjectId);

        var customer = await customerRepository.GetByIdAsync(project.CustomerId, cancellationToken)
            ?? throw new NotFoundException(nameof(Customer), project.CustomerId);

        var document = InvoiceDocumentFactory.Create(invoice, customer, invoiceCalendar);
        var fileName = InvoiceDocumentFileName.For(invoice.InvoiceNumber).Replace(".pdf", "-Entwurf.pdf", StringComparison.Ordinal);

        return new RenderedDocumentFile(fileName, pdfGenerator.RenderInvoiceDraft(document));
    }
}
