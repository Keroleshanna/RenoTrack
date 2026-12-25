using RenoTrack.Application.Common;
using RenoTrack.Application.Leads;
using RenoTrack.Application.Leads.Dtos;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Fakes;

public sealed class FakeLeadQueries : ILeadQueries
{
    public List<(int? AssignedInspectorId, string? SearchTerm, int PageSize)> Calls { get; } = [];

    public Task<PagedResult<LeadDto>> GetPagedAsync(
        LeadStatus? status,
        int? assignedInspectorId,
        DateTime? createdFrom,
        DateTime? createdTo,
        string? searchTerm,
        int page,
        int pageSize,
        CancellationToken cancellationToken)
    {
        Calls.Add((assignedInspectorId, searchTerm, pageSize));
        return Task.FromResult(new PagedResult<LeadDto>([], page, pageSize, 0));
    }
}
