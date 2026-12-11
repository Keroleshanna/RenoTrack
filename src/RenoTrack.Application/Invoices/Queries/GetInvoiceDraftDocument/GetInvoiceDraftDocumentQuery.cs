using FluentValidation;

namespace RenoTrack.Application.Invoices.Queries.GetInvoiceDraftDocument;

/// <summary>
/// A preview PDF of a <c>Draft</c> Invoice, marked <c>ENTWURF</c>. Admin only, like every invoice
/// document (`PermissionMatrix.md` §5, D112); the role gate is the controller's, so the query carries
/// no caller identity (CLAUDE.md §16).
/// </summary>
public sealed record GetInvoiceDraftDocumentQuery(int InvoiceId);

public sealed class GetInvoiceDraftDocumentQueryValidator : AbstractValidator<GetInvoiceDraftDocumentQuery>
{
    public GetInvoiceDraftDocumentQueryValidator()
    {
        RuleFor(q => q.InvoiceId).GreaterThan(0);
    }
}
