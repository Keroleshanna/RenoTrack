using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Angebote;

/// <summary>
/// Copies an Angebot's sections and items into another one. Shared by "duplicate" and "revise".
/// </summary>
internal static class AngebotTreeCopy
{
    /// <summary>
    /// Rebuilds the tree through the aggregate's public API rather than cloning objects, so the copy
    /// is subject to every guard and recalculation a hand-built Angebot is.
    /// </summary>
    public static void CopyTree(Angebot source, Angebot target)
    {
        foreach (var section in source.Sections.OrderBy(s => s.SortOrder).ThenBy(s => s.Id))
        {
            var copiedSection = target.AddSection(section.Title, section.SortOrder);

            foreach (var item in section.Items)
            {
                target.AddItemToSection(
                    copiedSection,
                    item.Description,
                    item.Quantity,
                    item.Unit,
                    item.UnitPrice,
                    item.VatRate,
                    item.Specification,
                    item.CatalogItemId);
            }
        }
    }
}
