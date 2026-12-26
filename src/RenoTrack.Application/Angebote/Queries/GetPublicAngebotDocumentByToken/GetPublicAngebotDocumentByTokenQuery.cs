using FluentValidation;

namespace RenoTrack.Application.Angebote.Queries.GetPublicAngebotDocumentByToken;

/// <summary>
/// The Angebot behind a customer's link as a PDF (<b>D155</b>). Possession of the token is the whole
/// authorisation model (Architecture.md §7.2), so this query carries no caller identity.
/// </summary>
public sealed record GetPublicAngebotDocumentByTokenQuery(string Token);

public sealed class GetPublicAngebotDocumentByTokenQueryValidator
    : AbstractValidator<GetPublicAngebotDocumentByTokenQuery>
{
    public GetPublicAngebotDocumentByTokenQueryValidator()
    {
        RuleFor(q => q.Token).NotEmpty();
    }
}
