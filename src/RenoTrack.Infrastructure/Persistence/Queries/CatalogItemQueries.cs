using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.CatalogItems;
using RenoTrack.Application.CatalogItems.Dtos;
using RenoTrack.Application.Common;

namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <summary>
/// A query implementation (not a repository) — projects directly to CatalogItemDto inline in the
/// Select, rather than via CatalogItemMappingExtensions.ToDto(), so EF Core translates the whole
/// query into a single SQL SELECT with no full-entity materialization. AsNoTracking(): a pure read
/// with no follow-up mutation, so change tracking adds nothing. No IUnitOfWork dependency — nothing
/// here is ever committed. BR-12/D37: always excludes retired items, with no flag to include them —
/// this is the only place IsRetired is ever filtered (CatalogItemRepository.GetByIdAsync
/// deliberately does not, per BR-14/D38).
/// </summary>
public sealed class CatalogItemQueries(RenoTrackDbContext dbContext) : ICatalogItemQueries
{
    public async Task<PagedResult<CatalogItemDto>> SearchAsync(
        string? searchTerm,
        CatalogItemSort sort,
        int page,
        int pageSize,
        CancellationToken cancellationToken)
    {
        var query = dbContext.CatalogItems
            .AsNoTracking()
            .Where(c => !c.IsRetired);

        if (SearchPattern.Contains(searchTerm) is { } pattern)
        {
            // EF.Functions.Like rather than string.Contains, so matching uses the column's own
            // collation — case-insensitive on this database — instead of depending on how the
            // provider happens to translate a .NET string comparison.
            query = query.Where(c =>
                EF.Functions.Like(c.Title, pattern, SearchPattern.Escape)
                || (c.DefaultSpecification != null && EF.Functions.Like(c.DefaultSpecification, pattern, SearchPattern.Escape)));
        }

        // Counted before paging, so the total reflects the filter rather than the page.
        var totalCount = await query.CountAsync(cancellationToken);

        // Ordering is not optional — Skip/Take over an unordered query can repeat or omit rows
        // between pages. Title is the picker's own order (Wireframe D2); Id breaks ties, since
        // titles are not unique.
        var ordered = sort == CatalogItemSort.MostUsed
            ? query
                .OrderByDescending(c => dbContext.Angebote
                    .SelectMany(a => a.Sections)
                    .SelectMany(s => s.Items)
                    .Count(i => i.CatalogItemId == c.Id))
                .ThenBy(c => c.Title)
            : query.OrderBy(c => c.Title);

        var items = await ordered
            .ThenBy(c => c.Id)
            .Skip((page - Pagination.FirstPage) * pageSize)
            .Take(pageSize)
            .Select(c => new CatalogItemDto(
                c.Id,
                c.Title,
                c.DefaultSpecification,
                c.DefaultUnit.Code,
                c.SuggestedUnitPrice.Amount,
                c.CreatedFromAngebotItemId,
                c.IsRetired,
                c.CreatedAt))
            .ToListAsync(cancellationToken);

        return new PagedResult<CatalogItemDto>(items, page, pageSize, totalCount);
    }

    /// <inheritdoc />
    /// <remarks>
    /// <b>Retired entries count.</b> The question is whether this line has already been contributed
    /// to the Catalog, and retiring the resulting entry does not un-contribute it — BR-12 keeps the
    /// row precisely so its history survives. Filtering retired entries out here would put "save as
    /// Catalog item" back on offer for a line that already produced one, which is the defect this
    /// method exists to fix.
    /// </remarks>
    public async Task<IReadOnlySet<int>> GetAngebotItemIdsWithCatalogEntryAsync(
        IReadOnlyCollection<int> angebotItemIds,
        CancellationToken cancellationToken)
    {
        if (angebotItemIds.Count == 0)
        {
            return new HashSet<int>();
        }

        var matches = await dbContext.CatalogItems
            .AsNoTracking()
            .Where(c => c.CreatedFromAngebotItemId != null
                && angebotItemIds.Contains(c.CreatedFromAngebotItemId.Value))
            .Select(c => c.CreatedFromAngebotItemId!.Value)
            .ToListAsync(cancellationToken);

        return matches.ToHashSet();
    }
}
