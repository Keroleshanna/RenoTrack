using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.IdentityModel.Tokens;
using RenoTrack.Application.Dashboard;
using RenoTrack.Application.Angebote;
using RenoTrack.Application.CatalogItems;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Inspections;
using RenoTrack.Application.Invoices;
using RenoTrack.Application.Leads;
using RenoTrack.Application.Projects;
using RenoTrack.Infrastructure.Backup;
using RenoTrack.Infrastructure.Documents;
using RenoTrack.Infrastructure.Email;
using RenoTrack.Infrastructure.FileStorage;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.Persistence.Queries;
using RenoTrack.Infrastructure.Persistence.Repositories;
using RenoTrack.Infrastructure.Retention;
using RenoTrack.Infrastructure.TokenLinks;

namespace RenoTrack.Infrastructure;

/// <summary>
/// Infrastructure-only composition (Slices 3-15) — registers RenoTrackDbContext, every
/// repository/query/service built in Slices 3-13, and Identity (Slice 15). Deliberately does NOT
/// register IOwnershipValidator: its concrete implementation lives in RenoTrack.Application, not
/// Infrastructure (CLAUDE.md §9) — that registration, along with FluentValidation validators and
/// command handlers, belongs to a future AddApplication() extension, not here.
///
/// Every registration is Scoped, matching RenoTrackDbContext's own Scoped lifetime
/// (AddDbContext's default) — this is what makes "repository adds an entity ->
/// UnitOfWork.SaveChangesAsync() commits it" work at all (D48). PlaceholderFileStorage and
/// LoggingNoOpEmailSender have no dependencies today but are still registered Scoped, not
/// Singleton: their real Phase 4/Phase 9 implementations may need a Scoped dependency (a
/// DbContext, IHttpContextAccessor, etc.), and a Singleton wrapping a future Scoped dependency is
/// a classic captive-dependency bug. One uniform lifetime rule across every Infrastructure
/// registration removes that whole class of mistake before it can happen.
///
/// Requires two services the generic host registers for free and an isolated ServiceCollection does
/// not: ILogger&lt;T&gt; (AuditService, LoggingNoOpEmailSender, DatabaseInitializer) and
/// IHostEnvironment (DatabaseInitializer's Production guard, D63, and DevelopmentBootstrap's
/// Development-only allowlist, D64). Stated here because a container
/// composed by hand — as three test helpers do — must add both, and discovering that from a
/// ValidateOnBuild failure is worse than reading it.
///
/// AddIdentityCore (not AddIdentity) — D54: AddIdentity also wires cookie-authentication-scheme
/// defaults meant for server-rendered web apps; this API commits to JWT bearer tokens
/// (Architecture.md §7.1), not cookies. No AddAuthentication()/AddJwtBearer()/UseAuthentication()
/// wiring here — that's Phase 4's concern (Slice 15 prepares storage only).
/// </summary>
public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("RenoTrackDb")
            ?? throw new InvalidOperationException("Connection string 'RenoTrackDb' is not configured.");

        services.AddDbContext<RenoTrackDbContext>(options => options.UseSqlServer(connectionString));

        // One definition of the Identity store and its password/lockout policy, shared with the
        // account-provisioning tool (D117) so the tool can never accept a password the API refuses.
        IdentityRegistration.AddRenoTrackIdentityStore(services);

        // Production account management (D117). Application's IStaffAccountService is implemented
        // here because ApplicationUser and UserManager are Infrastructure-only (D53).
        services.AddScoped<StaffAccountService>();
        services.AddScoped<IStaffAccountService>(provider => provider.GetRequiredService<StaffAccountService>());

        // A dedicated service, not a static utility (D55) — matching every other Infrastructure
        // service's shape. Scoped, consistent with the rest of this file, even though it creates
        // its own child scopes internally (IServiceScopeFactory is a Singleton-safe capability,
        // not itself Scoped state) — no reason to depart from the uniform lifetime rule above.
        services.AddScoped<IdentityRoleSeeder>();

        // Parsed eagerly, at composition time, for the same reason as the connection string and the
        // JWT settings above: an unrecognised mode must fail startup with a message naming the key
        // and the allowed values, not fall back to a default and leave the operator guessing which
        // behaviour they actually got. Singleton because it is immutable configuration (D63).
        services.AddSingleton(DatabaseInitializationOptions.FromConfiguration(configuration));
        services.AddScoped<DatabaseInitializer>();

        // Development login accounts (D64) — a separate startup step from DatabaseInitializer, not a
        // fourth responsibility of it: readiness-to-serve and minting a credential are different
        // claims, and only one of them belongs to a component whose Production posture is read-only.
        // Only Enabled is parsed eagerly here; the account-level validation deliberately waits until
        // after the environment guard has run (see DevelopmentBootstrapOptions.Validate).
        services.AddSingleton(DevelopmentBootstrapOptions.FromConfiguration(configuration));
        services.AddScoped<DevelopmentBootstrap>();

        services.AddScoped<ILeadRepository, LeadRepository>();
        services.AddScoped<IInspectionRepository, InspectionRepository>();
        services.AddScoped<ILeadNotebookRepository, LeadNotebookRepository>();
        services.AddScoped<IAngebotRepository, AngebotRepository>();
        services.AddScoped<IAngebotReviewCommentRepository, AngebotReviewCommentRepository>();
        services.AddScoped<ITokenLinkRepository, TokenLinkRepository>();
        services.AddScoped<ICustomerRepository, CustomerRepository>();
        services.AddScoped<IProjectRepository, ProjectRepository>();
        services.AddScoped<IInvoiceRepository, InvoiceRepository>();
        services.AddScoped<ICatalogItemRepository, CatalogItemRepository>();
        services.AddScoped<ICatalogItemQueries, CatalogItemQueries>();
        services.AddScoped<IAngebotQueries, AngebotQueries>();
        services.AddScoped<IAngebotReviewCommentQueries, AngebotReviewCommentQueries>();
        services.AddScoped<ILeadQueries, LeadQueries>();
        services.AddScoped<ILeadTimelineQueries, LeadTimelineQueries>();
        services.AddScoped<IDashboardQueries, DashboardQueries>();
        services.AddScoped<IBoardQueries, BoardQueries>();
        services.AddScoped<IProjectQueries, ProjectQueries>();
        services.AddScoped<IInvoiceQueries, InvoiceQueries>();
        services.AddScoped<IInspectionQueries, InspectionQueries>();
        services.AddScoped<IUserQueries, UserQueries>();

        // Infrastructure-owned read consumed directly by its controller (D77). Because
        // DependencyInjectionTests reflects only over the Application assembly, this registration is
        // pinned by its own explicit resolution test instead.
        services.AddScoped<IUserDirectoryQueries, UserDirectoryQueries>();
        // Infrastructure-owned on both sides, unlike every registration above it: the interface as
        // well as the implementation lives here, because the record it reads is Infrastructure's
        // (D69) and Application cannot name its enums. See INotificationDeliveryQueries.
        services.AddScoped<INotificationDeliveryQueries, NotificationDeliveryQueries>();
        services.TryAddSingleton(TimeProvider.System); // As AddApplication does; whichever runs first wins.
        services.AddScoped<INewsFeed, NewsFeed>();

        services.AddScoped<IUnitOfWork, UnitOfWork>();
        services.AddScoped<IAuditService, AuditService>();
        services.AddScoped<INumberGeneratorService, NumberGeneratorService>();
        // Real disk-backed storage as of Phase 4 Slice 8, replacing Phase 3's throwing placeholder
        // (D42). Validated eagerly for the same reason as the connection string above: a missing
        // root must fail at startup, not on the first photo upload.
        var fileStorageOptions = configuration.GetSection(FileStorageOptions.SectionName).Get<FileStorageOptions>()
            ?? new FileStorageOptions();
        fileStorageOptions.Validate();
        services.AddSingleton(fileStorageOptions);
        services.AddScoped<IFileStorage, LocalDiskFileStorage>();
        services.AddSingleton<IPhotoThumbnailer, SkiaPhotoThumbnailer>();

        // Optional (unlike file storage): without a backup folder the Admin page shows the feature as
        // off rather than failing startup, so CI and any other host start normally.
        var backupOptions = configuration.GetSection(BackupOptions.SectionName).Get<BackupOptions>()
            ?? new BackupOptions();
        services.AddSingleton(backupOptions);
        services.AddScoped<IDatabaseBackupService>(provider => new DatabaseBackupService(
            backupOptions,
            fileStorageOptions,
            connectionString,
            provider.GetRequiredService<ILogger<DatabaseBackupService>>()));

        // Erasing closed enquiries (BR-17, D165). Off unless switched on, because it deletes for good:
        // installing a new version must never be what starts it. Without the switch no worker exists.
        var leadRetentionOptions = configuration.GetSection(LeadRetentionOptions.SectionName).Get<LeadRetentionOptions>()
            ?? new LeadRetentionOptions();
        services.AddSingleton(leadRetentionOptions);
        services.AddScoped<LeadErasureService>();
        if (leadRetentionOptions.Enabled)
        {
            services.AddHostedService<LeadRetentionWorker>();
        }

        // Same eager-validation shape as file storage above (SRS FR-6.4's configurable lifetime):
        // a missing or zero lifetime must fail startup naming the key, not silently produce links
        // that expire immediately — or never.
        var tokenLinkOptions = configuration.GetSection(TokenLinkOptions.SectionName).Get<TokenLinkOptions>()
            ?? new TokenLinkOptions();
        tokenLinkOptions.Validate();
        services.AddSingleton(tokenLinkOptions);
        services.AddScoped<ITokenLinkService, TokenLinkService>();
        services.AddScoped<IWhatsAppMessageComposer, WhatsAppMessageComposer>();

        AddEmail(services, configuration, tokenLinkOptions);

        // The issuing company's own legal identity, required on every invoice (BR-5, §14 UStG).
        // Validated eagerly for malformed values, but *absence* is not malformed: an incomplete
        // identity must not take an otherwise healthy deployment offline over a document nobody has
        // requested yet. It refuses at generation instead, naming the missing keys (D110).
        var companyLegalIdentity = configuration.GetSection(CompanyLegalIdentityOptions.SectionName)
            .Get<CompanyLegalIdentityOptions>() ?? new CompanyLegalIdentityOptions();
        companyLegalIdentity.Validate();
        services.AddSingleton(companyLegalIdentity);

        // Documents are rendered from an embedded font, so the generator is stateless and shared.
        services.AddSingleton<IPdfGenerator, MigraDocPdfGenerator>();

        return services;
    }

    /// <summary>
    /// Email delivery (D68, Phase 9 Slice 1). <b>Selection depends on <c>Email:Enabled</c> alone</b>
    /// (S1-3) — no environment is consulted here, which is what lets this method keep its signature
    /// and leaves D63/D64's Production-composing tests undisturbed. The Production
    /// "must be explicitly enabled" rule is a separate startup step,
    /// <see cref="EmailConfigurationVerifier"/>.
    ///
    /// <para><b>Validation is conditional, and that is forced rather than stylistic.</b> Both
    /// <c>DependencyInjectionTests</c> classes compose this container with no <c>Email:*</c> keys at
    /// all, which is exactly what a non-mailing host looks like; validating unconditionally would
    /// fail them. Whenever delivery *is* enabled, every required key is validated eagerly, so a
    /// misconfiguration fails at startup naming the key rather than at the first notification.</para>
    /// </summary>
    private static void AddEmail(
        IServiceCollection services,
        IConfiguration configuration,
        TokenLinkOptions tokenLinkOptions)
    {
        var emailOptions = EmailOptions.FromConfiguration(configuration);
        services.AddSingleton(emailOptions);
        services.AddScoped<EmailConfigurationVerifier>();

        // Registered unconditionally, unlike everything below the branch: NotificationDeliveriesController
        // depends on it, and that controller must keep serving Slice 4's GET endpoint on the hosts where
        // email is switched off — which is every test host and every non-production one. The service
        // refuses with 409 when delivery is disabled rather than needing a stand-in sender (S5-9).
        services.AddScoped<INotificationRetryService, NotificationRetryService>();

        if (!emailOptions.Enabled)
        {
            // The placeholder is retained rather than deleted (approved): it is what every
            // non-production host and both test projects resolve, and it logs a Warning per call so
            // "no email was sent" is never silent.
            services.AddScoped<IEmailSender, LoggingNoOpEmailSender>();
            return;
        }

        emailOptions.Validate();

        // Only reachable with delivery on, because nothing else composes a customer link today —
        // see TokenLinkOptions.PublicBaseUrl for why the key lives in the TokenLink section while
        // its requiredness is governed by Email:Enabled.
        tokenLinkOptions.ValidatePublicBaseUrl();

        services.AddScoped<EmailMessageFactory>();
        services.AddScoped<InspectorEmailLookup>();
        services.AddScoped<IEmailSender, SmtpEmailSender>();

        // Also registered concretely, and only here: NotificationRetryExecutor needs the internal
        // retry entry point, which the IEmailSender abstraction neither has nor should have (D69).
        // Both lines are AddScoped on the same concrete type, so a request that both sends and
        // retries gets two instances — harmless, since the type holds no state between calls and
        // its DbContext is the shared scoped one either way.
        services.AddScoped<SmtpEmailSender>();
        services.AddScoped<NotificationRetryExecutor>();
    }

    /// <summary>
    /// JWT bearer authentication (Architecture.md §7.1). Deliberately a separate extension from
    /// <see cref="AddInfrastructure"/> rather than folded into it: that method is storage
    /// composition, and this is an HTTP authentication scheme, so <c>Program.cs</c> naming both
    /// explicitly is clearer than one method quietly doing both. It lives in Infrastructure rather
    /// than in RenoTrack.Api because it needs <see cref="JwtOptions"/> and the same signing key
    /// <see cref="TokenService"/> issues with — keeping issuance and validation configured from one
    /// place is what makes them impossible to drift apart.
    /// </summary>
    public static IServiceCollection AddJwtAuthentication(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        // Bound and validated eagerly, not via the options pattern's lazy resolution: a missing or
        // too-short signing key must fail at startup with an actionable message, not at first login
        // with a generic 500. Same fail-fast shape as the connection-string check above.
        var options = configuration.GetSection(JwtOptions.SectionName).Get<JwtOptions>() ?? new JwtOptions();
        options.Validate();

        services.AddSingleton(options);

        // Registered here rather than in AddInfrastructure, even though it is a persistence-touching
        // service: it depends on JwtOptions, which only this method provides. Splitting them would
        // leave AddInfrastructure advertising an ITokenService that cannot actually be constructed —
        // a container-validation failure for anyone composing storage without authentication.
        services.AddScoped<ITokenService, TokenService>();

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(jwt =>
            {
                jwt.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidIssuer = options.Issuer,
                    ValidateAudience = true,
                    ValidAudience = options.Audience,
                    ValidateIssuerSigningKey = true,
                    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(options.SigningKey)),
                    ValidateLifetime = true,

                    // No clock skew. The default is five minutes, which would keep a 15-minute
                    // access token usable for twenty — a third longer than intended, silently.
                    ClockSkew = TimeSpan.Zero,
                };
            });

        return services;
    }
}
