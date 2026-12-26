using FluentValidation;

namespace RenoTrack.Application.Angebote.Queries.GetAngebotWhatsAppMessage;

/// <summary>
/// The WhatsApp message for an Angebot that awaits the customer (<b>D163</b>). It carries the
/// customer's current link and changes nothing. Admin <c>F</c>, like sending itself.
/// </summary>
public sealed record GetAngebotWhatsAppMessageQuery(int AngebotId);

public sealed class GetAngebotWhatsAppMessageQueryValidator : AbstractValidator<GetAngebotWhatsAppMessageQuery>
{
    public GetAngebotWhatsAppMessageQueryValidator()
    {
        RuleFor(q => q.AngebotId).GreaterThan(0);
    }
}
