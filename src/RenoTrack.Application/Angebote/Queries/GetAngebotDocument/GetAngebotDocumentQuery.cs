using FluentValidation;

namespace RenoTrack.Application.Angebote.Queries.GetAngebotDocument;

/// <summary>
/// An Angebot as a PDF, rendered on request so the company can send it from its own mailbox.
/// Readable by exactly who may read the Angebot itself: an Admin any, an Inspector only their own
/// (<c>RequestingInspectorId</c>, null for an Admin — the same shape as <c>GetAngebotByIdQuery</c>).
/// </summary>
public sealed record GetAngebotDocumentQuery(int AngebotId, int? RequestingInspectorId);

public sealed class GetAngebotDocumentQueryValidator : AbstractValidator<GetAngebotDocumentQuery>
{
    public GetAngebotDocumentQueryValidator()
    {
        RuleFor(q => q.AngebotId).GreaterThan(0);
    }
}
