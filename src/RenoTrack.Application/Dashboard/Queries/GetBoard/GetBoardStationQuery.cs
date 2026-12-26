using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Dashboard.Dtos;

namespace RenoTrack.Application.Dashboard.Queries.GetBoard;

/// <summary>Everybody at one station, for the "+N" behind the marks.</summary>
/// <param name="RequestingInspectorId">See <see cref="GetBoardQuery"/>.</param>
public sealed record GetBoardStationQuery(
    BoardStation Station,
    int? RequestingInspectorId,
    int Page = Pagination.FirstPage,
    int PageSize = Pagination.DefaultPageSize);

public sealed class GetBoardStationQueryValidator : AbstractValidator<GetBoardStationQuery>
{
    public GetBoardStationQueryValidator()
    {
        RuleFor(q => q.Station).IsInEnum();
        RuleFor(q => q.Page).GreaterThanOrEqualTo(Pagination.FirstPage);
        RuleFor(q => q.PageSize).InclusiveBetween(1, Pagination.MaxPageSize);
    }
}

public sealed class GetBoardStationQueryHandler(
    IValidator<GetBoardStationQuery> validator,
    BoardReader reader) : IQueryHandler<GetBoardStationQuery, PagedResult<BoardItemDto>>
{
    public async Task<PagedResult<BoardItemDto>> HandleAsync(
        GetBoardStationQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var items = (await reader.ReadAsync(query.RequestingInspectorId, cancellationToken))
            .Where(item => item.Station == query.Station)
            .ToList();

        return new PagedResult<BoardItemDto>(
            [.. items.Skip((query.Page - Pagination.FirstPage) * query.PageSize).Take(query.PageSize)],
            query.Page,
            query.PageSize,
            items.Count);
    }
}
