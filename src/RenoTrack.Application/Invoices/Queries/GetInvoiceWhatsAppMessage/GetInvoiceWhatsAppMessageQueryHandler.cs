using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Invoices.Queries.GetInvoiceWhatsAppMessage;

/// <summary>
/// Refused for a paid or voided Invoice, which is never announced to the customer again, exactly as an
/// email retry refuses it. An expired Invoice link cannot be renewed; the Admin then sends the PDF.
/// </summary>
public sealed class GetInvoiceWhatsAppMessageQueryHandler(
    IValidator<GetInvoiceWhatsAppMessageQuery> validator,
    IInvoiceRepository invoiceRepository,
    IProjectRepository projectRepository,
    ICustomerRepository customerRepository,
    ITokenLinkRepository tokenLinkRepository,
    IWhatsAppMessageComposer composer,
    TimeProvider timeProvider) : IQueryHandler<GetInvoiceWhatsAppMessageQuery, WhatsAppMessageDto>
{
    public async Task<WhatsAppMessageDto> HandleAsync(
        GetInvoiceWhatsAppMessageQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var invoice = await invoiceRepository.GetByIdAsync(query.InvoiceId, cancellationToken)
            ?? throw new NotFoundException(nameof(Invoice), query.InvoiceId);

        var document = $"Invoice {invoice.InvoiceNumber}";
        if (invoice.Status is not (InvoiceStatus.Sent or InvoiceStatus.Overdue))
        {
            throw CustomerLink.Unavailable(document);
        }

        var project = await projectRepository.GetByIdAsync(invoice.ProjectId, cancellationToken)
            ?? throw new NotFoundException(nameof(Project), invoice.ProjectId);

        var customer = await customerRepository.GetByIdAsync(project.CustomerId, cancellationToken)
            ?? throw new NotFoundException(nameof(Customer), project.CustomerId);

        var link = CustomerLink.RequireUsable(
            await tokenLinkRepository.FindCurrentForInvoiceAsync(invoice.Id, cancellationToken),
            timeProvider.GetUtcNow().UtcDateTime,
            document);

        return new WhatsAppMessageDto(customer.Phone, composer.ForInvoice(invoice, customer.Name, link.Token));
    }
}
