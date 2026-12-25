using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Projects;
using RenoTrack.Application.Projects.Dtos;
using RenoTrack.Application.Projects.Queries.GetProjectById;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Application.Tests.Fakes;

namespace RenoTrack.Application.Tests.Projects.Queries.GetProjectById;

public class GetProjectByIdQueryHandlerTests
{
    private readonly FakeProjectQueries _projectQueries = new();
    private readonly FakeLeadRepository _leads = new();
    private readonly GetProjectByIdQueryHandler _handler;

    public GetProjectByIdQueryHandlerTests()
    {
        _handler = new GetProjectByIdQueryHandler(
            new GetProjectByIdQueryValidator(), _projectQueries,
            new ProjectAccess(_projectQueries, _leads, new OwnershipValidator()), TimeProvider.System, InvoiceCalendar.ForEuropeBerlin());
    }

    private static ProjectDetailDto Detail(int id = 1) => new(
        id, ProjectStatus.Active, 25_673.36m, DateTime.UtcNow, null,
        CustomerId: 7, CustomerName: "M. Klein",
        LeadId: 3, InspectionId: 9, AngebotId: 42, AngebotNumber: "ANG-2026-00042",
        AlreadyInvoiced: 8_000m, Remaining: 17_673.36m,
        Invoices:
        [
            new ProjectInvoiceDto(11, "RE-2026-00017", 8_000m, InvoiceStatus.Sent, new DateTime(2026, 8, 15), "Abschlag 1", HasDocument: true, IsOverdue: false),
        ]);

    [Fact]
    public async Task AnExistingProjectIsReturned()
    {
        _projectQueries.Seed(Detail(id: 5));

        var result = await _handler.HandleAsync(new GetProjectByIdQuery(5, null), CancellationToken.None);

        Assert.Equal(5, result.Id);
        Assert.Equal("M. Klein", result.CustomerName);
        Assert.Equal("ANG-2026-00042", result.AngebotNumber);
        Assert.Equal(25_673.36m, result.AgreedTotal);
    }

    [Fact]
    public async Task AMissingProjectThrowsNotFound()
    {
        await Assert.ThrowsAsync<NotFoundException>(
            () => _handler.HandleAsync(new GetProjectByIdQuery(404, null), CancellationToken.None));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public async Task AMalformedIdFailsValidation(int id)
    {
        await Assert.ThrowsAsync<ValidationException>(
            () => _handler.HandleAsync(new GetProjectByIdQuery(id, null), CancellationToken.None));
    }

    /// <summary>D150: the Lead's assigned Inspector reads the Project, a colleague is refused.</summary>
    [Fact]
    public async Task AnInspectorReadsOnlyTheProjectOfTheirOwnLead()
    {
        _projectQueries.Seed(Detail(id: 5));
        var lead = Lead.Create("M. Klein", "0176 1", null, LeadSource.Phone);
        lead.AssignInspector(8);
        _projectQueries.LeadIds[5] = _leads.Seed(lead).Id;

        Assert.NotNull(await _handler.HandleAsync(new GetProjectByIdQuery(5, 8), CancellationToken.None));
        await Assert.ThrowsAsync<ForbiddenException>(
            () => _handler.HandleAsync(new GetProjectByIdQuery(5, 9), CancellationToken.None));
    }

    [Fact]
    public async Task AnUnknownProjectIsNotFoundForAnInspectorToo()
    {
        await Assert.ThrowsAsync<NotFoundException>(
            () => _handler.HandleAsync(new GetProjectByIdQuery(404, 8), CancellationToken.None));
    }

    /// <summary>
    /// FR-7.4's invoice portion, added in Phase 8 Slice 6, passes through untouched — the handler
    /// neither recomputes the figures nor filters the list. Both belong to the query implementation,
    /// which is tested against real SQL in <c>ProjectQueriesTests</c>.
    /// </summary>
    [Fact]
    public async Task TheInvoicePortionIsReturnedUnchanged()
    {
        _projectQueries.Seed(Detail(id: 5));

        var result = await _handler.HandleAsync(new GetProjectByIdQuery(5, null), CancellationToken.None);

        Assert.Equal(8_000m, result.AlreadyInvoiced);
        Assert.Equal(17_673.36m, result.Remaining);
        var invoice = Assert.Single(result.Invoices);
        Assert.Equal("RE-2026-00017", invoice.InvoiceNumber);
        Assert.Equal(InvoiceStatus.Sent, invoice.Status);
    }

    /// <summary>
    /// The invoice rows carry E1's four columns, the id the "Mark Paid" button needs and — since
    /// Phase 14 Slice 2 (D111) — the invoice's description, which is how several invoices against
    /// one Project are told apart — and, since Phase 14 Slice 3a (D113), a bare <c>HasDocument</c>
    /// flag so an Admin's row can offer the archived PDF. Nothing more: no net/VAT split, no issue
    /// date, no void reason, no payments, and never the storage key or the customer's address, since
    /// this read is Inspector-visible. Pinned by property name so an added field is a deliberate,
    /// reviewed change rather than a quiet one.
    /// </summary>
    [Fact]
    public void AnInvoiceRowExposesOnlyWhatWireframeE1Renders()
    {
        var properties = typeof(ProjectInvoiceDto)
            .GetProperties()
            .Select(p => p.Name)
            .OrderBy(name => name)
            .ToArray();

        Assert.Equal(
            ["Description", "DueDate", "GrossAmount", "HasDocument", "Id", "InvoiceNumber", "IsOverdue", "Status"],
            properties);
    }
}
