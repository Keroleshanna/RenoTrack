using FluentValidation;
using RenoTrack.Application.Angebote.Queries.GetPublicAngebotByToken;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Documents;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Angebote.Queries.GetPublicAngebotDocumentByToken;

/// <summary>
/// Renders the customer the Angebot their link shows (<b>D155</b>).
/// </summary>
/// <remarks>
/// <para>
/// <b>The token checks are the page's own</b>, so the page and its download never disagree about a
/// link: an unknown token and a token for something else are one 404, a lapsed link is a 410, and a
/// link that already carried a decision still works, because reading stays allowed (BR-4).
/// </para>
/// <para>
/// <b>A download is a read.</b> It consumes nothing and is no audit milestone, so this handler holds
/// no unit of work. The document prints the Lead's address, which the page does not show; whoever
/// holds the link already holds the email that carried the same PDF.
/// </para>
/// </remarks>
public sealed class GetPublicAngebotDocumentByTokenQueryHandler(
    IValidator<GetPublicAngebotDocumentByTokenQuery> validator,
    ITokenLinkRepository tokenLinkRepository,
    IAngebotRepository angebotRepository,
    ILeadRepository leadRepository,
    AngebotPdfRenderer pdfRenderer) : IQueryHandler<GetPublicAngebotDocumentByTokenQuery, RenderedDocumentFile>
{
    public async Task<RenderedDocumentFile> HandleAsync(
        GetPublicAngebotDocumentByTokenQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var tokenLink = await tokenLinkRepository.FindByTokenAsync(query.Token, cancellationToken);

        if (tokenLink is null || tokenLink.EntityType != TokenLinkEntityType.Angebot)
        {
            throw new NotFoundException(GetPublicAngebotByTokenQueryHandler.NotValidMessage);
        }

        if (tokenLink.IsExpired(DateTime.UtcNow))
        {
            throw new GoneException("This link has expired and can no longer be used.");
        }

        var angebot = await angebotRepository.GetByIdAsync(tokenLink.EntityId, cancellationToken)
            ?? throw new NotFoundException(GetPublicAngebotByTokenQueryHandler.NotValidMessage);

        var lead = await leadRepository.GetByIdAsync(angebot.LeadId, cancellationToken)
            ?? throw new NotFoundException(GetPublicAngebotByTokenQueryHandler.NotValidMessage);

        return pdfRenderer.Render(angebot, lead);
    }
}
