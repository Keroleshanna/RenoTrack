using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using RenoTrack.Application.Accounts.Commands.ChangeOwnPassword;
using RenoTrack.Application.Accounts.Commands.CreateInspectorAccount;
using RenoTrack.Application.Accounts.Commands.DeactivateStaffAccount;
using RenoTrack.Application.Accounts.Commands.RemoveStaffAccount;
using RenoTrack.Application.Accounts.Commands.ReactivateStaffAccount;
using RenoTrack.Application.Accounts.Commands.ResetStaffPassword;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Accounts.Queries.GetInspectorOpenWork;
using RenoTrack.Application.Accounts.Queries.GetStaffAccounts;
using RenoTrack.Application.Angebote.Commands.AddAngebotItem;
using RenoTrack.Application.Angebote.Commands.AddAngebotSection;
using RenoTrack.Application.Angebote.Commands.ApproveAngebot;
using RenoTrack.Application.Angebote.Commands.CreateAngebot;
using RenoTrack.Application.Angebote.Commands.DuplicateAngebot;
using RenoTrack.Application.Angebote.Commands.RecordAngebotDecision;
using RenoTrack.Application.Angebote.Commands.RequestAngebotChanges;
using RenoTrack.Application.Angebote.Commands.ResendAngebot;
using RenoTrack.Application.Angebote.Commands.ReturnAngebotForCorrection;
using RenoTrack.Application.Angebote.Commands.SendAngebot;
using RenoTrack.Application.Angebote.Commands.MarkAngebotSent;
using RenoTrack.Application.Angebote.Commands.ReviseAngebot;
using RenoTrack.Application.Angebote.Commands.RecordAngebotDecisionByStaff;
using RenoTrack.Application.Angebote.Commands.RemoveAngebotItem;
using RenoTrack.Application.Angebote.Commands.UpdateAngebotItem;
using RenoTrack.Application.Angebote.Commands.RemoveAngebotSection;
using RenoTrack.Application.Angebote.Queries.GetAngebotById;
using RenoTrack.Application.Angebote.Queries.GetAngebote;
using RenoTrack.Application.Angebote.Queries.GetAngebotReviewComments;
using RenoTrack.Application.Angebote.Queries.GetLeadAngebote;
using RenoTrack.Application.Angebote.Queries.GetPublicAngebotByToken;
using RenoTrack.Application.Angebote.Commands.SubmitAngebotForReview;
using RenoTrack.Application.Angebote.Dtos;
using RenoTrack.Application.Angebote.Queries.GetPublicAngebotDocumentByToken;
using RenoTrack.Application.CatalogItems.Commands.CreateCatalogItem;
using RenoTrack.Application.CatalogItems.Commands.RetireCatalogItem;
using RenoTrack.Application.CatalogItems.Commands.SaveAngebotItemAsCatalogItem;
using RenoTrack.Application.CatalogItems.Commands.UpdateCatalogItem;
using RenoTrack.Application.CatalogItems.Dtos;
using RenoTrack.Application.CatalogItems.Queries.SearchCatalogItems;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Application.Customers.Commands.CorrectCustomerAddress;
using RenoTrack.Application.Customers.Dtos;
using RenoTrack.Application.Customers.Queries.GetCustomerById;
using RenoTrack.Application.Inspections.Commands.AddPhotosFromNotebook;
using RenoTrack.Application.Invoices.Commands.CreateInvoice;
using RenoTrack.Application.Invoices.Commands.RecordPayment;
using RenoTrack.Application.Invoices.Commands.SendInvoice;
using RenoTrack.Application.Invoices.Commands.VoidInvoice;
using RenoTrack.Application.Invoices.Queries.GetInvoiceDocument;
using RenoTrack.Application.Common.Documents;
using RenoTrack.Application.Invoices.Queries.GetInvoiceDraftDocument;
using RenoTrack.Application.Angebote.Queries.GetAngebotDocument;
using RenoTrack.Application.Angebote.Queries.GetAngebotWhatsAppMessage;
using RenoTrack.Application.Invoices.Queries.GetInvoiceWhatsAppMessage;
using RenoTrack.Application.Invoices.Queries.GetInvoices;
using RenoTrack.Application.Invoices.Queries.GetReceivables;
using RenoTrack.Application.Invoices.Queries.GetPublicInvoiceByToken;
using RenoTrack.Application.Invoices.Queries.GetPublicInvoiceDocumentByToken;
using RenoTrack.Application.Invoices.Dtos;
using RenoTrack.Application.Notebooks;
using RenoTrack.Application.Notebooks.Commands.AddNotebookPhoto;
using RenoTrack.Application.Notebooks.Commands.RemoveNotebookPhoto;
using RenoTrack.Application.Notebooks.Commands.SaveNotebookText;
using RenoTrack.Application.Notebooks.Dtos;
using RenoTrack.Application.Notebooks.Queries.GetLeadNotebook;
using RenoTrack.Application.Notebooks.Queries.GetNotebookPhoto;
using RenoTrack.Application.Projects;
using RenoTrack.Application.Projects.Commands.CompleteProject;
using RenoTrack.Application.Projects.Commands.ConvertAngebotToProject;
using RenoTrack.Application.Projects.Commands.PutProjectOnHold;
using RenoTrack.Application.Projects.Commands.ResumeProject;
using RenoTrack.Application.Projects.Queries.GetProjectById;
using RenoTrack.Application.Projects.Queries.GetProjects;
using RenoTrack.Application.Projects.Queries.GetProjectInvoiceBalance;
using RenoTrack.Application.Projects.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Dashboard.Dtos;
using RenoTrack.Application.Dashboard.Queries.GetBoard;
using RenoTrack.Application.Dashboard.Queries.GetDashboardSummary;
using RenoTrack.Application.Inspections.Commands.CompleteInspection;
using RenoTrack.Application.Inspections.Commands.ReassignInspection;
using RenoTrack.Application.Inspections.Commands.ReopenInspection;
using RenoTrack.Application.Inspections.Commands.RescheduleInspection;
using RenoTrack.Application.Inspections.Commands.ScheduleInspection;
using RenoTrack.Application.Inspections.Commands.UpdateInspectionNotes;
using RenoTrack.Application.Inspections.Commands.UploadInspectionPhoto;
using RenoTrack.Application.Inspections.Dtos;
using RenoTrack.Application.Leads.Commands.AssignLeadInspector;
using RenoTrack.Application.Leads.Commands.CreateLead;
using RenoTrack.Application.Leads.Commands.DisqualifyLead;
using RenoTrack.Application.Leads.Commands.UpdateLeadContactDetails;
using RenoTrack.Application.Leads.Commands.UpdateLeadNotes;
using RenoTrack.Application.Leads.Dtos;
using RenoTrack.Application.Inspections.Queries.GetInspectionPhotos;
using RenoTrack.Application.Inspections.Queries.GetInspections;
using RenoTrack.Application.Leads.Queries.GetLeadById;
using RenoTrack.Application.Leads.Queries.GetLeads;
using RenoTrack.Application.Leads.Queries.GetLeadTimeline;
using RenoTrack.Application.Search;
using RenoTrack.Application.Angebote.Commands.UpdateAngebotSection;
using RenoTrack.Application.Invoices.Queries.GetInvoiceExport;

namespace RenoTrack.Application;

/// <summary>
/// The composition root for the Application layer. It registers Application services only —
/// validators, command/query handlers, and services whose implementation lives in this project —
/// and depends solely on dependency-injection abstractions.
/// </summary>
/// <remarks>
/// <para>
/// <b>Do not add hosting or configuration concerns here.</b> This file must not take an
/// <c>IConfiguration</c>, read environment variables, touch the file system, or reference anything
/// from ASP.NET Core or the generic host. Those belong to <c>AddInfrastructure()</c> (which does
/// legitimately need configuration, for the connection string) or to <c>Program.cs</c>. Keeping
/// this layer's only package dependencies to FluentValidation and
/// <c>Microsoft.Extensions.DependencyInjection.Abstractions</c> is what keeps the Application layer
/// testable without a host, which is the entire reason <c>RenoTrack.Application.Tests</c> can run
/// against hand-written fakes with no framework involved.
/// </para>
/// <para>
/// <b>Every registration is explicit — no assembly scanning.</b> This is deliberate and matches
/// <c>AddInfrastructure()</c>: the list doubles as a readable inventory of every use case the
/// application supports, and it keeps reflective magic out of production code, consistent with this
/// project's rejection of MediatR (D22) and of generic catch-all abstractions (D28). The obvious
/// risk — adding a handler and forgetting to register it — is covered instead by
/// <c>RenoTrack.Api.Tests</c>' <c>DependencyInjectionTests</c>, which reflects over this assembly
/// and asserts that every handler and validator it finds actually resolves. Reflection in the test,
/// explicit registration in production (CLAUDE.md §14 sanctions the former, not the latter).
/// </para>
/// <para>
/// <b>Every registration is Scoped</b>, matching <c>AddInfrastructure()</c>'s uniform lifetime rule.
/// Handlers must be Scoped because they depend on Scoped repositories and the Scoped
/// <c>DbContext</c>. Validators and <c>OwnershipValidator</c> are stateless and would be safe as
/// Singletons today, but one uniform rule removes a whole class of captive-dependency mistakes
/// before it can happen — the same reasoning that kept Infrastructure's dependency-free
/// placeholders Scoped rather than Singleton (D48).
/// </para>
/// <para>
/// <b>Ordering rule, applied identically in every category below:</b> registrations are grouped by
/// feature in business-workflow order — Lead, Inspection, Angebot, CatalogItem — and within each
/// feature they follow that feature's own workflow order (e.g. an Angebot is created, then built
/// up with sections and items, then submitted, then approved or returned). Deliberately not
/// alphabetical: reading this file top to bottom should trace the same path a Lead takes through
/// the business. Keep any new registration in its feature's group, in workflow position; do not
/// append to the end of a category.
/// </para>
/// <para>
/// Handlers are registered <em>by their interface</em>
/// (<see cref="ICommandHandler{TCommand,TResult}"/> / <see cref="IQueryHandler{TQuery,TResult}"/>),
/// not as concrete types, so controllers depend on the Application abstraction rather than on an
/// implementation — which is what keeps that interface load-bearing instead of a decorative marker
/// every handler implements for no runtime purpose (CLAUDE.md §3).
/// </para>
/// </remarks>
public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        AddValidators(services);
        AddCommandHandlers(services);
        AddQueryHandlers(services);
        AddServices(services);

        return services;
    }

    /// <summary>
    /// Shape-only request validation (CLAUDE.md §5) — never business rules, never a repository
    /// call. One per command or query that has parameters worth checking — which is not all of them,
    /// so this category is legitimately shorter than the handler categories together.
    /// <c>SearchCatalogItemsQuery</c> gained one in Phase 5 when it gained paging; its search term
    /// stays unvalidated, since any string is a legitimate search.
    /// Ordering follows the file-level rule above.
    /// </summary>
    private static void AddValidators(IServiceCollection services)
    {
        services.AddScoped<IValidator<CreateInspectorAccountCommand>, CreateInspectorAccountCommandValidator>();
        services.AddScoped<IValidator<DeactivateStaffAccountCommand>, DeactivateStaffAccountCommandValidator>();
        services.AddScoped<IValidator<RemoveStaffAccountCommand>, RemoveStaffAccountCommandValidator>();
        services.AddScoped<IValidator<ReactivateStaffAccountCommand>, ReactivateStaffAccountCommandValidator>();
        services.AddScoped<IValidator<ResetStaffPasswordCommand>, ResetStaffPasswordCommandValidator>();
        services.AddScoped<IValidator<ChangeOwnPasswordCommand>, ChangeOwnPasswordCommandValidator>();
        services.AddScoped<IValidator<GetInspectorOpenWorkQuery>, GetInspectorOpenWorkQueryValidator>();

        services.AddScoped<IValidator<CreateLeadCommand>, CreateLeadCommandValidator>();
        services.AddScoped<IValidator<UpdateLeadContactDetailsCommand>, UpdateLeadContactDetailsCommandValidator>();
        services.AddScoped<IValidator<UpdateLeadNotesCommand>, UpdateLeadNotesCommandValidator>();
        services.AddScoped<IValidator<AssignLeadInspectorCommand>, AssignLeadInspectorCommandValidator>();
        services.AddScoped<IValidator<DisqualifyLeadCommand>, DisqualifyLeadCommandValidator>();
        services.AddScoped<IValidator<ReassignInspectionCommand>, ReassignInspectionCommandValidator>();
        services.AddScoped<IValidator<RescheduleInspectionCommand>, RescheduleInspectionCommandValidator>();
        services.AddScoped<IValidator<ReopenInspectionCommand>, ReopenInspectionCommandValidator>();
        services.AddScoped<IValidator<PutProjectOnHoldCommand>, PutProjectOnHoldCommandValidator>();
        services.AddScoped<IValidator<ResumeProjectCommand>, ResumeProjectCommandValidator>();
        services.AddScoped<IValidator<GetLeadByIdQuery>, GetLeadByIdQueryValidator>();
        services.AddScoped<IValidator<GetLeadsQuery>, GetLeadsQueryValidator>();
        services.AddScoped<IValidator<GetLeadTimelineQuery>, GetLeadTimelineQueryValidator>();
        services.AddScoped<IValidator<GlobalSearchQuery>, GlobalSearchQueryValidator>();
        services.AddScoped<IValidator<GetAngeboteQuery>, GetAngeboteQueryValidator>();
        services.AddScoped<IValidator<GetInvoicesQuery>, GetInvoicesQueryValidator>();
        services.AddScoped<IValidator<GetProjectsQuery>, GetProjectsQueryValidator>();
        services.AddScoped<IValidator<GetInspectionByIdQuery>, GetInspectionByIdQueryValidator>();
        services.AddScoped<IValidator<GetInspectionPhotosQuery>, GetInspectionPhotosQueryValidator>();
        services.AddScoped<IValidator<GetInspectionPhotoFileQuery>, GetInspectionPhotoFileQueryValidator>();
        services.AddScoped<IValidator<GetInspectionPhotoThumbnailQuery>, GetInspectionPhotoThumbnailQueryValidator>();
        services.AddScoped<IValidator<GetInspectionScheduleQuery>, GetInspectionScheduleQueryValidator>();

        services.AddScoped<IValidator<ScheduleInspectionCommand>, ScheduleInspectionCommandValidator>();
        services.AddScoped<IValidator<CompleteInspectionCommand>, CompleteInspectionCommandValidator>();
        services.AddScoped<IValidator<UploadInspectionPhotoCommand>, UploadInspectionPhotoCommandValidator>();
        services.AddScoped<IValidator<AddPhotosFromNotebookCommand>, AddPhotosFromNotebookCommandValidator>();
        services.AddScoped<IValidator<SaveNotebookTextCommand>, SaveNotebookTextCommandValidator>();
        services.AddScoped<IValidator<AddNotebookPhotoCommand>, AddNotebookPhotoCommandValidator>();
        services.AddScoped<IValidator<RemoveNotebookPhotoCommand>, RemoveNotebookPhotoCommandValidator>();
        services.AddScoped<IValidator<UpdateInspectionNotesCommand>, UpdateInspectionNotesCommandValidator>();

        services.AddScoped<IValidator<CreateAngebotCommand>, CreateAngebotCommandValidator>();
        services.AddScoped<IValidator<AddAngebotSectionCommand>, AddAngebotSectionCommandValidator>();
        services.AddScoped<IValidator<UpdateAngebotSectionCommand>, UpdateAngebotSectionCommandValidator>();
        services.AddScoped<IValidator<AddAngebotItemCommand>, AddAngebotItemCommandValidator>();
        services.AddScoped<IValidator<SubmitAngebotForReviewCommand>, SubmitAngebotForReviewCommandValidator>();
        services.AddScoped<IValidator<ApproveAngebotCommand>, ApproveAngebotCommandValidator>();
        services.AddScoped<IValidator<RequestAngebotChangesCommand>, RequestAngebotChangesCommandValidator>();
        services.AddScoped<IValidator<ReturnAngebotForCorrectionCommand>, ReturnAngebotForCorrectionCommandValidator>();
        services.AddScoped<IValidator<RemoveAngebotSectionCommand>, RemoveAngebotSectionCommandValidator>();
        services.AddScoped<IValidator<RemoveAngebotItemCommand>, RemoveAngebotItemCommandValidator>();
        services.AddScoped<IValidator<UpdateAngebotItemCommand>, UpdateAngebotItemCommandValidator>();
        services.AddScoped<IValidator<DuplicateAngebotCommand>, DuplicateAngebotCommandValidator>();
        services.AddScoped<IValidator<SendAngebotCommand>, SendAngebotCommandValidator>();
        services.AddScoped<IValidator<MarkAngebotSentCommand>, MarkAngebotSentCommandValidator>();
        services.AddScoped<IValidator<ReviseAngebotCommand>, ReviseAngebotCommandValidator>();
        services.AddScoped<IValidator<RecordAngebotDecisionByStaffCommand>, RecordAngebotDecisionByStaffCommandValidator>();
        services.AddScoped<IValidator<ResendAngebotCommand>, ResendAngebotCommandValidator>();
        services.AddScoped<IValidator<GetPublicAngebotByTokenQuery>, GetPublicAngebotByTokenQueryValidator>();
        services.AddScoped<IValidator<GetPublicAngebotDocumentByTokenQuery>, GetPublicAngebotDocumentByTokenQueryValidator>();
        services.AddScoped<IValidator<RecordAngebotDecisionCommand>, RecordAngebotDecisionCommandValidator>();

        services.AddScoped<IValidator<CreateCatalogItemCommand>, CreateCatalogItemCommandValidator>();
        services.AddScoped<IValidator<UpdateCatalogItemCommand>, UpdateCatalogItemCommandValidator>();
        services.AddScoped<IValidator<RetireCatalogItemCommand>, RetireCatalogItemCommandValidator>();
        services.AddScoped<IValidator<SaveAngebotItemAsCatalogItemCommand>, SaveAngebotItemAsCatalogItemCommandValidator>();
        services.AddScoped<IValidator<GetBoardStationQuery>, GetBoardStationQueryValidator>();
        services.AddScoped<IValidator<SearchCatalogItemsQuery>, SearchCatalogItemsQueryValidator>();

        services.AddScoped<IValidator<ConvertAngebotToProjectCommand>, ConvertAngebotToProjectCommandValidator>();
        services.AddScoped<IValidator<CompleteProjectCommand>, CompleteProjectCommandValidator>();
        services.AddScoped<IValidator<GetProjectByIdQuery>, GetProjectByIdQueryValidator>();
        services.AddScoped<IValidator<GetProjectInvoiceBalanceQuery>, GetProjectInvoiceBalanceQueryValidator>();

        services.AddScoped<IValidator<CorrectCustomerAddressCommand>, CorrectCustomerAddressCommandValidator>();
        services.AddScoped<IValidator<GetCustomerByIdQuery>, GetCustomerByIdQueryValidator>();

        services.AddScoped<IValidator<CreateInvoiceCommand>, CreateInvoiceCommandValidator>();
        services.AddScoped<IValidator<SendInvoiceCommand>, SendInvoiceCommandValidator>();
        services.AddScoped<IValidator<RecordPaymentCommand>, RecordPaymentCommandValidator>();
        services.AddScoped<IValidator<VoidInvoiceCommand>, VoidInvoiceCommandValidator>();
        services.AddScoped<IValidator<GetPublicInvoiceByTokenQuery>, GetPublicInvoiceByTokenQueryValidator>();
        services.AddScoped<IValidator<GetInvoiceExportQuery>, GetInvoiceExportQueryValidator>();
        services.AddScoped<IValidator<GetInvoiceDocumentQuery>, GetInvoiceDocumentQueryValidator>();
        services.AddScoped<IValidator<GetInvoiceDraftDocumentQuery>, GetInvoiceDraftDocumentQueryValidator>();
        services.AddScoped<IValidator<GetAngebotDocumentQuery>, GetAngebotDocumentQueryValidator>();
        services.AddScoped<IValidator<GetAngebotWhatsAppMessageQuery>, GetAngebotWhatsAppMessageQueryValidator>();
        services.AddScoped<IValidator<GetInvoiceWhatsAppMessageQuery>, GetInvoiceWhatsAppMessageQueryValidator>();
        services.AddScoped<IValidator<GetPublicInvoiceDocumentByTokenQuery>, GetPublicInvoiceDocumentByTokenQueryValidator>();
    }

    /// <summary>
    /// One hand-written handler per command, called directly — no mediator, no pipeline behaviors
    /// (CLAUDE.md §3, D22). Ordering follows the file-level rule above, and deliberately mirrors
    /// <see cref="AddValidators"/> entry for entry, so the two lists can be diffed by eye.
    /// </summary>
    private static void AddCommandHandlers(IServiceCollection services)
    {
        // D117 — staff accounts come first in the workflow: nobody works on a Lead without one.
        services.AddScoped<ICommandHandler<CreateInspectorAccountCommand, StaffAccountDto>, CreateInspectorAccountCommandHandler>();
        services.AddScoped<ICommandHandler<DeactivateStaffAccountCommand, StaffAccountDto>, DeactivateStaffAccountCommandHandler>();
        services.AddScoped<ICommandHandler<RemoveStaffAccountCommand, RemoveStaffAccountResult>, RemoveStaffAccountCommandHandler>();
        services.AddScoped<ICommandHandler<ReactivateStaffAccountCommand, StaffAccountDto>, ReactivateStaffAccountCommandHandler>();
        services.AddScoped<ICommandHandler<ResetStaffPasswordCommand, StaffAccountDto>, ResetStaffPasswordCommandHandler>();
        services.AddScoped<ICommandHandler<ChangeOwnPasswordCommand, StaffAccountDto>, ChangeOwnPasswordCommandHandler>();

        services.AddScoped<ICommandHandler<CreateLeadCommand, LeadDto>, CreateLeadCommandHandler>();
        services.AddScoped<ICommandHandler<UpdateLeadContactDetailsCommand, LeadDto>, UpdateLeadContactDetailsCommandHandler>();
        services.AddScoped<ICommandHandler<UpdateLeadNotesCommand, LeadDto>, UpdateLeadNotesCommandHandler>();
        services.AddScoped<ICommandHandler<AssignLeadInspectorCommand, LeadDto>, AssignLeadInspectorCommandHandler>();
        services.AddScoped<ICommandHandler<DisqualifyLeadCommand, LeadDto>, DisqualifyLeadCommandHandler>();

        services.AddScoped<ICommandHandler<ScheduleInspectionCommand, InspectionDto>, ScheduleInspectionCommandHandler>();
        services.AddScoped<ICommandHandler<CompleteInspectionCommand, InspectionDto>, CompleteInspectionCommandHandler>();
        services.AddScoped<ICommandHandler<UploadInspectionPhotoCommand, PhotoDto>, UploadInspectionPhotoCommandHandler>();
        services.AddScoped<ICommandHandler<AddPhotosFromNotebookCommand, IReadOnlyList<PhotoDto>>, AddPhotosFromNotebookCommandHandler>();
        services.AddScoped<ICommandHandler<SaveNotebookTextCommand, LeadNotebookDto>, SaveNotebookTextCommandHandler>();
        services.AddScoped<ICommandHandler<AddNotebookPhotoCommand, NotebookPhotoDto>, AddNotebookPhotoCommandHandler>();
        services.AddScoped<ICommandHandler<RemoveNotebookPhotoCommand, LeadNotebookDto>, RemoveNotebookPhotoCommandHandler>();
        services.AddScoped<ICommandHandler<UpdateInspectionNotesCommand, InspectionDto>, UpdateInspectionNotesCommandHandler>();
        services.AddScoped<ICommandHandler<ReassignInspectionCommand, InspectionDto>, ReassignInspectionCommandHandler>();
        services.AddScoped<ICommandHandler<RescheduleInspectionCommand, InspectionDto>, RescheduleInspectionCommandHandler>();
        services.AddScoped<ICommandHandler<ReopenInspectionCommand, InspectionDto>, ReopenInspectionCommandHandler>();

        services.AddScoped<ICommandHandler<CreateAngebotCommand, AngebotDto>, CreateAngebotCommandHandler>();
        services.AddScoped<ICommandHandler<AddAngebotSectionCommand, SectionDto>, AddAngebotSectionCommandHandler>();
        services.AddScoped<ICommandHandler<UpdateAngebotSectionCommand, AngebotSummaryDto>, UpdateAngebotSectionCommandHandler>();
        services.AddScoped<ICommandHandler<AddAngebotItemCommand, AddAngebotItemResult>, AddAngebotItemCommandHandler>();
        services.AddScoped<ICommandHandler<SubmitAngebotForReviewCommand, AngebotDto>, SubmitAngebotForReviewCommandHandler>();
        services.AddScoped<ICommandHandler<ApproveAngebotCommand, AngebotDto>, ApproveAngebotCommandHandler>();
        services.AddScoped<ICommandHandler<RequestAngebotChangesCommand, AngebotDto>, RequestAngebotChangesCommandHandler>();
        services.AddScoped<ICommandHandler<ReturnAngebotForCorrectionCommand, AngebotDto>, ReturnAngebotForCorrectionCommandHandler>();
        services.AddScoped<ICommandHandler<RemoveAngebotSectionCommand, AngebotSummaryDto>, RemoveAngebotSectionCommandHandler>();
        services.AddScoped<ICommandHandler<RemoveAngebotItemCommand, AngebotSummaryDto>, RemoveAngebotItemCommandHandler>();
        services.AddScoped<ICommandHandler<UpdateAngebotItemCommand, AngebotSummaryDto>, UpdateAngebotItemCommandHandler>();
        services.AddScoped<ICommandHandler<DuplicateAngebotCommand, AngebotDto>, DuplicateAngebotCommandHandler>();
        services.AddScoped<ICommandHandler<SendAngebotCommand, AngebotDto>, SendAngebotCommandHandler>();
        services.AddScoped<ICommandHandler<MarkAngebotSentCommand, AngebotDto>, MarkAngebotSentCommandHandler>();
        services.AddScoped<ICommandHandler<ReviseAngebotCommand, AngebotDto>, ReviseAngebotCommandHandler>();
        services.AddScoped<ICommandHandler<RecordAngebotDecisionByStaffCommand, AngebotDto>, RecordAngebotDecisionByStaffCommandHandler>();
        services.AddScoped<ICommandHandler<ResendAngebotCommand, AngebotDto>, ResendAngebotCommandHandler>();

        // The customer's own decision — last in the Angebot workflow, and the only path to Lead Won/Lost.
        services.AddScoped<ICommandHandler<RecordAngebotDecisionCommand, PublicAngebotDto>, RecordAngebotDecisionCommandHandler>();

        services.AddScoped<ICommandHandler<CreateCatalogItemCommand, CatalogItemDto>, CreateCatalogItemCommandHandler>();
        services.AddScoped<ICommandHandler<UpdateCatalogItemCommand, CatalogItemDto>, UpdateCatalogItemCommandHandler>();
        services.AddScoped<ICommandHandler<RetireCatalogItemCommand, CatalogItemDto>, RetireCatalogItemCommandHandler>();
        services.AddScoped<ICommandHandler<SaveAngebotItemAsCatalogItemCommand, CatalogItemDto>, SaveAngebotItemAsCatalogItemCommandHandler>();

        // FR-7.1 / BR-2 — the only path by which a Project may come into existence.
        services.AddScoped<ICommandHandler<ConvertAngebotToProjectCommand, ProjectDto>, ConvertAngebotToProjectCommandHandler>();

        // FR-7.3 / FR-8.6 — the Project's terminal transition, with the invoice guard and override.
        services.AddScoped<ICommandHandler<CompleteProjectCommand, ProjectDto>, CompleteProjectCommandHandler>();
        services.AddScoped<ICommandHandler<PutProjectOnHoldCommand, ProjectDto>, PutProjectOnHoldCommandHandler>();
        services.AddScoped<ICommandHandler<ResumeProjectCommand, ProjectDto>, ResumeProjectCommandHandler>();

        // BR-5 / FR-7.5 (D112) — a converted Customer gains the address its invoices must print.
        services.AddScoped<ICommandHandler<CorrectCustomerAddressCommand, CustomerDto>, CorrectCustomerAddressCommandHandler>();

        // FR-8.1 — the only path by which an Invoice may come into existence.
        services.AddScoped<ICommandHandler<CreateInvoiceCommand, InvoiceDto>, CreateInvoiceCommandHandler>();
        services.AddScoped<ICommandHandler<SendInvoiceCommand, InvoiceDto>, SendInvoiceCommandHandler>();
        services.AddScoped<ICommandHandler<RecordPaymentCommand, InvoiceDto>, RecordPaymentCommandHandler>();
        services.AddScoped<ICommandHandler<VoidInvoiceCommand, InvoiceDto>, VoidInvoiceCommandHandler>();
    }

    /// <summary>
    /// Queries get their own dispatch abstraction rather than reusing <c>ICommandHandler</c>, even
    /// though the signatures currently coincide (D36). Only one query exists so far.
    /// </summary>
    private static void AddQueryHandlers(IServiceCollection services)
    {
        services.AddScoped<IQueryHandler<GetStaffAccountsQuery, IReadOnlyList<StaffAccountDto>>, GetStaffAccountsQueryHandler>();
        services.AddScoped<IQueryHandler<GetInspectorOpenWorkQuery, InspectorOpenWorkDto>, GetInspectorOpenWorkQueryHandler>();

        // The two reads that span every resource: the Cockpit's figures and the header search.
        services.AddScoped<IQueryHandler<GetDashboardSummaryQuery, DashboardSummaryDto>, GetDashboardSummaryQueryHandler>();
        services.AddScoped<BoardReader>();
        services.AddScoped<IQueryHandler<GetBoardQuery, BoardDto>, GetBoardQueryHandler>();
        services.AddScoped<IQueryHandler<GetBoardStationQuery, PagedResult<BoardItemDto>>, GetBoardStationQueryHandler>();
        services.AddScoped<IQueryHandler<GlobalSearchQuery, GlobalSearchResultDto>, GlobalSearchQueryHandler>();

        services.AddScoped<IQueryHandler<GetLeadByIdQuery, LeadDto>, GetLeadByIdQueryHandler>();
        services.AddScoped<IQueryHandler<GetLeadsQuery, PagedResult<LeadDto>>, GetLeadsQueryHandler>();
        services.AddScoped<IQueryHandler<GetLeadTimelineQuery, IReadOnlyList<LeadTimelineEntryDto>>, GetLeadTimelineQueryHandler>();

        services.AddScoped<IQueryHandler<GetAngebotByIdQuery, AngebotDetailDto>, GetAngebotByIdQueryHandler>();
        services.AddScoped<IQueryHandler<GetAngeboteQuery, PagedResult<AngebotListItemDto>>, GetAngeboteQueryHandler>();
        services.AddScoped<IQueryHandler<GetLeadAngeboteQuery, IReadOnlyList<AngebotDto>>, GetLeadAngeboteQueryHandler>();
        services.AddScoped<IQueryHandler<GetAngebotReviewCommentsQuery, IReadOnlyList<AngebotReviewCommentDto>>, GetAngebotReviewCommentsQueryHandler>();

        // Last in the Angebot group, matching the workflow rule above: the customer's read is the
        // final step, after the document has been built, reviewed and sent.
        services.AddScoped<IQueryHandler<GetPublicAngebotByTokenQuery, PublicAngebotDto>, GetPublicAngebotByTokenQueryHandler>();
        services.AddScoped<IQueryHandler<GetPublicAngebotDocumentByTokenQuery, RenderedDocumentFile>, GetPublicAngebotDocumentByTokenQueryHandler>();

        services.AddScoped<IQueryHandler<SearchCatalogItemsQuery, PagedResult<CatalogItemDto>>, SearchCatalogItemsQueryHandler>();

        services.AddScoped<IQueryHandler<GetProjectByIdQuery, ProjectDetailDto>, GetProjectByIdQueryHandler>();
        services.AddScoped<IQueryHandler<GetProjectsQuery, PagedResult<ProjectListItemDto>>, GetProjectsQueryHandler>();
        services.AddScoped<IQueryHandler<GetProjectInvoiceBalanceQuery, ProjectInvoiceBalanceDto>, GetProjectInvoiceBalanceQueryHandler>();

        services.AddScoped<IQueryHandler<GetCustomerByIdQuery, CustomerDto>, GetCustomerByIdQueryHandler>();

        // Last in the Invoice group, matching the Angebot group above: the customer's read is the
        // final step, after the document has been created and sent.
        services.AddScoped<IQueryHandler<GetInvoicesQuery, PagedResult<InvoiceListItemDto>>, GetInvoicesQueryHandler>();
        services.AddScoped<IQueryHandler<GetInspectionByIdQuery, InspectionDetailDto>, GetInspectionByIdQueryHandler>();
        services.AddScoped<IQueryHandler<GetInspectionPhotosQuery, IReadOnlyList<InspectionPhotoDto>>, GetInspectionPhotosQueryHandler>();
        services.AddScoped<IQueryHandler<GetInspectionPhotoFileQuery, PhotoFile>, GetInspectionPhotoFileQueryHandler>();
        services.AddScoped<IQueryHandler<GetInspectionPhotoThumbnailQuery, PhotoFile>, GetInspectionPhotoThumbnailQueryHandler>();
        services.AddScoped<IQueryHandler<GetLeadNotebookQuery, LeadNotebookDto>, GetLeadNotebookQueryHandler>();
        services.AddScoped<IQueryHandler<GetNotebookPhotoQuery, PhotoFile>, GetNotebookPhotoQueryHandler>();
        services.AddScoped<IQueryHandler<GetInspectionScheduleQuery, IReadOnlyList<InspectionDetailDto>>, GetInspectionScheduleQueryHandler>();
        services.AddScoped<IQueryHandler<GetOverdueInspectionsQuery, IReadOnlyList<InspectionDetailDto>>, GetOverdueInspectionsQueryHandler>();
        services.AddScoped<IQueryHandler<GetLeadInspectionsQuery, IReadOnlyList<InspectionDetailDto>>, GetLeadInspectionsQueryHandler>();
        services.AddScoped<IQueryHandler<GetInvoiceExportQuery, RenderedDocumentFile>, GetInvoiceExportQueryHandler>();
        services.AddScoped<IQueryHandler<GetReceivablesQuery, ReceivablesSummaryDto>, GetReceivablesQueryHandler>();

        // The Admin's download of an issued invoice's archived PDF (Phase 14 Slice 3a, D113).
        services.AddScoped<IQueryHandler<GetInvoiceDocumentQuery, InvoiceDocumentFile>, GetInvoiceDocumentQueryHandler>();
        services.AddScoped<IQueryHandler<GetInvoiceDraftDocumentQuery, RenderedDocumentFile>, GetInvoiceDraftDocumentQueryHandler>();
        services.AddScoped<IQueryHandler<GetAngebotDocumentQuery, RenderedDocumentFile>, GetAngebotDocumentQueryHandler>();
        services.AddScoped<IQueryHandler<GetAngebotWhatsAppMessageQuery, WhatsAppMessageDto>, GetAngebotWhatsAppMessageQueryHandler>();
        services.AddScoped<IQueryHandler<GetInvoiceWhatsAppMessageQuery, WhatsAppMessageDto>, GetInvoiceWhatsAppMessageQueryHandler>();
        services.AddScoped<IQueryHandler<GetPublicInvoiceByTokenQuery, PublicInvoiceDto>, GetPublicInvoiceByTokenQueryHandler>();

        // The customer's download of the same archive through their token link (Phase 14 Slice 3b, D114).
        services.AddScoped<IQueryHandler<GetPublicInvoiceDocumentByTokenQuery, InvoiceDocumentFile>, GetPublicInvoiceDocumentByTokenQueryHandler>();
    }

    /// <summary>
    /// Application-layer service implementations. <c>OwnershipValidator</c> has no external
    /// dependency (no EF Core, no disk, no network) that would justify an Infrastructure-side
    /// implementation, so it lives here and is deliberately excluded from <c>AddInfrastructure()</c>
    /// (CLAUDE.md §9). <c>InvoiceCalendar</c> and the BCL's <c>TimeProvider</c> (Phase 14 Slice 2,
    /// D111 Part 6) are here for the same reason: neither reaches anything outside the process.
    /// </summary>
    private static void AddServices(IServiceCollection services)
    {
        services.AddScoped<IOwnershipValidator, OwnershipValidator>();
        services.AddScoped<AngebotPdfRenderer>();
        services.AddScoped<StoredPhotoReader>();
        services.AddScoped<PhotoWriter>();
        services.AddScoped<NotebookAccess>();
        services.AddScoped<ProjectAccess>();

        // D111 Part 6. Resolved here, while the container is composed, so a host without the
        // Europe/Berlin time-zone data refuses to start instead of failing on the first invoice.
        services.AddSingleton(InvoiceCalendar.ForEuropeBerlin());

        // The clock the invoice handler reads its single issue instant from. The BCL's own
        // abstraction, so tests substitute a fixed instant without a mocking library (§14).
        // TryAdd: a host that already provides one keeps it.
        services.TryAddSingleton(TimeProvider.System);
    }
}
