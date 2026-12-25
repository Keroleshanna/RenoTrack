using RenoTrack.Domain.ValueObjects;
using RenoTrack.Domain.Entities;
using RenoTrack.Application.Common;
using FluentValidation;

namespace RenoTrack.Application.Angebote.Commands.AddAngebotItem;

public sealed class AddAngebotItemCommandValidator : AbstractValidator<AddAngebotItemCommand>
{
    public AddAngebotItemCommandValidator()
    {
        RuleFor(c => c.AngebotId).GreaterThan(0);
        RuleFor(c => c.SectionId).GreaterThan(0);
        RuleFor(c => c.ExpectedVersion).GreaterThanOrEqualTo(0);
        RuleFor(c => c.RequestingInspectorId).GreaterThan(0).When(c => c.RequestingInspectorId is not null);
        RuleFor(c => c.PerformedByUserId).GreaterThan(0);
        RuleFor(c => c.Quantity).MustBeAQuantity();
        RuleFor(c => c.UnitPrice).MustBeAnAmount();
        RuleFor(c => c.Specification).MaximumLength(AngebotItem.MaxSpecificationLength);
        RuleFor(c => c.VatRate).IsInEnum();
        RuleFor(c => c.CatalogItemId).GreaterThan(0).When(c => c.CatalogItemId is not null);

        // Custom path only — the Catalog path derives these from the loaded CatalogItem instead.
        When(c => c.CatalogItemId is null, () =>
        {
            RuleFor(c => c.Description).NotEmpty().MaximumLength(AngebotItem.MaxDescriptionLength);
            RuleFor(c => c.UnitCode).NotEmpty().MaximumLength(ItemUnit.MaxCodeLength);
        });
    }
}
