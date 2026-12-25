using FluentValidation;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Common;

/// <summary>
/// Bounds that catch a slipped key before it reaches the database (CLAUDE.md §5, shape only).
/// </summary>
/// <remarks>
/// A quantity or price beyond what <c>decimal(18,2)</c> can hold used to surface as a 500. These limits
/// are far above any real renovation job; they are a sanity check and not a business rule, so they live
/// here and not on the entity, where they would also run on every read.
/// </remarks>
internal static class AmountLimits
{
    public const decimal MaxQuantity = 999_999.99m;
    public const decimal MaxAmount = 99_999_999.99m;

    public static IRuleBuilderOptions<T, decimal> MustBeAQuantity<T>(this IRuleBuilder<T, decimal> rule) =>
        rule.GreaterThan(0)
            .LessThanOrEqualTo(MaxQuantity)
            .Must(value => decimal.Round(value, AngebotItem.QuantityDecimals) == value)
            .WithMessage($"'{{PropertyName}}' must have at most {AngebotItem.QuantityDecimals} decimal places.");

    /// <summary>An amount of money: not negative, whole cents, and within what a column holds.</summary>
    public static IRuleBuilderOptions<T, decimal> MustBeAnAmount<T>(this IRuleBuilder<T, decimal> rule) =>
        rule.GreaterThanOrEqualTo(0)
            .LessThanOrEqualTo(MaxAmount)
            .Must(value => decimal.Round(value, 2) == value)
            .WithMessage("'{PropertyName}' must not have fractions of a cent.");
}
