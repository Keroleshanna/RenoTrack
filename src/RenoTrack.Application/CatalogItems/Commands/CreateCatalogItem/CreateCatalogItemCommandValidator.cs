using RenoTrack.Domain.ValueObjects;
using RenoTrack.Domain.Entities;
using RenoTrack.Application.Common;
using FluentValidation;

namespace RenoTrack.Application.CatalogItems.Commands.CreateCatalogItem;

public sealed class CreateCatalogItemCommandValidator : AbstractValidator<CreateCatalogItemCommand>
{
    public CreateCatalogItemCommandValidator()
    {
        RuleFor(c => c.Title).NotEmpty().MaximumLength(CatalogItem.MaxTitleLength);
        RuleFor(c => c.DefaultSpecification).MaximumLength(CatalogItem.MaxSpecificationLength);
        RuleFor(c => c.DefaultUnitCode).NotEmpty().MaximumLength(ItemUnit.MaxCodeLength);
        RuleFor(c => c.SuggestedUnitPrice).MustBeAnAmount();
        RuleFor(c => c.CreatedByAdminUserId).GreaterThan(0);
    }
}
