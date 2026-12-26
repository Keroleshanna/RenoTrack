using FluentValidation;

namespace RenoTrack.Application.Invoices.Queries.GetInvoiceWhatsAppMessage;

/// <summary>
/// The WhatsApp message for an Invoice that awaits payment (<b>D163</b>). It carries the
/// customer's current link and changes nothing. Admin <c>F</c>, like sending itself.
/// </summary>
public sealed record GetInvoiceWhatsAppMessageQuery(int InvoiceId);

public sealed class GetInvoiceWhatsAppMessageQueryValidator : AbstractValidator<GetInvoiceWhatsAppMessageQuery>
{
    public GetInvoiceWhatsAppMessageQueryValidator()
    {
        RuleFor(q => q.InvoiceId).GreaterThan(0);
    }
}
