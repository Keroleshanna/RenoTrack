using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Angebote.Queries.GetAngebotWhatsAppMessage;

/// <summary>
/// Refused once the customer has decided, and once the link has expired. "Link erneut senden" makes a new
/// one then (D99).
/// </summary>
public sealed class GetAngebotWhatsAppMessageQueryHandler(
    IValidator<GetAngebotWhatsAppMessageQuery> validator,
    IAngebotRepository angebotRepository,
    ILeadRepository leadRepository,
    ITokenLinkRepository tokenLinkRepository,
    IWhatsAppMessageComposer composer,
    TimeProvider timeProvider) : IQueryHandler<GetAngebotWhatsAppMessageQuery, WhatsAppMessageDto>
{
    public async Task<WhatsAppMessageDto> HandleAsync(
        GetAngebotWhatsAppMessageQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var angebot = await angebotRepository.GetByIdAsync(query.AngebotId, cancellationToken)
            ?? throw new NotFoundException(nameof(Angebot), query.AngebotId);

        var document = $"Angebot {angebot.AngebotNumber}";
        if (angebot.Status != AngebotStatus.Sent)
        {
            throw CustomerLink.Unavailable(document);
        }

        var lead = await leadRepository.GetByIdAsync(angebot.LeadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), angebot.LeadId);

        var link = CustomerLink.RequireUsable(
            await tokenLinkRepository.FindCurrentForAngebotAsync(angebot.Id, cancellationToken),
            timeProvider.GetUtcNow().UtcDateTime,
            document);

        return new WhatsAppMessageDto(lead.Phone, composer.ForAngebot(angebot, lead.Name, link.Token));
    }
}
