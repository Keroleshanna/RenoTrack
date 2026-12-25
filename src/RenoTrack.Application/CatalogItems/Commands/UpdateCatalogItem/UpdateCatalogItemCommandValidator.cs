using RenoTrack.Domain.ValueObjects;
using RenoTrack.Domain.Entities;
using RenoTrack.Application.Common;
using FluentValidation;

namespace RenoTrack.Application.CatalogItems.Commands.UpdateCatalogItem;

public sealed class UpdateCatalogItemCommandValidator : AbstractValidator<UpdateCatalogItemCommand>
{
    public UpdateCatalogItemCommandValidator()
    {
        RuleFor(c => c.Id).GreaterThan(0);
        RuleFor(c => c.Title).NotEmpty().MaximumLength(CatalogItem.MaxTitleLength);
        RuleFor(c => c.DefaultSpecification).MaximumLength(CatalogItem.MaxSpecificationLength);
        RuleFor(c => c.DefaultUnitCode).NotEmpty().MaximumLength(ItemUnit.MaxCodeLength);
        RuleFor(c => c.SuggestedUnitPrice).MustBeAnAmount();
        RuleFor(c => c.UpdatedByAdminUserId).GreaterThan(0);
    }
}
