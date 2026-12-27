# DEPLOYMENT_CONFIGURATION.md — What a Deployment Must Supply

**Status:** Living document, introduced in Phase 11 Slice 7 (**D100**).

**What this is for.** No company-specific value is committed to this repository — not a name, an address, a phone number, an email address, a logo, a sentence of legal text, a host, or a credential. That is a deliberate, repeatedly-taken decision (SRS **OQ-3b**, Phase 11 **Q7**, `ARCHITECTURE_DECISIONS.md` **D68**, **D100**), not an omission to be tidied up. This file is the checklist of what must therefore arrive from outside, and what happens when it does not.

**How values arrive.** The simplest way is one `appsettings.Production.json` beside each application, filled in from the package's `configuration/` templates (`RUNBOOK.md` §2.6) and readable only by administrators and the application's account. Environment variables (`Section__Key`) and mounted secrets work too and win over the file. A secret never belongs in a tracked file.

**The steps are in `RUNBOOK.md`** (D119): installation, update, backup, rollback and startup refusals. This file lists the settings.

---

## 1. How absence behaves — three different answers, deliberately

| Kind | Absent behaviour | Why |
|---|---|---|
| **Wiring** — the API origin, the connection string, the JWT key, the SMTP host | **Fails startup**, naming the exact key | Without it nothing works; a silent default turns an operator's mistake into a customer-visible fault |
| **Content** — company identity, legal text | **Warns once at startup**; the page omits what it cannot show | The site is plainer but entirely functional, and failing startup would block work on copy nobody has written yet |
| **Malformed content** — a half-specified link, an off-origin logo | **Fails startup**, naming the exact key | Absent and broken are different mistakes. Broken content reaches a customer as a dead anchor, an unlabelled image, or a third-party request |
| **Content a switch makes required** — the marketing site's identity once `Site:PublicBaseUrl` is set (D102) | **Fails startup**, naming every missing key in one message | A public business site cannot be published without a name, a way to reach the company and where it is; with the switch off, the same absence is only content |
| **A content pack reaching for configuration** — any section in a pack file outside its allowed roots (D102) | **Fails startup**, naming the file and the sections, never their values | The pack is content, never configuration authority (§2.5) |

**Never invent a value to satisfy this file.** A plausible-looking placeholder on a page a real customer reads is worse than a plain page, and it is the variant that ships unnoticed.

---

## 2. `RenoTrack.Website` — the customer-facing site

### 2.1 Wiring (absence fails startup)

| Key | Notes |
|---|---|
| `PublicApi:BaseUrl` | The API origin. **Absolute HTTPS, enforced in every environment** — the customer's token travels in this request's path. |
| `PublicApi:TimeoutSeconds` | Optional; defaults to 10. A timeout's default *is* the policy. |
| `ContentPack:RootPath` | Optional; **wiring once set** (D102). The absolute path of the company's content pack (§2.5). Relative, missing, or without `site.json` ⇒ startup fails naming this key. Must come from the host's own configuration — a pack cannot name itself. |

### 2.2 Company identity (absence warns; malformed fails)

| Key | Required? | Behaviour |
|---|---|---|
| `CompanyIdentity:DisplayName` | No | Absent ⇒ one startup warning; header and page titles carry no name |
| `CompanyIdentity:ContactEmail` | No* | Absent ⇒ the footer contact line is omitted. **Exactly one plain address** — no display name, no list — or startup fails (every deployment, D102). |
| `CompanyIdentity:ContactPhone` | No* | Absent ⇒ as above. **International form only**: `+`, country code, digit groups separated by single spaces, 8–15 digits, e.g. `+49 30 1234567`; anything else fails startup (every deployment, D102). |
| `CompanyIdentity:OwnerName` | No | Shown where the company introduces itself |
| `CompanyIdentity:Address:StreetAddress` / `PostalCode` / `Locality` / `CountryCode` | No* | **All four or none**; `CountryCode` is ISO 3166-1 alpha-2, upper case |
| `CompanyIdentity:OpeningHours` | No | List of `{ Days: ["Monday", …], Opens: "HH:mm", Closes: "HH:mm" }`. English day names exactly; each day in at most one block; `Closes` later than `Opens`. **Regular spans only.** |
| `CompanyIdentity:OpeningHoursNote` | No | What spans cannot say, e.g. "Samstag nach Vereinbarung". Shown to people; never published as machine-readable hours. |
| `CompanyIdentity:ServiceArea:Places` / `Note` | No | Places are `{ Name, Kind }` with `Kind` `City` or `Region`, names unique |
| `CompanyIdentity:LogoPath` | No | **Must be under `/brand/`**, e.g. `/brand/logo.svg`, with the file placed in a `brand` directory **beside the application — not in `wwwroot`** (see the note below). **An absolute or protocol-relative URL fails startup even over HTTPS** — a customer page loads nothing off-origin, because a third-party request would disclose which customer opened which quote and when. **A site-relative path outside `/brand/` fails too**, since nothing would serve it. **Set without `DisplayName` also fails startup**: the name is the image's alternative text. A path resolving to no file only warns — and the page then shows the **company name as the image's alternative text** where the logo belongs, on screen and in print, which looks exactly like a deployment with no logo configured. The startup warning is the only signal. |
| `CompanyIdentity:LogoOnDarkPath` | No | The reversed logo for dark surfaces (**D107**), with exactly the same `/brand/` rules as `LogoPath` and its own key in every failure message. **Absent is a finished state, not a gap:** the marketing header and footer then show the company name alone. Do not supply the positive logo here to "fill it in" — a mark drawn in the brand's own colours loses its dark parts against a dark band, which renders as a broken image rather than as a brand. |
| `CompanyIdentity:IconPath` | No | The square symbol for the browser tab and the home screen (**D166**), with `LogoPath`'s `/brand/` rules. A PNG of 512 × 512 without transparency. Absent ⇒ the customer pages name no icon |
| `RateLimiting:LeadIntake:PermitLimit` / `:WindowSeconds` | No | The anonymous contact form's own throttle (**D109**), defaulting to 5 submissions per 10 minutes per client. Separate from `RateLimiting:Public` on purpose, so form abuse cannot throttle a customer reading their own quote. The bucket is the connection's address by default, so **read §4 before deploying behind a reverse proxy:** if `TrustedForwarders` does not name it, all submissions counted by connection address share one bucket, and five close the form for all of them. Submissions from the company website with a valid `LeadIntake:WebsiteKey` **and** a visitor address are counted per visitor instead (**D118**). |
| `RateLimiting:Login:PermitLimit` / `:WindowSeconds` | No | Sign-in attempts per client address (**D128**), defaulting to 20 in 5 minutes. Read by the API. Per person only where `TrustedForwarders` names the proxy; otherwise the whole company shares it |
| `Backup:TargetPath` / `:StagingPath` / `:Keep` / `:WarnAfterDays` | No | Backups from the Dashboard (**D136**), read by the API. Without both paths the feature says that it is not set up. SQL Server's service account writes into `StagingPath`, the API into `TargetPath`. Keeps 8, warns after 8 days. **Put `TargetPath` on another machine**, and see `RUNBOOK.md` §4 for the schedule |
| `LeadRetention:Enabled` | No | `true` lets the API erase every enquiry one month after it was closed without a job (BR-17, **D165**). **It deletes for good, and starts with everything already due as soon as the API starts.** Absent or `false`: nothing is erased, and every start says so in a warning. The month itself is not a setting |
| `Branding:CompanyName` / `:LogoPath` | No | The company's name (one line, at most 60 characters) and logo (JPEG, PNG or WebP on the server, at most 1 MB) in the **Dashboard** (**D145**), read by the API. Absent ⇒ the product's own name. An unusable logo logs one warning and is not shown |
| `Branding:IconPath` | No | The square symbol for the Dashboard's browser tab and home screen (**D166**): JPEG, PNG or WebP on the server, at most 1 MB, 512 × 512 and without transparency (a phone fills transparency with black). Absent ⇒ the product's own icon |
| `CompanyLegalIdentity:LegalName` / `:StreetAddress` / `:PostalCode` / `:Locality` | For documents | The issuing company's own legal identity, printed on every generated document (**BR-5**, §14 UStG, **D110**). **No value is committed and none is invented.** Absence does not fail startup — it is reported and then **refuses document generation**, naming every missing key, because a healthy deployment must not go offline over a document nobody has requested, and a document must never be published without what identifies its issuer. |
| `CompanyLegalIdentity:TaxNumber` / `:VatId` | **One of the two** | §14 UStG accepts a tax number (*Steuernummer*) **or** a VAT identification number (*USt-IdNr.*). Supply whichever the company invoices under; the template prints what is supplied. With neither, document generation refuses. |
| `CompanyLegalIdentity:Iban` / `:Bic` / `:BankName` | **Practically yes** | The account printed on every invoice. **Without `Iban` the invoice asks for a transfer and names no account**; startup warns and the invoice is still issued (**D151**). Check the digits against a bank statement: nothing in the system can |
| `CompanyLegalIdentity:Phone` / `:Email` / `:Website` / `:ContactPerson` / `:LogoPath` / `:Owner` / `:AccountHolder` | No | Printed in the letter and its footer when supplied. The logo is a PNG or JPEG on the server; a file that does not exist is left out, with a startup warning. `Owner` is the proprietor of a sole trader; `AccountHolder` is needed only when the account is not in the company's name (**D154**) |

\* **Required once the marketing site is enabled** (`Site:PublicBaseUrl` set, §2.5): `DisplayName`, `ContactPhone`, `ContactEmail` and the whole `Address`. Every identity text field refuses control characters and has a length limit.

> **`CompanyIdentity:DisplayName` and `Email:FromDisplayName` must name the same company.**
> They are separate keys serving separate processes — one heads the customer's quote page, the other signs every customer email — and **nothing in code makes them agree**. A deployment can sign mail as one company and head the page as another. Checked by eye at deployment and again in Slice 8's end-to-end run; deliberately not unified in code, because D71's precedent is that two audiences are two settings.

> **Why the logo does not go in `wwwroot`.** `MapStaticAssets` serves only the endpoints in its
> **build-time** manifest, so a file an operator copies into `wwwroot` after publishing is on disk
> and still answers **404**. Deployment-supplied assets are therefore served from a `brand`
> directory beside the application, mounted at `/brand`. Create the directory, put the file in it,
> and name it as `/brand/<file>`. Only known file types are served, and nothing outside that
> directory is reachable through the mount.

### 2.3 Legal content (absence warns; malformed fails) — SRS FR-1.4

`Legal:Impressum` and `Legal:Datenschutz`, each an ordered `Sections` list; each section an optional `Heading` and a `Paragraphs` list; each paragraph a `Text` and/or a `LinkText` + `LinkUrl` pair.

- **A document with no content ⇒ its route answers 404 and no link to it is rendered.** Not an empty page: a page that looks like a legal page and says nothing is worse than a 404. One startup warning per unwritten document.
- **`LinkText` and `LinkUrl` must be supplied together**, or startup fails naming the key.
- **`LinkUrl` schemes are an allowlist: `http`, `https`, `mailto`, `tel`, plus site-relative paths beginning with `/`.** Anything else fails startup. Razor encodes an attribute's value but does not refuse its scheme, so a `javascript:` link would otherwise execute on a page that deliberately runs no script.
- Text is rendered through Razor's encoding expressions; markup in it is displayed, not executed. The content model carries no HTML.

**FR-1.4 is not met until this content exists.** The mechanism is complete; the requirement waits on the company's text, which the company authors (SRS §5). Do not write it here.

### 2.4 Trusted forwarders (empty by default — see §4)

`TrustedForwarders:KnownProxies`, `TrustedForwarders:KnownNetworks`.

### 2.5 Content pack and marketing site (D102)

The company's content is a **content pack**: a directory outside the application, kept in the company's private content repository, never in this one. The schema is in `CONTENT_PACK.md`.

```
<ContentPack:RootPath>/
├─ site.json    required   may contain only: CompanyIdentity, Site
├─ legal.json   optional   may contain only: Legal
├─ brand/       optional   served at /brand/ instead of the brand directory beside the application
└─ media/       optional   photo derivatives; only files Site:Media lists are served, at /medien/ (D106)
```

- **The pack is content, never configuration.** A section in a pack file outside its allowed roots — `Logging`, `PublicApi`, `TrustedForwarders`, `ConnectionStrings`, `Jwt`, `Email`, `TokenLink`, `AllowedHosts`, `ContentPack`, the other file's section, even a top-level `"//"` comment — **fails startup** naming the file and section. Product settings stay in the application's own configuration.
- **Precedence for content:** command line > environment variables > **pack** > user-secrets > `appsettings*.json`. An operator can still correct one value with an environment variable without editing the company's repository.
- **A list comes from one source.** `Site:Services`, `Site:Media`, `Site:Home:Advantages`, `Site:Home:Process`, `CompanyIdentity:OpeningHours` and `CompanyIdentity:ServiceArea:Places` supplied by the pack *and* anything else fails startup: configuration merges lists entry by entry and would silently mix them. Remove the stray copy — typically in a developer's `appsettings.Development.json`.
- **Changes take effect on restart.** Pack files are not watched.
- **Nothing in the pack but `brand/` and the listed, verified files in `media/` is served.** `media/` is never mounted as a directory: a file there that `Site:Media` does not list answers 404. Without a pack, the same applies to a `media/` directory beside the application.

| Key | Required? | Behaviour |
|---|---|---|
| `Site:PublicBaseUrl` | No — **the switch** | Absent ⇒ no marketing site; one startup warning; token and legal pages unaffected. Present ⇒ must be an **HTTPS origin only** (no path, query, fragment or user info); the site is enabled and the identity marked \* in §2.2, at least one service, `Site:Home:MetaTitle`, `Site:ServicesPage:MetaTitle` and every service's `MetaTitle` become required. |
| `Site:Theme:PrimaryColor` / `AccentColor` | No | `#RRGGBB`. Primary ≥ 4.5:1 against white, accent ≥ 3:1 against the primary, or startup fails naming the key. Absent ⇒ neutral product defaults. Served as the generated `/site/theme.css` (D103). |
| `Site:Services` | When enabled | List of `{ Slug, Name, Summary, Offerings[], MetaTitle, Headline, MetaDescription, Sections[] }` (the last four from Slice 4). Each becomes the page `/leistungen/<Slug>`, matched exactly. `Slug` is lowercase ASCII with single hyphens (`tueren`, not `türen`) and unique — it becomes a URL the company must keep stable. `Name` unique ignoring case; `Summary` required; at least one non-blank offering. Validated whenever supplied, enabled or not. |
| `Site:Home:MetaTitle` | When enabled | The homepage `<title>`, used verbatim (text ≤ 70). **No fallback to the company name** — an enabled site without it fails startup, named with every other missing key (D104). Company-authored: the real value lives only in the private content pack. |
| `Site:Home:Headline` / `Subheadline` | No | Text ≤ 90 / ≤ 160. Absent headline ⇒ the `h1` is the company name; absent subheadline ⇒ no lead and no meta description. |
| `Site:Home:Advantages` / `Process` | No | None, or 2–6 `{ Title ≤ 60, Text ≤ 200 }`. Absent ⇒ that homepage section is omitted. See `CONTENT_PACK.md` §3.1. |
| `Site:ServicesPage:MetaTitle` | When enabled | The `/leistungen` overview's `<title>`, used verbatim (text ≤ 70). **No fallback**, like `Site:Home:MetaTitle` (D105). |
| `Site:ServicesPage:Headline` / `Intro` | No | Text ≤ 90 / ≤ 160. Absent headline ⇒ the `h1` is "Leistungen"; absent intro ⇒ no lead and no meta description. |
| `Site:Services[]:MetaTitle` | When enabled | Each service page's `<title>`, used verbatim (text ≤ 70). Every missing one is named in the single startup message (D105). |
| `Site:Media` | No | List of `{ Id, Alt, Caption, SourceRef, HasSocialImage }` (D106). Every entry's derivatives must be in the pack's `media/` directory, produced by `tools/RenoTrack.MediaPrep`. **Startup verifies each one** (exists, exact size, format, byte budget, no EXIF/GPS/XMP/IPTC/comments) **and refuses to start** naming the key and file. Every entry must be referenced; every reference must name an entry. Served only at `/medien/{file}`, only for listed files, with `Cache-Control: public, max-age=31536000, immutable` and a content-hash `?v=`. See `CONTENT_PACK.md` §3.3 and `MEDIA_PREPARATION.md`. |
| `Site:Home:HeroImage` / `Site:Services[]:Image` | No | A `Site:Media` id. Absent ⇒ that page's text-only hero. Service cards show photos only when every service has an `Image`. |
| `Site:Services[]:Headline` / `MetaDescription` / `Sections` | No | Text ≤ 90 / ≤ 160; `Sections` none or 1–4 `{ Heading ≤ 80, Paragraphs[1–4 × ≤ 600] }`. Offerings are limited to 12. **All page titles, and all supplied descriptions, must be unique** — a duplicate fails startup naming both keys. See `CONTENT_PACK.md` §3.2. |

---

## 3. `RenoTrack.Api`

| Section | Keys | Absence |
|---|---|---|
| `ConnectionStrings:RenoTrackDb` | — | Fails startup |
| `Jwt:*` | `Issuer`, `Audience`, `SigningKey` (at least 32 characters, at least 10 different ones; use a random one); `AccessTokenMinutes`/`RefreshTokenDays` have defaults | Fails startup naming the key at fault. **`SigningKey` is never committed.** |
| `Database:Mode` | `Verify` (default) or `Migrate` | `Migrate` is **hard-refused in Production**. Migrations are applied by an explicit deployment step. |
| `TokenLink:PublicBaseUrl` | The **Website's** origin, not the API's — this is what the customer's emailed link points at | Fails startup **when `Email:Enabled` is true**; absolute HTTPS. With email disabled it is not checked at startup; sending by WhatsApp (D163) then answers 500 and commits nothing. |
| `TokenLink:LifetimeDays` | SRS FR-6.4. Applies to Angebot **and invoice** links alike | Committed as 30 in the API's `appsettings.json`; there is no compiled-in fallback, so an absent or zero value fails startup naming the key. **An invoice link cannot be re-issued** (D99 covers Angebote only), so after this many days the customer's `/invoice/{token}` page and its PDF answer 410, and the page directs the customer to the company. Phase 14 Slice 3b (D114) left this lifetime unchanged; whether invoice links need longer, or a re-issue, is recorded in `NEXT_STEPS.md` |
| `Email:Enabled` | Stated explicitly, so deployed behaviour is visible in a tracked file | `false` ⇒ `LoggingNoOpEmailSender`, and no email configuration is required |
| `Email:*` when enabled | `Host`, `Port`, `SecurityMode`, `FromAddress`, `FromDisplayName`, `AdminRecipients` (≥1). Optional: `ReplyToAddress`; `Username`+`Password` together or not at all | Fails startup |
| *(no key)* — **time-zone data for `Europe/Berlin`** | Not configuration: the operating system's time-zone database. Invoice dates and invoice-number years are read in that zone, fixed by decision (D111 Part 6) | **Fails startup**, naming the zone. Windows has it; on Linux install `tzdata` — some minimal container images ship without it |
| `FileStorage:RootPath` | Where inspection photos and — since Phase 14 Slice 3a — **every issued invoice's archived PDF** are stored (`invoices/{id}/…`, **D113**) | Fails startup. The archived PDF *is* the issued invoice and is never regenerated (BR-15), so this directory holds legal records: it must be durable, outside the application directory, and backed up. How long invoices must be kept is a legal question for the company and its adviser; no retention period is set or enforced by the system. |
| `CompanyLegalIdentity:*` | Read by the **API** (see the rows in §2.2 for each key) | Does not fail startup — it warns. **Sending an invoice (D113) and, since D155, sending an Angebot renders its PDF**, so without a complete identity both fail with a **500** (a deployment defect, deliberately never a 409, **D113**) and nothing is issued. |
| `DevelopmentBootstrap:*` | Development-only account provisioning | Three independent guards; **enabled outside Development throws**, never silently skips. No password is ever compiled in. Since D117 each password must satisfy the 12-character policy (upper, lower, digit, symbol), or startup fails naming the account and its key. |
| `Jwt:AccessTokenMinutes` | Default 15 | **Also the access-token tail (D117):** after an Admin resets or deactivates an account, or a user changes their own password, access tokens already issued stay valid for up to this many minutes. Refresh tokens are revoked immediately. Raising it lengthens that window. |
| `LeadIntake:WebsiteKey` | The shared secret the company website's backend sends with every contact-form submission (**D118**). At least 32 printable ASCII characters without spaces. **Secret: environment or secret store only** (`LeadIntake__WebsiteKey`) | Present but empty, short or malformed ⇒ fails startup naming the key, never the value. **Absent ⇒ `POST /api/v1/leads` accepts submissions without a key. That is compatibility for existing environments, not a finished production state: configure the key before a company website is connected.** Setup: `LEAD_INTAKE_INTEGRATION.md` |

**`Email:AdminRecipients` is deliberately independent of the Identity Admin role (D71).** Holding the Admin role does not subscribe an account to operational mail, and appearing in this list confers no dashboard permission.

---

## 3a. The roles and the first Admin account — `tools/RenoTrack.AccountProvisioning` (D117, D119)

In Production the API never creates a role or a user at startup. After the migrations, a fresh database has the schema and nothing else: the API refuses to start until `initialize-roles` has run, and **nobody can sign in** until `provision-admin` has.

| Input | How it is supplied |
|---|---|
| Target database | Environment variable **`ConnectionStrings__RenoTrackDb`**. Never an argument, so it does not land in shell history or the process list. |
| Environment | `DOTNET_ENVIRONMENT`; defaults to `Production` when absent. |
| Password | Prompted twice with hidden input, or the first line of redirected standard input. **Never an argument**: one containing `password`/`passwd`, or `-p`, is refused. |

```
initialize-roles
provision-admin --email <address> --name <display name> [--additional-admin]
reset-admin-password --email <address>
```

- **It never migrates.** On a database that is not ready it exits 2 and changes nothing.
- **`initialize-roles`** (D119) creates `Admin` and `Inspector`, both or neither, and no account. It takes no argument and no password, and running it again changes nothing. It needs connection pooling, which is on by default.
- **Exactly one Admin unless asked.** A second `provision-admin` is refused (exit 3) unless `--additional-admin` is given. An existing email is refused, compared case-insensitively. Running it twice is safe.
- **Exit codes:** 0 success · 1 usage · 2 database not ready · 3 refused · 4 password rejected by the policy (12+ characters, upper, lower, digit, symbol).
- **`reset-admin-password`** is the break-glass path for a locked-out Admin. It sets a temporary password that must be changed at next sign-in, and ends every session the account holds.
- It prints the new account's id and nothing secret, and writes an `AccountProvisioned` / `UserPasswordResetByAdmin` audit row with no actor.
- The login it runs under needs to read `__EFMigrationsHistory`, and to read and write `AspNetRoles` (written only by `initialize-roles`), `AspNetUsers`, `AspNetUserRoles`, `RefreshTokens` and `AuditLogs`. It needs **no** DDL permission.
- **Inspectors are not created with this tool.** The Admin creates them in the Dashboard (`/benutzer`).

---

## 4. Two settings that are safe by default and wrong by omission

**`TrustedForwarders` is empty in every committed configuration**, so both applications partition rate limits and log addresses by the immediate peer. Since Phase 14 Slice 3b the customer's invoice page and its PDF download (two API calls) share the public bucket with the Angebot pages (D114). That is the safe default and never *wrong* — only less precise. But a real deployment behind a reverse proxy **must** name it, or every caller counted by connection address shares one rate-limit bucket. That is every customer on the token-link routes, and every contact-form submission without a valid intake key and visitor address (D118).

- `KnownNetworks` entries must be the **canonical** network address for their prefix: `10.0.0.1/8` is refused at startup rather than silently widened to `10.0.0.0/8`. To trust a single host use `KnownProxies`.
- **Never list the company website's server here (D118).** This list is for RenoTrack's own reverse proxies (and `RenoTrack.Website`, D97), and it applies to every route, the customer token links included. The company website names its visitor in `X-RenoTrack-Visitor-IP`, which the API believes only beside a valid `LeadIntake:WebsiteKey` and only to choose the rate-limit bucket of `POST /api/v1/leads`. Without a valid key that header is ignored and the connection's address is used. It changes nothing on any other route and does not replace this list.
- **It also decides whether the API sends HSTS (D119).** Behind a proxy that ends TLS, the API learns that a request was HTTPS only from a trusted `X-Forwarded-Proto`.
- **The API and the Website each read one forwarding step.** If the Website calls the API through the public proxy, customers can end up in one rate-limit bucket. Give `PublicApi:BaseUrl` a direct internal address (`RUNBOOK.md` §7).
- A `/0` network is refused at startup (D146).

---

## 4a. Logging — what configuration may and may not change (D101)

Both applications serve URLs whose path **is** a customer credential (`/angebot/{token}`, `/api/v1/public/angebote/{token}`, and since Phase 14 Slice 3b `/invoice/{token}`, `/invoice/{token}/pdf`, `/api/v1/public/invoices/{token}` and `.../document`, D114). Logging configuration is therefore part of the security boundary, and only some of it is enforced in code.

| Concern | Enforced by | What an operator may change |
|---|---|---|
| ASP.NET's per-request `RequestPath` scope | **Code.** `HostingRequestScopeSuppression` turns `Microsoft.AspNetCore.Hosting.Diagnostics` off for every provider, after configuration is read | Nothing. No configuration value re-enables it, and none should be attempted: it is the scope that wrote tokens into the Windows Application event log |
| Request trace ids (`TraceId`/`SpanId`) | **Code.** `RequestActivityTracing` | Nothing needed. Scope-writing sinks (EventLog, JSON console with scopes, OpenTelemetry) are safe for this scope now and carry ids, not paths |
| Everything else under `Microsoft.AspNetCore` | **Configuration only** | Keep at **`Warning` or quieter**. At `Information`, MVC logs `redirecting to /angebot/<token>` after every customer decision |
| Website → API HTTP clients | **Code.** `RemoveAllLoggers()`, applied to **both** typed clients (Angebot and, since Phase 14 Slice 3b, invoice) by the one registration helper `PublicApiClientRegistration`, and `System.Net.Http.HttpClient: Warning` as defence in depth | Nothing |

- **`RequestId` does not appear in logs.** It lived only in the suppressed scope. Correlate on **`TraceId`**. For API errors, the ProblemDetails `traceId` is `00-<TraceId>-<SpanId>-00`.
- **Trace ids are caller-controlled.** An inbound `traceparent` header is honoured, so a client can choose the `TraceId` its requests are logged under. Treat trace ids as untrusted correlation metadata: never as an identity, never in an authorization, rate-limit, audit or deduplication decision.

---

## 5. Before launch

- [ ] Every wiring key above supplied; both applications start.
- [ ] `CompanyIdentity:DisplayName` and `Email:FromDisplayName` name the **same** company.
- [ ] `ContentPack:RootPath` names the company's pack, outside the application directory and outside any product checkout; the startup log line "Content pack loaded from …" reports the expected service count.
- [ ] **`AllowedHosts`** names exactly the canonical host and its `www.` counterpart (D103). The Website redirects only that one derived alias to the canonical origin and leaves every other host alone, so refusing unknown hosts is `AllowedHosts`' job. The TLS certificate covers **both** hosts (an `http://www…` request takes two hops), and the reverse proxy passes the original `Host` header — `X-Forwarded-Host` is deliberately not trusted.
- [ ] `Site:PublicBaseUrl` is the canonical origin the site is served on, and names the **same** origin as the API's `TokenLink:PublicBaseUrl` — the two applications cannot check each other.
- [ ] `Legal:Impressum` and `Legal:Datenschutz` carry real text — **FR-1.4 is open until they do.**
- [ ] **`LeadIntake:WebsiteKey` is configured before the company website is connected (D118).** A connected website without it is not a finished deployment. Confirm that `POST /api/v1/leads` without the key answers 401, that the website keeps the key server-side, and that no proxy logs the `X-RenoTrack-Intake-Key` header. Full checklist: `LEAD_INTAKE_INTEGRATION.md`.
- [ ] **`TrustedForwarders` names the real reverse proxy** when the API is deployed behind one. Both rate limiters partition on the connection's address by default, so an unconfigured trust list collapses all such callers into one bucket — with `RateLimiting:LeadIntake` at five per ten minutes, five submissions close the contact form for all of them. The one exception is the company website's submissions with a valid intake key and a visitor address, which are counted per visitor (D118). Name only RenoTrack's own proxies here, never the company website. Verify with real `KnownProxies`/`KnownNetworks` values, never guessed ones, and confirm a throttled request returns 429 for one client while another still succeeds.
- [ ] `CompanyIdentity:LogoOnDarkPath`, if set, resolves to a file actually present in the `brand` directory, and the artwork is the **reversed** variant. A positive mark here is accepted by validation and renders as fragments on the dark band — check it by eye, not by startup output.
- [ ] `CompanyIdentity:LogoPath` resolves to a file actually present in the `brand` directory beside the application. A wrong path only warns, and the page then shows the company name in the logo's place. That is indistinguishable from "no logo" by eye, so check `GET /brand/<file>` answers 200 rather than looking at the page. The `brand` directory is resolved against the content root, which is the project directory under `dotnet run` and the publish directory when published.
- [ ] `Logging:LogLevel:Microsoft.AspNetCore` is `Warning` or quieter in **both** applications (see §4a).
- [ ] Event logs on hosts that ran a pre-D101 build have been reviewed. They may hold customer tokens, and clearing them is an operator decision.
- [ ] `TrustedForwarders` names the real proxy, and nothing wider.
- [ ] `AllowedHosts` names the real host in both applications instead of `*`.
- [ ] The email check (`RUNBOOK.md` §9) arrived, and the scheduled backup passed its restore test (§4).
- [ ] No startup warning left unexplained — each one names a key that is genuinely intended to be unset.
- [ ] Migrations applied with the package's migration bundle, roles created with `initialize-roles` (§3a); `Database:Mode` left at `Verify`.
- [ ] The backup has been restored once as a rehearsal (`RUNBOOK.md` §4), and the Website runs under an account whose Data Protection keys survive a restart (`RUNBOOK.md` §8).
- [ ] **The first Admin provisioned with the tool (§3a)**, signed in once, and the Inspector accounts created from `/benutzer`. Each Inspector changes the temporary password at first sign-in. No `--additional-admin` account exists unless it was intended.
- [ ] `CompanyLegalIdentity:*` is complete on the **API** host — legal name, street, postal code, locality, a tax number or VAT ID, and the **IBAN**. Without it neither an Angebot nor an invoice can be sent (D113, D155). Check by sending one test invoice and opening its PDF.
- [ ] `FileStorage:RootPath` is on durable storage that is backed up: it holds every issued invoice's archived PDF, which is never regenerated (BR-15). Agree the retention period with the company's adviser.
- [ ] The API host has time-zone data for `Europe/Berlin` (on Linux, the `tzdata` package). Without it the API refuses to start — by design, since invoice dates and number years depend on it (D111 Part 6).
