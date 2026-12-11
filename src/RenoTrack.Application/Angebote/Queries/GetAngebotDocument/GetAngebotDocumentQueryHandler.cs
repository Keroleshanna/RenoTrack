using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Documents;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Angebote.Queries.GetAngebotDocument;

/// <summary>
/// Renders an Angebot as a PDF. Nothing is stored and no status changes: downloading an offer is
/// not sending it, and not a business milestone (CLAUDE.md §10), so it is not audited either.
/// </summary>
/// <remarks>
/// The date printed is the day the offer was sent, once it has been; before that, today. A draft
/// (not yet approved internally) is marked as one by <see cref="AngebotDocumentFactory"/>.
/// </remarks>
public sealed class GetAngebotDocumentQueryHandler(
    IValidator<GetAngebotDocumentQuery> validator,
    IAngebotRepository angebotRepository,
    ILeadRepository leadRepository,
    IOwnershipValidator ownershipValidator,
    IPdfGenerator pdfGenerator,
    InvoiceCalendar calendar,
    TimeProvider timeProvider) : IQueryHandler<GetAngebotDocumentQuery, RenderedDocumentFile>
{
    public async Task<RenderedDocumentFile> HandleAsync(
        GetAngebotDocumentQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var angebot = await angebotRepository.GetByIdAsync(query.AngebotId, cancellationToken)
            ?? throw new NotFoundException(nameof(Angebot), query.AngebotId);

        // Null means Admin, who may read any Angebot (CLAUDE.md §16).
        if (query.RequestingInspectorId is { } inspectorId)
        {
            ownershipValidator.EnsureAngebotOwnership(angebot, inspectorId);
        }

        var lead = await leadRepository.GetByIdAsync(angebot.LeadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), angebot.LeadId);

        var issuedOn = calendar.DateOf(angebot.SentAt ?? timeProvider.GetUtcNow().UtcDateTime);
        var document = AngebotDocumentFactory.Create(angebot, lead, issuedOn);

        return new RenderedDocumentFile(
            AngebotDocumentFileName.For(angebot.AngebotNumber, document.IsDraft),
            pdfGenerator.RenderAngebot(document));
    }
}
