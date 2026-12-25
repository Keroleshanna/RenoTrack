using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Search;
using RenoTrack.Application.Tests.Fakes;

namespace RenoTrack.Application.Tests.Search;

/// <summary>What matters is the scope each list is asked with, and that nothing extra is asked (D134).</summary>
public sealed class GlobalSearchQueryHandlerTests
{
    private readonly FakeLeadQueries _leads = new();
    private readonly FakeAngebotQueries _angebote = new();
    private readonly FakeProjectQueries _projects = new();
    private readonly FakeInvoiceQueries _invoices = new();

    private GlobalSearchQueryHandler Handler() => new(
        new GlobalSearchQueryValidator(), _leads, _angebote, _projects, _invoices,
        TimeProvider.System, InvoiceCalendar.ForEuropeBerlin());

    [Fact]
    public async Task An_admin_searches_everything_unscoped()
    {
        var result = await Handler().HandleAsync(new GlobalSearchQuery("Klein", null), default);

        Assert.NotNull(result.Invoices);
        Assert.Equal((null, "Klein", GlobalSearchQueryHandler.HitsPerKind), Assert.Single(_leads.Calls));
        Assert.Null(Assert.Single(_angebote.PagedCalls).RequestingInspectorId);
        Assert.Equal(["Klein"], _angebote.SearchTerms);
        Assert.Equal(["Klein"], _projects.SearchTerms);
        Assert.Null(Assert.Single(_projects.PagedScopes));
        Assert.Equal("Klein", Assert.Single(_invoices.PagedCalls).SearchTerm);
    }

    [Fact]
    public async Task An_inspector_searches_their_own_work_and_no_invoices()
    {
        var result = await Handler().HandleAsync(new GlobalSearchQuery("Klein", 5), default);

        Assert.Null(result.Invoices);
        Assert.Empty(_invoices.PagedCalls);
        Assert.Equal(5, Assert.Single(_leads.Calls).AssignedInspectorId);
        Assert.Equal(5, Assert.Single(_angebote.PagedCalls).RequestingInspectorId);
        Assert.Equal(5, Assert.Single(_projects.PagedScopes));
    }

    [Theory]
    [InlineData("")]
    [InlineData(" a ")]
    [InlineData(null)]
    public async Task A_term_that_is_no_search_yet_is_refused(string? term)
    {
        await Assert.ThrowsAsync<ValidationException>(
            () => Handler().HandleAsync(new GlobalSearchQuery(term!, null), default));
        Assert.Empty(_leads.Calls);
    }
}
