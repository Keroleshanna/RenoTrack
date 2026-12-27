# ARCHITECTURE_DECISIONS.md — Chronological Decision Log

**Purpose:** every significant architectural decision made on RenoTrack, in the order it was made, with the problem it solved, what else was considered, what was chosen, why, and what it costs. This is not a summary — treat every entry as authoritative and complete. If you are tempted to revisit a decision here, first re-read its "Why Chosen" and "Consequences" sections; only reopen it if you have genuinely new evidence (a real bug, a new requirement, an actual documented contradiction), not a stylistic preference.

Numbering is chronological across the whole project, not per-phase.

**Files that older entries name and that no longer exist** (D151): `PROJECT_STATE.md`, `HANDOFF_PROMPT.md` and every `PHASE*_PROGRESS.md` except Phase 13's. They were work logs. So were most sections of the old `NEXT_STEPS.md`, whose section numbers older entries cite. All of it is in the git history at commit `2c78be2`.

---

## D1 — Clean Architecture Dependency Rule Enforced by Real Project References

**Problem:** A layering convention stated only in a document (Architecture.md) is easy to violate accidentally — nothing stops a future contributor from adding `using RenoTrack.Infrastructure` inside `RenoTrack.Domain`.

**Alternatives considered:** (a) Document the rule and rely on code review discipline. (b) Enforce it via architecture-testing tools (e.g. NetArchTest). (c) Enforce it via actual `ProjectReference` entries, so a violating `using` simply fails to compile.

**Final decision:** (c). `RenoTrack.Domain.csproj` has zero `<ProjectReference>`. `RenoTrack.Application` references only `Domain`. `RenoTrack.Infrastructure` references both `Application` and `Domain` **explicitly** (see D-Infra-Explicit below). `RenoTrack.Api` references `Application` and `Infrastructure`. `Website`/`Dashboard` reference nothing backend.

**Why chosen:** A missing project reference produces an immediate compiler error, not a lint warning someone can ignore. This is the cheapest, most reliable enforcement available and requires no extra tooling/NuGet package.

**Consequences:** Any new cross-layer dependency requires an explicit, visible `dotnet add reference` command — a deliberate friction point that surfaces layering violations at the moment they'd be introduced, not later in review.

---

## D2 — Infrastructure References Domain Explicitly, Not Just Transitively

**Problem:** SDK-style .NET projects make `ProjectReference`s transitive by default — `Infrastructure → Application → Domain` means `Infrastructure` can already use `Domain` types without its own direct reference, purely because C# project references propagate.

**Alternatives considered:** (a) Rely on the transitive reference (compiles fine, one less line in the `.csproj`). (b) Add an explicit `Infrastructure → Domain` reference even though it's redundant for compilation.

**Final decision:** (b) — added explicitly.

**Why chosen:** `Infrastructure` will directly consume `Domain` entities as a first-class concern (EF Core `DbContext` with `DbSet<Lead>`, `DbSet<Angebot>`, etc., and repository implementations) — not an incidental usage of something `Application` happens to expose. The `.csproj` should honestly declare what a project actually uses; hiding a real, direct dependency behind transitive resolution is fragile (if `Application`'s own reference to `Domain` were ever marked `PrivateAssets="all"`, `Infrastructure` would silently break with no local explanation) and misleading to anyone reading the project file.

**Consequences:** One extra `<ProjectReference>` line with no functional difference today, but a clearer, more resilient dependency graph. This same reasoning (declare real usage explicitly, don't rely on what happens to compile) recurs — see D9 (`Domain.Tests`) and the general principle in `CLAUDE.md` §1.

---

## D3 — `TreatWarningsAsErrors` Solution-Wide, With a Narrow Escape Hatch

**Problem:** Compiler/analyzer warnings accumulate silently if not enforced; a growing pile of ignored warnings erodes trust in what "clean build" means.

**Alternatives considered:** (a) Leave warnings as warnings (default). (b) `TreatWarningsAsErrors=true` with no exceptions. (c) `TreatWarningsAsErrors=true` plus a `WarningsNotAsErrors` list for specific, consciously-accepted advisory IDs.

**Final decision:** (c), set in `Directory.Build.props` (applies to every project via MSBuild import order).

**Why chosen:** Full enforcement (b) risks blocking the whole solution's build over something as narrow as a single NuGet security-advisory warning that's already been triaged and deliberately accepted (or, more commonly, patched — see D4). A per-ID escape hatch keeps the default strict while allowing a specific, reviewed exception.

**Consequences:** As of this writing, `WarningsNotAsErrors` contains `NU1903` (defensive, in case a future transitive package flags a vulnerability warning that needs triage time rather than an instant build break) — not because an unresolved vulnerability currently exists (the one found in Phase 0 was fixed outright, see D4).

---

## D4 — `Microsoft.OpenApi` Pinned to 2.7.5 (Security Fix, Not Suppression)

**Problem:** The default ASP.NET Core Web API template pulled in `Microsoft.OpenApi` 2.0.0 transitively via `Microsoft.AspNetCore.OpenApi` 10.0.10, triggering NU1903 for GHSA-v5pm-xwqc-g5wc (a high-severity stack-overflow-via-circular-schema-reference vulnerability, CVE-2026-49451).

**Alternatives considered:** (a) Suppress the warning via `NoWarn`/`WarningsNotAsErrors` and move on. (b) Pin the transitive package to a version above the advisory's fixed threshold.

**Final decision:** (b). Explicit `<PackageReference Include="Microsoft.OpenApi" Version="2.7.5" />` added directly to `RenoTrack.Api.csproj` (the advisory's fix version for the 2.x line; 3.5.4+ fixes the 3.x line, not applicable here).

**Why chosen:** Suppressing a warning about a real, confirmed vulnerability (not a false positive) is never the right default — the underlying risk still exists, just hidden. An explicit override to a patched version costs one line and actually closes the gap.

**Consequences:** Restoring the project no longer emits NU1903 at all for this package; verified by rerunning `dotnet restore` and observing the warning disappear.

---

## D5 — Never Force-Push to `main` (Incident-Driven)

**Problem (the actual incident):** During Phase 0, while both branches (`main` and `chore/phase-0-solution-bootstrap`) were being worked on in parallel by the AI assistant and the user, the assistant force-pushed a locally-rewritten `main` history (created via an orphan-branch restructuring to satisfy a different request — putting an empty first commit on `main`) without first fetching to check whether the user had already merged their own PR on GitHub. The user had, in fact, already merged PR #1 in the same window. The force-push silently overwrote that merge. It was only caught because the user noticed a subsequent "unrelated histories" error from GitHub when comparing a follow-up branch against `main` — the follow-up branch had been created from the assistant's *local*, stale view of `main`, which no longer matched what was really on GitHub.

**Root cause:** The assistant performed a destructive git operation (`push --force`) based on an assumption about remote state that was never re-verified immediately before the destructive action.

**Recovery:** Possible only because the overwritten commit objects had not yet been garbage-collected locally — `git log --oneline --all` after a fresh `git fetch` revealed the orphaned merge commit, which was then used to reconstruct the correct history via `git reset --hard` to that commit, followed by re-applying the newer (also-legitimate) work as a new commit on top, avoiding a second force-push by structuring the recovery as a fast-forward-compatible history instead.

**Final decision:** No force-push to `main`, ever, from this point forward. Every phase (or slice-group) develops on its own branch, merged only via Pull Request. Before any push, `git fetch origin` first and diff against what's actually there.

**Why chosen:** The user explicitly stated this as a durable rule after the incident, and it is now recorded as a memory/feedback entry outside this repo as well (`feedback_git_workflow_rules.md` in the assistant's persistent memory). The cost of an extra `git fetch` before any push is negligible compared to the cost of silently destroying a collaborator's just-completed work.

**Consequences:** All subsequent phases accumulate commits on a long-lived feature branch and open exactly one PR per phase (or per meaningfully-sized slice-group within Phase 2), never touching `main` directly. See `CLAUDE.md` §19.

---

## D6 — Full Solution Structure (Website, Dashboard) Built in Phase 0, Not Deferred

**Problem:** Architecture.md §3 describes six projects (`Domain, Application, Infrastructure, Api, Dashboard, Website`), but the original Phase 0 plan only scaffolded the four backend projects, deferring `Website`/`Dashboard` to Phases 10/13.

**Alternatives considered:** (a) Scaffold only backend projects now, add front-ends later exactly when their phase arrives. (b) Scaffold the full six-project structure immediately, even with `Dashboard`/`Website` empty, so the solution matches Architecture.md from day one.

**Final decision:** (b), per explicit user request during Phase 0 review.

**Why chosen:** Matching the documented full structure from day one avoids retrofitting it later and lets the solution's shape be reviewed as a whole immediately, rather than growing piecemeal in a way that could reveal structural surprises mid-project.

**Consequences:** `RenoTrack.Website` (Razor Pages) and `RenoTrack.Dashboard` (Angular 20) exist as empty/default-template skeletons. Neither references any backend project (Architecture §3: front-ends talk to the API over HTTP only) — verified structurally (zero `ProjectReference`/backend imports in either). Default template boilerplate (Angular's welcome page, ASP.NET's WeatherForecast sample) was stripped since it added no value and would only be replaced later anyway.

---

## D7 — `RenoTrack.Domain.Tests` as Its Own Project, Not Folded Into `Application.Tests`

**Problem:** Architecture.md §3 originally documented only two test projects (`Application.Tests`, `Api.Tests`). Domain-layer unit tests needed a home, and the two-project structure would have forced them into `Application.Tests`, even though they test Domain entities directly with no Application-layer involvement at all.

**Alternatives considered:** (a) Put Domain tests inside `Application.Tests` (matches the documented structure exactly, adds a direct `Domain` reference to that project). (b) Create a dedicated `RenoTrack.Domain.Tests` project referencing only `Domain`.

**Final decision:** (b).

**Why chosen:** The same "explicit dependency, structurally enforced" reasoning as D2: a dedicated project whose only reference is `Domain` makes it *impossible*, not just discouraged, for a "Domain test" to accidentally depend on Application-layer concerns (handlers, validators, DTOs). Naming a test file "Application.Tests" while testing pure Domain logic would also be misleading to a future reader. Architecture.md §3 was updated to document this as the real structure (see D26/`CLAUDE.md` §15 for the general "keep docs in sync with reality" discipline).

**Consequences:** `tests/RenoTrack.Domain.Tests/` exists, referencing only `RenoTrack.Domain`. `RenoTrack.Domain.csproj` has `<InternalsVisibleTo Include="RenoTrack.Domain.Tests" />` so this project alone can construct/test `internal`-constructor child entities (`InspectionPhoto`, `AngebotSection`, `AngebotItem`) directly, while every other assembly (`Application`, `Infrastructure`, `Api`) remains unable to bypass the aggregate root.

---

## D8 — Lead: Self-Guarded Transitions, Cross-Aggregate Coordination Lives in Application

**Problem:** StateMachine.md §1.3's guard column for Lead's transitions mixes two fundamentally different kinds of condition: some are checkable from Lead's own current state alone (e.g. "is Status currently New?"), others require knowledge of a different aggregate entirely (e.g. "Inspection belongs to this Lead," "no other open Angebot exists," "TokenLink valid & unused"). A naive reading might try to make `Lead` itself somehow aware of `Inspection`/`Angebot`/`TokenLink` to check all of these.

**Alternatives considered:** (a) Give `Lead` references/dependencies to `Inspection`, `Angebot`, `TokenLink` so it could check everything itself. (b) `Lead` enforces only what it can determine from its own state; everything else becomes the Application layer's job, performed by executing the operation on the *other* aggregate first, then calling the matching `Lead` transition method only once that succeeds.

**Final decision:** (b).

**Why chosen:** Giving `Lead` type-level knowledge of three other aggregates would create a tangled dependency graph inside the Domain layer and violate the whole point of separate aggregates (each owns its own consistency boundary). The self-guard-only design keeps `Lead` genuinely independent — it has zero compile-time references to `Inspection`, `Angebot`, or `TokenLink` as types.

**Consequences:** Every `Lead` transition method (`MarkInspectionScheduled`, `MarkInspectionDone`, `MarkAngebotInProgress`, `MarkAngebotSent`, `MarkWon`, `MarkLost`) checks only `Status`. Application-layer handlers are responsible for the cross-aggregate half of each guard, and — critically — for calling the other aggregate's operation *first*, only calling the `Lead` method once that operation has already succeeded (e.g. `ScheduleInspectionCommandHandler` creates the `Inspection` first, then calls `lead.MarkInspectionScheduled()`).

---

## D9 — `Lead.AssignInspector` Has No Status Guard (Deliberately)

**Problem:** Should assigning/reassigning a Lead's Inspector be restricted to certain `LeadStatus` values?

**Alternatives considered:** (a) Restrict it (e.g. disallow reassignment once `Won`/`Lost`). (b) No restriction at all.

**Final decision:** (b) — no `LeadStatus` guard, and the method never changes `Status`.

**Why chosen:** Neither StateMachine.md nor PermissionMatrix.md places any restriction on when this administrative action may happen. Inventing a restriction here would mean encoding a new business rule that doesn't exist in the source documents, not implementing one that does. Recorded explicitly in `Architecture.md` §6.2 so a future reader understands this absence is intentional, not an oversight — and the recommendation, if a restriction is ever wanted, is to add it as a new numbered `BR-n` in `BusinessRules.md` first, not silently add a guard.

**Consequences:** `AssignInspector(int inspectorId)` is a plain setter-shaped method with input validation only implicit (an `int`, no null check needed); callable from any `LeadStatus`, any number of times.

---

## D10 — `ItemUnit` as a Value Object, Not a Plain Enum, Not an Enum+String Pair

**Problem:** SRS FR-4.3 lists five standard units (`m², Stk, lfm, pauschal, m`) but explicitly says "etc." — unlike `LeadStatus`/`AngebotStatus`, which have exhaustive, closed transition tables, this list is *deliberately open*. A plain closed enum would contradict the SRS; a naive open representation (an enum plus a separate nullable `string CustomLabel`) can represent contradictory states (e.g. `Kind=SquareMeter` with a non-null `CustomLabel`, or `Kind=Custom` with no label at all).

**Alternatives considered:** (a) Closed enum with only the five named units (rejected — contradicts SRS's own "etc."). (b) Plain string, fully free-form (rejected — no type safety for the five common cases, no defense against near-duplicate values). (c) Enum + nullable string as two independent public fields (rejected — allows contradictory states). (d) A Value Object (`ItemUnit`) with a private constructor and validating static factories, making contradictory states unconstructable.

**Final decision:** (d).

**Why chosen:** The same "make invalid states impossible to construct, not just checked" philosophy applied throughout — matches D8's reasoning that the type itself should protect its own invariants rather than relying on callers to remember validation.

**Consequences (including a subtle edge case resolved during design):** `ItemUnit.Custom(label)` rejects — case-insensitively — any label matching one of the five reserved standard codes (`m2, Stk, lfm, pauschal, m`). This was a deliberate resolution to a real ambiguity: if `Custom("m2")` were allowed, a value round-tripped from storage as the string `"m2"` could not be distinguished from the genuine standard `SquareMeter` unit. Rejecting the collision **at construction time** (fail fast, loud, immediate) was chosen over trying to guess the right interpretation at deserialization time (silent, ambiguous, surprising to whoever entered the custom value). `Code`/`FromCode` are the single round-trip surface Infrastructure will use in Phase 3 (a `ValueConverter<ItemUnit, string>` mapping to one string column, matching ERD.md's single-column design) — Domain has zero EF Core awareness or reference.

---

## D11 — `Money` Value Object, BR-11 (Rounding Policy), and the `FromExact`/`RoundedPerBR11` Split

**Problem 1 (the underlying gap):** No source document (SRS, Architecture, BusinessRules, ERD) specified any rounding strategy for monetary calculations, yet different reasonable choices (round-at-each-step vs. round-only-at-the-end; away-from-zero vs. banker's rounding) produce different final Euro-cent totals on a legally significant document (BR-5, §14 UStG).

**Problem 1 — Final decision (this became BR-11):** Round every calculated value (line totals, then per-VAT-rate amounts) to 2 decimal places immediately upon computation, using `MidpointRounding.AwayFromZero`. Section/net totals are plain sums of already-rounded values — no re-rounding at the sum level. Gross total is the sum of the (already-rounded) net total and the (already-rounded) per-rate VAT amounts.

**Why chosen (Problem 1):** Rounding immediately and always summing already-rounded values guarantees every number shown anywhere always adds up exactly to the numbers displayed above it, avoiding an apparent "off by one cent" discrepancy that would look like an error to a customer manually checking a document. `AwayFromZero` matches standard German commercial rounding convention, more so than .NET's default `ToEven` (banker's rounding).

**Problem 2 (should this be centralized in a type?):** Once codified as BR-11, should the rounding logic live as a repeated `Math.Round(...)` call at every place a monetary value is derived, or be centralized?

**Alternatives considered:** (a) Repeat `Math.Round(x, 2, MidpointRounding.AwayFromZero)` at each call site. (b) A `Money` Value Object centralizing the rule.

**Final decision:** (b) — introduced specifically because BR-11 is now a *named, numbered business rule* needing one enforcement point, and because Architecture §6.1 already states the same calculation is reused for Invoices (a second aggregate, not yet built) — reuse across at least two aggregates plus real legal consequences of getting it wrong were the two conditions that tipped this from "would be over-engineering for a one-off" to "clearly justified."

**Problem 3 (is the rounding policy intrinsic to `Money`, or does baking it into the only construction path over-couple `Money` to today's specific policy?):** Raised explicitly during design review — is `Money`'s core concept "an amount, always exact to 2 decimals" (a fact about currency, permanent) separable from "how a raw calculation gets rounded down to that representation" (a policy, potentially subject to change)?

**Alternatives considered:** (a) One factory (`Money.Of(decimal)`) that always silently applies BR-11's rounding — rejected, because it conflates a permanent invariant with a named, specific, potentially-future-pluggable policy, and a generically-named factory hides that a business rule is being invoked. (b) Split into two factories: `FromExact(decimal)` (validates the input is *already* exact to 2dp, throws otherwise — for trusted/already-correct values like a user-entered price) and `RoundedPerBR11(decimal)` (explicitly named after the rule it implements, for raw multi-decimal calculation results).

**Final decision:** (b).

**Why chosen:** `Money`'s own private-constructor invariant ("must already be exact to 2dp") is a currency fact, not a policy — it stays permanent regardless of any future rounding-policy change. `RoundedPerBR11`'s explicit naming means a hypothetical future second policy for a different financial workflow becomes a second, equally explicit, equally named factory (e.g. `RoundedPerSomeOtherRule`) — not a silent change to behavior every existing call site already depends on.

**Problem 4 (should `Money` have a multiplication operator, e.g. `Money * decimal`?):** Raised alongside Problem 3 — is `operator *` genuinely useful given most calculations (`Quantity × UnitPrice`) originate as raw decimals before becoming `Money`?

**Final decision:** No multiplication operator on `Money`. Only `+` (safe — adding two already-rounded values never produces new precision, so no re-rounding needed) and `Sum(IEnumerable<Money>)`.

**Why chosen:** A `Money * decimal` operator returning `Money` would have to silently apply rounding internally to stay valid — exactly the "hidden policy application behind an innocuous-looking operator" problem D11 already rejected for the factory design. Removing it forces the rounding boundary (`RoundedPerBR11`) to stay visibly present at the exact point in the code where BR-11 actually applies (e.g. `AngebotItem.LineTotal => Money.RoundedPerBR11(Quantity * UnitPrice.Amount)`), rather than hidden inside `UnitPrice * Quantity`.

**Consequences:** `Quantity` stays a plain `decimal` on `AngebotItem` (never wrapped in a Money-like type) — only genuinely-monetary fields (`UnitPrice`, `LineTotal`, `Subtotal`, `NetTotal`, `GrossTotal`, `VatBreakdownLine.NetAmount/VatAmount`) are `Money`. Verified with tests covering real midpoint-rounding edge cases (`1.005 → 1.01`, `-1.005 → -1.01`, `0.125 → 0.13`) using `decimal` literals specifically to avoid `double`-precision artifacts.

---

## D12 — `AngebotItem`: No Update/Remove Method (Left Open, Not a Rule)

**Problem:** Should `AngebotItem` support in-place editing after creation (e.g. fixing a mis-typed quantity)?

**Alternatives considered:** (a) Assume editing should be supported and build `Update(...)` (reasoning: FR-4.7 mentions saving a draft and returning to it later, implying some form of ongoing editing). (b) Note that Architecture §5.2's representative endpoint list has no PATCH/DELETE for individual items (only `POST .../items` to add one) and treat this as evidence that in-place editing may not be intended — build no update method, but explicitly do **not** document this absence as a permanent rule, since "no endpoint happens to be documented yet" is not the same as "editing is forbidden."

**Final decision:** (b), with the explicit distinction preserved: this is a deliberately open question, revisited only with real evidence, not treated the same way as `BR-10`'s Inspection immutability (which *is* backed by explicit business reasoning about evidentiary integrity).

**Why chosen:** The user specifically pushed back on an earlier draft of this reasoning that risked conflating "no evidence either way" with "editing is forbidden" — the correct position is narrower: build nothing now, document nothing as a permanent decision, and leave the door open.

**Consequences:** Corrections to an existing `AngebotItem` currently require removing and re-adding an item via the owning `AngebotSection`/`Angebot` (no remove method exists yet either, for the same reason). No `Architecture.md` note or `BusinessRules.md` entry claims this is final.

---

## D13 — `Angebot` Is the Sole Public Entry Point for Its Sections/Items

**Problem:** Sequence Diagram §4's literal pseudocode shows `section.AddItem(...)` and `angebot.RecalculateTotals()` as two separate calls — read literally, this would let the Application layer add an item to a section without ever triggering the Angebot-level totals recalculation, if a handler forgot the second call.

**Alternatives considered:** (a) Make `AngebotSection.AddItem` public, matching the diagram's literal shape, and trust every handler to also call `Angebot.RecalculateTotals()` afterward. (b) Make `AngebotSection`'s constructor and `AddItem` method `internal`, reachable only through `Angebot.AddSection(...)`/`Angebot.AddItemToSection(...)`, which wrap the child mutation and the resulting recalculation inside one atomic public operation.

**Final decision:** (b). The Sequence Diagram is treated as a conceptual description of *what* happens, not a literal specification of *which methods are public* — consistent with Architecture §6's own explicit statement that "child entities are only ever modified through their aggregate root."

**Why chosen:** (a) reintroduces exactly the kind of "caller must remember an extra step" footgun this whole project has consistently designed against (see D8, D10, D11's rejected alternatives). (b) makes it structurally impossible to leave `NetTotal`/`GrossTotal` stale from outside the aggregate.

**Consequences:** `AngebotSection`'s constructor and `AddItem` are `internal`; verified by reflection tests (`GetConstructors(Public)` empty, `GetMethod("AddItem", Public)` returns null). Same pattern applied to `AngebotItem`'s constructor.

---

## D14 — `Angebot.AddItemToSection` Takes the `AngebotSection` Object, Not a `sectionId`

**Problem:** The originally-agreed public API used `AddItemToSection(int sectionId, ...)`. While implementing it, a real bug was discovered: before EF Core assigns real database ids (not yet built as of Phase 2), every freshly-created `AngebotSection` within a given `Angebot` shares `Id == 0` — an id-based lookup inside `_sections` cannot reliably distinguish between multiple sections added in the same session, and would silently always resolve to whichever section happens to match first (`Id == 0`), a genuine correctness bug, not a style concern.

**Alternatives considered:** (a) Keep the `int sectionId` signature and accept the bug will surface once real persistence exists (rejected — this is a genuine, not hypothetical, defect). (b) Change the signature to accept the actual `AngebotSection` instance.

**Final decision:** (b). `AddItemToSection(AngebotSection section, ...)`, with an internal check (`_sections.Contains(section)`) verifying the passed object actually belongs to this aggregate, so the aggregate boundary is still enforced even though identity is now reference-based rather than id-based.

**Why chosen:** Reference equality doesn't depend on persistence having happened, sidestepping the zero-id ambiguity entirely, and works correctly both before and after Phase 3 assigns real ids — the Application layer will simply resolve which section a request targets (e.g. from a route id, once ids are real) by reading the already-loaded `Sections` collection, then pass the resolved instance in. This signature does not need to change once Phase 3 arrives.

**Consequences:** This entity-identity-instability problem recurred later in `RenoTrack.Application`'s test fakes too (see D-Fakes below) for the exact same underlying reason, confirming it as a general pattern to watch for, not a one-off.

---

## D15 — `Angebot.NetTotal`/`GrossTotal`: Stored + Privately Recalculated, Not Computed Properties (Reconsidered Mid-Design)

**Problem:** Following the same "computed, never stored" reasoning already applied to `AngebotItem.LineTotal`/`AngebotSection.Subtotal` (no ERD-stated performance reason applies at that granularity), an initial proposal made `Angebot.NetTotal`/`GrossTotal`/`VatBreakdown` all pure computed properties too, eliminating the need for any `RecalculateTotals()` method at all.

**Pushback (from the user, during design review):** ERD.md explicitly documents `NetTotal`/`GrossTotal` as *cached/denormalized* columns, for a stated reason (fast list-page rendering, Wireframes.md B2) — a reason that specifically *does* apply at the Angebot level (unlike item/section granularity). The user also argued that an explicit, named `RecalculateTotals()` domain operation better expresses the ubiquitous language of the business process (Sequence Diagram §4 literally narrates "add item → recalculate totals" as a distinct conceptual step) than a silently-computed property, and that repeatedly recomputing a full tree walk on every property access is a real (if modest) inefficiency when a value is read multiple times within one request.

**Final decision:** Reverted the initial computed-property proposal. `NetTotal`/`GrossTotal` are stored fields (`{ get; private set; }`), kept current by a `private void RecalculateTotals()` called at the end of every public method that mutates the Sections/Items tree (`AddSection`, `AddItemToSection`).

**Why chosen:** Both of the user's objections were substantive, not stylistic — the ERD's stated caching rationale genuinely does apply at this level (unlike items/sections), and a private-only recalculation method still delivers the *same* structural guarantee the computed-property proposal was trying to achieve (no public way to leave totals stale), just via a different mechanism. The AI assistant's original position was not "wrong," but the user's counter-argument was strictly better once weighed, and the assistant explicitly conceded rather than defending the original proposal past the point its rationale held up.

**Consequences:** `VatBreakdown` remains a pure computed property regardless of this reversal, since it has no ERD column at all (nothing to denormalize) and is a variable-shaped collection, not a scalar — the reasoning for it was never in question, only `NetTotal`/`GrossTotal`. `Architecture.md` §6.1/§6.2 documents both the "why stored" reasoning for Net/Gross and the "why computed" reasoning for LineTotal/Subtotal/VatBreakdown side by side, explicitly contrasting them so a future reader sees this was a deliberate distinction, not an inconsistency.

---

## D16 — `Angebot.DecisionResult` Removed From the Domain Entirely (Not Even a Computed Property)

**Problem:** ERD.md documents a `DecisionResult` string column (`"Approved" | "Rejected"`) on `Angebot`, seemingly redundant with `Status` (which already reaches `CustomerApproved`/`CustomerRejected` — the same information, differently encoded).

**Alternatives considered:** (a) Keep it as a genuinely separate stored field, matching ERD literally. (b) Make it a computed property deriving the string from `Status` (the same "derive, don't duplicate" pattern used for `LineTotal`/`Subtotal`/`NetTotal`). (c) Remove it from the Domain model entirely — `Status` is the one and only authoritative fact; a presentation-friendly string is an Application/DTO/UI concern, not a Domain concept.

**Final decision:** (c).

**Why chosen:** The user specifically distinguished this from the `LineTotal`/`Subtotal` computed-property precedent: those are genuine *financial/domain* facts worth exposing as Domain concepts, whereas mapping an enum to a display string ("Approved"/"Rejected") is presentation/DTO-mapping work, not a Domain responsibility at all — adding even a computed property for it would still be Domain reaching into a concern that belongs one layer up.

**Consequences:** `Angebot` has no `DecisionResult` member of any kind. If a `DecisionResult`-shaped field is ever wanted at the persistence layer (e.g. for reporting convenience), that is an Infrastructure/Application-layer mapping decision made later, independently, not something Domain carries.

---

## D17 — `Angebot.CreateDraft(...)` Renamed to `Angebot.Create(...)`

**Problem:** The originally-agreed factory name mirrored Sequence Diagram §4's literal pseudocode (`Angebot.CreateDraft(...)`), but the aggregate is *always* created in `Draft` status — there is no other initial state, making the "Draft" qualifier redundant noise.

**Final decision:** Renamed to `Angebot.Create(...)`, matching the naming convention already used by `Lead.Create(...)`/`Inspection.Schedule(...)`/`CatalogItem.Create(...)`.

**Why chosen:** Simple, uncontroversial simplification — the qualifier added no information a reader didn't already know.

**Consequences:** Sequence Diagram §4 originally still referenced the old name (`Angebot.CreateDraft(...)`) in its pseudocode; this was a stale-documentation bug caught and fixed during Phase 2 (see D26/PHASE2_PROGRESS.md, `CreateAngebotCommand` slice) — a reminder that renaming Domain members requires a documentation sweep, not just a code change.

---

## D18 — BR-10: A Completed Inspection Is Immutable

**Problem:** No document explicitly stated whether an Inspector could keep adding photos or editing notes after marking an Inspection complete.

**Alternatives considered:** (a) Allow continued editing after completion (no restriction). (b) Forbid any further `AddPhoto`/`UpdateNotes` once `CompletedAt` is set, requiring a distinct future "reopen" action instead of silent post-completion editing.

**Final decision:** (b), formalized as BR-10 in `BusinessRules.md`.

**Why chosen:** A completed Inspection is the evidentiary basis the Angebot gets built from (SRS FR-3.4) — allowing silent edits afterward would blur exactly what evidence a subsequent Angebot was actually based on, creating audit ambiguity. This mirrors the same "lock after a workflow gate" pattern StateMachine.md §2.4 already applies to Angebot editing (locked after `InReview`), and the same "don't allow silent correction, require an explicit action" philosophy behind BR-7 (Lead) and, later, BR-12 (Catalog retirement).

**Consequences:** `Inspection.AddPhoto`/`UpdateNotes` both call a shared `EnsureNotCompleted(actionName)` guard, throwing `InvalidOperationException` naming both the action and the completion timestamp. No "reopen" use case exists yet — deliberately deferred as a distinct future feature, not built speculatively now.

---

## D19 — BR-12: Catalog Items Are Retired, Never Deleted

**Problem:** A direct contradiction was found between two documents while designing `CatalogItem`: `PermissionMatrix.md` §6 explicitly grants Admin a "Delete/retire a Catalog item" action, but `ERD.md`'s `CatalogItem` schema had no field at all to represent a deleted/retired state (no `IsActive`, `IsRetired`, or `Status` column).

**Alternatives considered:** (a) Implement a true hard delete (row removed from the database). (b) Introduce an `IsRetired` boolean flag; "delete" means setting it `true`, never removing the row.

**Final decision:** (b), formalized as BR-12, with `ERD.md` updated to add the `IsRetired` column and `PermissionMatrix.md`'s "Delete/retire" row clarified to state what "delete" actually means.

**Why chosen:** A hard delete would destroy the very traceability BR-8 depends on — every `AngebotItem.CatalogItemId` pointing at a deleted `CatalogItem` would become a dangling reference, breaking the "trace back to origin" capability even though BR-8 already ensures the *copied data* on the `AngebotItem` itself would remain intact. This also matches the project's now-consistent "never truly delete a historical record" philosophy (Leads never deleted, Invoices voided not deleted per BR-9, completed Inspections immutable per BR-10) — retiring CatalogItem fits that existing pattern far better than physical deletion would.

**Consequences:** `CatalogItem.Retire()` sets `IsRetired = true`; it is idempotent (retiring an already-retired item is a no-op, not an error — there is no meaningful "from" state to guard here, unlike an `AngebotStatus` transition). No `Delete`/`Remove` method or repository operation exists that removes a `CatalogItem` row. The eventual Catalog picker query (not yet built) is expected to filter out retired items.

---

## D20 — `CatalogItem.Create(...)`: Single Factory, Not Two (Admin vs. "Save As")

**Problem:** `CatalogItem` can originate two ways — Admin curating directly (SRS FR-4.8) or an Inspector's one-click "save as Catalog item" action from a custom Angebot line item (SRS FR-4.10, PermissionMatrix §6). Should these be two differently-named factory methods (`CreateByAdmin`/`CreateFromAngebotItem`) or one?

**Final decision:** One factory: `Create(title, defaultUnit, suggestedUnitPrice, defaultSpecification = null, createdFromAngebotItemId = null)`.

**Why chosen:** The two paths produce an identical Domain shape — the only difference (`CreatedFromAngebotItemId` set or not) is already expressed as an optional parameter, not a structural difference. *Who* is allowed to call this factory (Admin directly vs. any Inspector via "save as") is an authorization concern for the Application/API layer, not a Domain-shape distinction — consistent with the project's repeated position that Domain never encodes "who is calling" (see D8, D9, and the ownership-vs-authorization split in D31).

**Consequences:** `CatalogItem.Create(...)` has no notion of "who" created it beyond the optional traceability field; enforcing that only Admins can omit `createdFromAngebotItemId` (direct curation) while Inspectors must supply it (save-as) is left entirely to the not-yet-built Application-layer commands.

---

## D21 — `CatalogItem.Update(...)` Exists (Contrast With `AngebotItem`'s Deliberate Absence)

**Problem:** Should `CatalogItem` support in-place editing, given `AngebotItem` deliberately does not (D12)?

**Final decision:** Yes — `Update(title, defaultUnit, suggestedUnitPrice, defaultSpecification = null)` exists, changing every field except `CreatedFromAngebotItemId`/`CreatedAt` (both immutable historical facts about origin).

**Why chosen:** Unlike `AngebotItem` (no documented evidence either way), `PermissionMatrix.md` §6 **explicitly** documents "Edit an existing Catalog item — Admin F" as a real, granted capability. This is the clean, deliberate contrast the project draws between "build only what's evidenced" (D12) and "build what's evidenced, even if a sibling entity doesn't get the same treatment" — the two entities are not being treated inconsistently; they are being treated according to what their respective documents actually say.

**Consequences:** `Update(...)` duplicates the same two validation checks as `Create(...)` (title non-empty, price non-negative) — flagged by the user as a known, accepted minor duplication worth revisiting only if the pattern needs to change in the future, not urgent enough to refactor now.

---

## D22 — No MediatR; Hand-Rolled `ICommandHandler<TCommand, TResult>`

**Problem:** Phase 2 needed a CQRS-lite dispatch mechanism (Architecture §5.1 mentions the pattern by name but names no specific library).

**Alternatives considered:** (a) MediatR — industry-standard, gives pipeline behaviors (validation, logging, etc.) for free via decorators. (b) A single hand-written generic interface, no framework.

**Final decision:** (b).

**Why chosen:** This project is explicitly educational (the user's own framing from the very first message of the project: train a junior developer by making every step visible). MediatR's pipeline-behavior model is powerful but adds indirection that would hide exactly the orchestration steps the project exists to make explicit and traceable via "Go to Definition." SRS §8's own "favor the straightforward version" philosophy reinforces this. Adding MediatR later, if the project ever outgrows hand-rolled dispatch, is a contained, reversible change.

**Consequences:** Every handler calls its own `IValidator<T>.ValidateAndThrowAsync(...)` explicitly at the top of `HandleAsync` — there is no automatic validation pipeline step. Cross-cutting concerns (audit, notifications) are written out explicitly in each handler, not injected via a shared behavior.

---

## D23 — `IEmailSender` Uses Dedicated Notification Models, Never Feature DTOs

**Problem (a real dependency-direction bug caught mid-review, not a hypothetical):** `IEmailSender.SendNewWebsiteLeadNotificationAsync` was initially designed to take a `LeadDto` parameter directly. `IEmailSender` itself lives in `RenoTrack.Application.Common` — meant to be the *lowest-level* part of Application, depended upon by every feature folder, never depending on one. Taking `LeadDto` as a parameter made `Common` import `RenoTrack.Application.Leads.Dtos`, a feature-folder namespace — the dependency arrow pointing backwards from how the rest of the project is organized. Every future notification method (Angebot review, decision, etc.) would have compounded this, making `Common` depend on every feature in sequence.

**Alternatives considered:** (a) Leave it as-is (accept `Common` depending on `Leads`). (b) Make notification methods take only primitive parameters (no DTO at all) — avoids the dependency issue but produces long, unexpressive parameter lists as more fields are needed. (c) Introduce dedicated notification request models, living in `Application.Common.Notifications`, expressing exactly what each email template needs — narrower than the full feature DTO, and owned by `Common` itself rather than any feature.

**Final decision:** (c).

**Why chosen:** (c) keeps `Common` genuinely at the bottom of the dependency graph (it now depends only on its own `Notifications` sub-namespace) while keeping method signatures expressive and typed, rather than degrading to primitive soup. It also naturally produces narrower models than the full feature DTO would (e.g. `NewWebsiteLeadNotification` has only `LeadId, LeadName, LeadPhone, LeadEmail` — no `Address`/`Notes`/`Status`/`CreatedAt`, since a notification email genuinely has no use for those).

**Consequences:** Every subsequent notification (`AngebotSubmittedForReviewNotification`, `AngebotChangesRequestedNotification`) follows this same pattern from the start, with no repeat of the original mistake. This is treated as a permanent convention (`CLAUDE.md` §11), not a one-off fix.

---

## D24 — `AuditAction` as One Centralized, Growing Enum (Not Free Strings, Not Per-Entity Enums)

**Problem:** `IAuditService.LogAsync`'s `action` parameter was originally a plain `string`. The user flagged, before a second call site could drift, that free strings risk inconsistent naming across handlers over time (`"Created"` vs. `"Create"` vs. `"LeadCreated"` vs. `"Added"`, depending on who wrote which handler).

**Alternatives considered:** (a) Leave it as a `string`, rely on developer discipline. (b) Constants. (c) One shared enum for the whole system, entity-prefixed value names (`LeadCreated`, `AngebotSubmittedForReview`, ...). (d) Separate per-entity enums (`LeadAuditAction`, `AngebotAuditAction`, ...).

**Final decision:** (c).

**Why chosen over (d):** A single enum gives one place to see every possible audit action across the whole system — useful for whoever eventually builds the Audit Log UI (PROJECT_ROADMAP.md Phase 15) — without the proliferation of many small, thinly-populated per-entity enums. Entity-prefixed naming (`AngebotSubmittedForReview`, not just `SubmittedForReview`) was chosen even though `entityType` is already passed as a separate string parameter to `LogAsync`, because a self-descriptive value reads correctly on its own when scanning a raw list of actions (e.g. in a database query result or log), without needing to cross-reference `entityType` alongside it.

**Consequences:** `IAuditService.LogAsync`'s `action` parameter type changed from `string` to `AuditAction`. The enum started with a single value (`LeadCreated`) and grows by exactly one value per new command that needs to log something — never pre-populated with anticipated future values (same discipline as repository growth, D-Repo-Growth).

---

## D25 — BR-13: Scheduling an Inspection Automatically Assigns Its Inspector to the Lead

**Problem:** While designing `ScheduleInspectionCommand`, a real gap was found: `PermissionMatrix.md` §1 scopes an Inspector's own pipeline view by `Lead.AssignedInspectorId`, but no document explicitly stated that scheduling an Inspection for a given Inspector also assigns that Inspector to the Lead. Without this, a scheduled Inspector would never see the Lead in their own pipeline unless a separate, entirely undocumented "assign inspector" action happened to precede or follow scheduling every single time.

**Alternatives considered:** (a) Treat assignment and scheduling as two genuinely independent actions, requiring the Admin to call both separately every time (matches the absence of any explicit documented link). (b) Treat scheduling as implicitly performing the assignment too, formalized as a new numbered business rule.

**Final decision:** (b), formalized as BR-13.

**Why chosen:** The Inspector being scheduled is, self-evidently, the one performing work for that Lead — no scenario exists in current requirements where an Inspection would be scheduled for one Inspector while the Lead remains assigned to someone else (or no one). Requiring a redundant, always-paired second action for every scheduling event would add friction with no documented business value, and every other "implicit" behavior in this project's Domain (e.g. `ChangesRequested → Draft`) is one that's explicitly evidenced in the docs — this is the same category of "obviously-intended, just not spelled out" gap BR-10/BR-12 also addressed.

**Consequences:** `ScheduleInspectionCommandHandler` calls both `Inspection.Schedule(...)` and `Lead.AssignInspector(inspectorId)` in the same operation. `StateMachine.md`'s `New → InspectionScheduled` row and `PermissionMatrix.md`'s "Assign/reassign Inspector" row were both updated to cross-reference BR-13.

---

## D26 — Audit Target Principle: Log Against the Aggregate the Business Cares About, Not Necessarily the One That Changed Directly

**Problem:** While implementing `ScheduleInspectionCommand`, a question arose: an `Inspection` is created, but the real "business-meaningful" side effect is `Lead.MarkInspectionScheduled()`. Which entity should the audit entry target?

**Investigation:** `ERD.md`'s `AuditLog` table has **only** `EntityType`/`EntityId` — no cross-reference column that would let a query recover "everything that happened around this Lead" from a child-entity-typed row (e.g. no `LeadId` column on an `Inspection`-typed audit row). Combined with Wireframe C1's "Activity Timeline" being a **per-Lead** view (the only documented audit UI in the whole project), logging against `Inspection` would mean this event could never surface on the one screen designed to show it.

**Final decision:** Log against the aggregate whose state the *business* cares about (usually the one with the user-facing history screen), not necessarily the aggregate a command's side effect happens to create or touch most directly.

**Consequences and later reuse of this principle:**
- `ScheduleInspectionCommandHandler`/`CompleteInspectionCommandHandler` both log against `Lead`.
- `CreateAngebotCommandHandler` also logs against `Lead` (not the newly-created `Angebot`) — and this specifically revealed that `Sequence Diagram.md` §4 had **omitted** an audit step for Angebot creation entirely. Once this general principle existed, that omission looked like an oversight rather than an intentional choice, so both the diagram and the implementation were corrected together (documentation-first, per `CLAUDE.md` §15).
- `SubmitAngebotForReviewCommandHandler`/`ApproveAngebotCommandHandler`/`RequestAngebotChangesCommandHandler` all log against `Angebot`, **not** `Lead` — because `StateMachine.md` §1.3 explicitly states Angebot's internal review states cause "no Lead-level change." This is the same principle correctly producing the *opposite* target in a different situation — proof the rule is a genuine "which aggregate does the business care about" test, not a blanket "always log against Lead."
- Formalized as a general rule in `Architecture.md` §11, not left implicit in any one handler.

---

## D27 — `NotFoundException` Introduced (First Application Exception Type)

**Context:** First needed when `ScheduleInspectionCommand` became the first command to *load* an existing aggregate (`CreateLeadCommand` only ever created one, with nothing to "not find"). `ILeadRepository.GetByIdAsync` returns `Lead?`; the handler needed a way to signal "no such Lead" distinctly from a validation failure or a business-rule violation.

**Final decision:** `NotFoundException(string entityName, object key)` in `Application.Common.Exceptions`, thrown as `?? throw new NotFoundException(nameof(Lead), command.LeadId)` immediately after a `GetByIdAsync` call returns null.

**Why chosen:** A distinct, purpose-named exception type (rather than reusing `InvalidOperationException` or a generic exception) gives the not-yet-built Phase 4 API middleware an unambiguous signal to map to HTTP 404, separate from Domain guard failures (which propagate as `ArgumentException`/`InvalidOperationException` unwrapped) and from validation failures (FluentValidation's own `ValidationException`).

**Consequences:** This exact pattern (`?? throw new NotFoundException(...)`) repeats identically at the top of every subsequent handler that loads an aggregate by id.

---

## D28 — `IOwnershipValidator` Introduced After the Third Occurrence, as a Named-Business-Intent Service (Not a Generic Comparison Helper)

**Problem (first two occurrences, duplicated verbatim):** `CompleteInspectionCommandHandler` needed to verify "is the caller the Inspector this Inspection is assigned to?" (`inspection.InspectorId != command.CompletedByInspectorId → throw ForbiddenException(...)`). `UploadInspectionPhotoCommandHandler` needed the *exact same check*, duplicated inline.

**Decision point (explicitly deferred at the second occurrence):** The user was asked whether two occurrences justified extraction, and explicitly said no — "one occurrence is not a pattern," wait for a third, and specifically flagged that the third occurrence should also confirm the check would recur in a *genuinely different* aggregate relationship (not just the same `Inspection.InspectorId` check a third time), to justify an interface abstraction rather than just a de-duplicated private method.

**Third occurrence:** `UpdateInspectionNotesCommandHandler` needed the same `Inspection.InspectorId` check a third time — confirming the extraction threshold — and the design review for that slice explicitly anticipated the check would recur again for `Angebot` ownership (`Angebot.CreatedByInspectorId`) in the very next command (`AddAngebotSectionCommand`), which it did.

**Alternatives considered for the shape of the extraction:** (a) A fully generic helper: `OwnershipGuard.EnsureOwnedBy(int resourceOwnerId, int callerId, string resourceName, int resourceId)`, reusable across any entity via primitive parameters. (b) A named-business-intent service, `IOwnershipValidator`, with one method per specific relationship (`EnsureInspectionOwnership(Inspection, int)`, `EnsureLeadOwnership(Lead, int)`, `EnsureAngebotOwnership(Angebot, int)`), even though each method's internal comparison is the same shape.

**Final decision:** (b) — the user explicitly rejected (a) even after initially discussing it as the natural generalization, specifically because a generic helper "loses business intent" at the call site: reading `OwnershipGuard.EnsureOwnedBy(x, y, "Inspection", z)` requires cross-referencing a string parameter to know what's being checked, whereas `ownershipValidator.EnsureInspectionOwnership(inspection, inspectorId)` is self-explanatory. The user was explicit that "a little duplication behind expressive APIs is preferable to one generic helper that gradually accumulates unrelated ownership rules."

**Why `OwnershipValidator` (the implementation) lives in `RenoTrack.Application`, not `RenoTrack.Infrastructure`:** Unlike every other service interface (`IFileStorage`, `IEmailSender`, `IAuditService`, `INumberGeneratorService`), it has zero external dependency (no EF Core, disk, network, or SMTP) to justify an Infrastructure-side implementation — there is no "swap this for a different backend" scenario the way there is for file storage. It remains an interface anyway, purely for DI-registration consistency and so a test could substitute a fake if ever useful, not because a second implementation is expected.

**Consequences:** This decision directly established the mechanical rule now used to decide whether *any* future command needs an ownership check at all — see D31.

---

## D29 — File-Upload Ordering Bug: Discovered, Diagnosed, and Fixed by Restructuring the Workflow (Not by Adding Domain State)

**Problem (a genuine bug caught before commit, not a hypothetical):** `UploadInspectionPhotoCommandHandler`'s first draft called `IFileStorage.SaveAsync(...)` (writing bytes to storage) **before** calling `Inspection.AddPhoto(fileUrl, caption)` (which enforces BR-10 — no photos after `CompletedAt` is set). If the targeted Inspection was already completed, the file got physically written to storage anyway, and only *then* did `AddPhoto` throw, leaving an orphaned file in storage with no corresponding `InspectionPhoto` row — on every single attempt to upload to an already-completed Inspection, not just a rare edge case.

**First proposed fix (rejected by the user):** Add a read-only `Inspection.IsEditable` property (`=> CompletedAt is null`), letting the handler check *before* calling `IFileStorage.SaveAsync`. The user explicitly rejected this: "I don't want us to expose internal domain state primarily to optimize an application workflow... the business invariant already exists: `inspection.AddPhoto(...)` is the authoritative rule. I don't want to introduce a second way of asking the same question." The user asked instead for the *workflow itself* to be re-examined: could the storage operation be delayed, or could the key/identifier be decided before the upload happens?

**Actual fix (accepted):** Invert which value is "produced by" which step. Instead of `IFileStorage.SaveAsync` inventing and returning a `FileUrl` after the upload succeeds, the **handler computes the `FileUrl` itself up front** (`$"inspections/{id}/{Guid.NewGuid()}{ext}"` — a pure string computation, no I/O) and calls `Inspection.AddPhoto(fileUrl, caption)` — BR-10's *existing* guard — **before** calling `IFileStorage.SaveAsync` at all. If Domain rejects it, the upload never happens.

**Why chosen over the rejected `IsEditable` alternative:** The fix uses the exact same single existing invariant (`AddPhoto`'s `CompletedAt` check) — it just runs earlier in the sequence, rather than adding a second, redundant way to ask the same question. No Domain surface area grows at all; `Inspection`'s public API is completely unchanged.

**Consequences:** `IFileStorage.SaveAsync`'s signature changed from "invents and returns a `FileUrl`" to `SaveAsync(Stream content, string fileUrl, CancellationToken ct)` — the caller supplies the key. This was generalized into a permanent principle recorded in `Architecture.md` §9 ("the Application layer is responsible for generating stable external resource identifiers before invoking external infrastructure, when doing so improves workflow consistency"), explicitly anticipated to recur for invoice PDFs or other generated/stored documents later in the project.

---

## D30 — `AddAngebotItemCommand` Deliberately Postponed Until `CatalogItem` Exists

**Problem:** Per `PROJECT_ROADMAP.md`'s original ordering, the Angebot workflow's commands were to be implemented roughly in business order, and `AddAngebotItemCommand` is next in Sequence Diagram §4's flow after `AddAngebotSectionCommand`. However, `AddAngebotItemCommand` genuinely supports two paths per BR-8/SRS FR-4.9: adding an item from an existing `CatalogItem` (copying its fields) or a fully custom item — and `CatalogItem`'s own Application layer (Create/Update/Retire/Search) had not been built yet at that point in Phase 2.

**Alternatives considered:** (a) Implement `AddAngebotItemCommand` now, but only its custom-item path, deferring the Catalog-sourced path until `CatalogItem`'s Application layer exists later. (b) Postpone `AddAngebotItemCommand` entirely — implement the rest of the Angebot review workflow (`SubmitForReview`, `Approve`, `RequestChanges`) first, then build `CatalogItem`'s Application layer, then return to `AddAngebotItemCommand` and implement both paths together from the start.

**Final decision:** (b), explicit user decision.

**Why chosen:** `AddAngebotItemCommand` represents *one* business use case with two supported entry mechanisms, not two separate use cases — implementing only one path now would mean reopening and modifying the same command shortly afterward once Catalog support arrives, producing a temporary, incomplete vertical slice rather than a genuinely finished one. The user explicitly said: "I'd rather implement the complete use case once than introduce a temporary implementation that we'll immediately revisit."

**Consequences:** Phase 2's implementation order became: Lead → Inspection (all four commands) → Angebot workflow *except* `AddAngebotItemCommand` (Create, AddSection, SubmitForReview, Approve, RequestChanges) → **CatalogItem** (not yet started as of this document) → finally `AddAngebotItemCommand` with both paths. `ItemDto`/`AngebotSummaryDto` remain unbuilt until that final step.

---

## D31 — Role-Based Authorization vs. Resource-Ownership: Formal Split (Discovered via `ApproveAngebotCommand`)

**Problem:** `ApproveAngebotCommand` is the first command performed by an **Admin** rather than an Inspector. A design-review question was raised explicitly: does `IOwnershipValidator` apply here, the same way it applied to every Inspector-scoped command so far?

**Investigation:** `PermissionMatrix.md` §4 marks "Approve Angebot" as Admin-**`F`** (full access) — a fundamentally different marking than every prior ownership-checked action, all of which were Inspector-**`S`** (scoped). `F` means *any* authenticated Admin may act on *any* Angebot; there is no "which specific Admin" question to ask at all, unlike `S` actions where "which specific Inspector" is exactly the question being asked.

**Final decision:** No `IOwnershipValidator` call exists in `ApproveAngebotCommandHandler` (nor, later, `RequestAngebotChangesCommandHandler` — also Admin-`F`). The rule, formalized in `Architecture.md` §7.3: role-based authorization (checking a JWT role claim, needing no Domain data at all) is resolved entirely at the API layer (`[Authorize(Roles="Admin")]`, not yet built); resource-ownership rules (`IOwnershipValidator`) apply only when PermissionMatrix marks an action `S`.

**Why chosen:** The user was explicit that using `IOwnershipValidator` for an `F`-marked action "would weaken the semantic meaning of the abstraction by mixing ownership with authority" — `IOwnershipValidator`'s entire value comes from expressing "is this the *specific* owner," and applying it to a case with no ownership concept at all would blur that meaning for every other call site using it correctly.

**Consequences:** This became a mechanical, checkable rule for every future command: consult PermissionMatrix.md's letter (`F` or `S`) for the specific action before deciding whether `IOwnershipValidator` participates — not a judgment call repeated from scratch each time. `ApproveAngebotCommandHandler`'s absence of an ownership step was explicitly confirmed by the user as *not* an inconsistency with other handlers, but the correct reflection of a genuinely different business rule.

---

## D32 — `AngebotReviewComment`: A Genuine Domain Gap Discovered and Filled Mid-Phase-2, Not a New Feature

**Problem:** While designing `RequestAngebotChangesCommand` (which includes an Admin-entered comment per Sequence Diagram §5), a question was raised: does this comment belong inside the `Angebot` aggregate (reopening Phase 1's decision that `AngebotReviewComment` is *not* an Angebot child, per Architecture §6's aggregate diagram), live as transient data used only for the notification email, or represent an entirely separate, persisted Domain concept that was simply never built?

**Investigation (verifying, not assuming, the prior Phase 1 decision still held):**
- `ERD.md` models `AngebotReviewComment` as its own table (`Id, AngebotId, AdminUserId, Comment, CreatedAt`), explicitly noted as an "append-only log of the review loop" (SRS FR-5.4).
- Wireframe D3 (Admin's review screen) displays "Previous review comments (if any), **threaded**" — a real, persistent, queryable history, not one-shot notification content that could be discarded after sending an email.
- `PermissionMatrix.md` §4 grants **both** roles read access to "View review comment history" (Admin F, Inspector R) — further confirming this is data meant to be queried back later, not transient.
- `Architecture.md` §6's aggregate list, re-checked, still does **not** list `AngebotReviewComment` as a child of `Angebot` — the original Phase 1 decision to keep it outside the aggregate remains correct and unchanged.
- **Before finalizing**, the user specifically asked for one additional verification: does the documented workflow actually support *multiple* review cycles (Draft → InReview → ChangesRequested → Draft → InReview → ... repeated)? If not, a single-comment or transient-notification model might have sufficed. Verified explicitly: SRS FR-5.3 states "this loop may repeat as many times as needed," and Sequence Diagram §5 states, verbatim, "Loop repeats until Admin approves." Multiple cycles are not just possible but explicitly expected.

**Final decision:** `AngebotReviewComment` is built as a new, independent Domain aggregate root (same "related by id only, no navigation reference" pattern as every other independent aggregate) — a genuine gap in Phase 1's original scope (which only covered `Lead`/`Inspection`/`Angebot`/`CatalogItem` and simply never mentioned this entity), not a new feature and not a reversal of the Phase 1 aggregate-boundary decision.

**Why chosen:** With multi-cycle review confirmed, an append-only, independently-queryable aggregate is the only model consistent with all four pieces of evidence above — each review cycle produces its own comment, accumulating independently of `Angebot.Status`, which simply oscillates between `Draft`/`InReview`/`ChangesRequested` across cycles.

**Consequences:** `AngebotReviewComment.Create(angebotId, adminUserId, comment)` — no update/delete method (matches ERD's own "append-only" description; not a new numbered BR, since ERD already documents this behavior, it just hadn't been implemented). `RequestAngebotChangesCommandHandler` composes two fully independent Domain operations — `angebot.RequestChanges(reviewedByAdminId)` (workflow transition only, no comment persistence) and `AngebotReviewComment.Create(...)` (created independently in the Application layer) — with neither aggregate's type referencing the other at all, verified by reflection-based structural tests. This is the reason `Angebot.RequestChanges(...)` was deliberately designed back in Phase 1 to take *no* comment parameter at all — the separation was anticipated even before this entity existed.

---

## D33 — `Inspection.AddPhoto` Changed to Return the Created `InspectionPhoto` (Domain Fix, Found During Application-Layer Work)

**Problem:** While building `UploadInspectionPhotoCommandHandler` (Phase 2, Slice 4), the handler needed to return a `PhotoDto` built from the photo it had just caused `Inspection` to create — but `Inspection.AddPhoto(string fileUrl, string? caption)`, built in Phase 1, returned `void`. The only way to get the created `InspectionPhoto` back was `inspection.Photos.Last()` — fragile, and dependent on collection ordering never changing (true today, not guaranteed forever).

**Context that made this look like a bug, not a style preference:** `AngebotSection.AddItem(...)`, built later in the *same* Phase 1 session, already returns the `AngebotItem` it creates — the exact same shape of operation (add a child to a collection, caller needs a reference to exactly the one just added). Two entities with an identical structural pattern behaving differently was flagged as a genuine inconsistency, not a deliberate design choice with its own rationale.

**Alternatives considered:** (a) Use `inspection.Photos.Last()` in the handler and leave `Inspection.AddPhoto`'s signature unchanged (rejected — couples the caller to collection-ordering behavior that has no reason to be guaranteed). (b) Change `Inspection.AddPhoto` to return the created `InspectionPhoto`, matching `AngebotSection.AddItem`'s established shape.

**Final decision:** (b). Confirmed explicitly with the user first that this qualified as a genuine bug/inconsistency-fix (permitted under the standing "don't change existing Domain behavior without a genuine bug or documented new rule" instruction) rather than a reopening of Phase 1's design, before touching already-merged code.

**Why chosen:** Consistency of pattern across structurally-identical operations reduces surprise for any future reader who has already internalized `AngebotSection.AddItem`'s shape; `Photos.Last()` is exactly the kind of fragile, implicit-ordering dependency this project has consistently avoided elsewhere (see D14's identical concern about not relying on incidental object-collection behavior).

**Consequences:** `Inspection.AddPhoto` now returns `InspectionPhoto`. Existing Phase 1 Domain tests for `AddPhoto` continued to pass unchanged (they never asserted on the return value, only on `inspection.Photos`); one new test (`AddPhoto_ReturnsTheCreatedPhoto`) was added asserting the returned object is reference-equal to `inspection.Photos[0]`. No other Domain behavior changed. This is now the established, permanent convention (`CLAUDE.md` §2): any aggregate method that creates a child returns that child.

---

## D34 — `INumberGeneratorService`: Minimal Interface, Transactional Guarantee Deferred to Infrastructure (Unverified Risk, Flagged Explicitly)

**Problem:** Architecture.md §8 describes Angebot numbering (`ANG-{YYYY}-{sequence:D5}`) as needing an atomic increment "inside the same DB transaction as the Angebot creation" to prevent duplicate numbers under concurrent requests — a real correctness requirement for a legally-significant, must-be-unique document number. `CreateAngebotCommand` (Phase 2, Slice 6) was the first command needing to generate one.

**Alternatives considered:** (a) Have the Application-layer interface's method signature somehow encode the transactional requirement (e.g. taking a transaction/unit-of-work parameter explicitly). (b) Keep the Application-layer interface deliberately simple (`Task<string> NextAngebotNumberAsync(int year, CancellationToken ct)`, no transaction parameter, no numeric sequence exposed) and treat the atomicity guarantee as a *requirement on whatever implements the interface*, not something the interface's shape needs to express.

**Final decision:** (b).

**Why chosen:** Consistent with this project's general preference (see D22, D23) for interfaces that express *intent* ("give me the next Angebot number for this year") rather than mechanism (how the underlying counter is stored, locked, or incremented) — Application should not need to know or care that Infrastructure achieves atomicity via a database transaction, a `SELECT ... FOR UPDATE`, or any other specific technique. The interface stays swappable and simple; the hard requirement is documented in prose (Architecture §8, `CLAUDE.md` §18) rather than encoded in C# types that would leak Infrastructure concerns into Application.

**Consequences — explicitly flagged as the single highest-risk unverified assumption in the whole project as of this handoff:** No implementation of `INumberGeneratorService` exists yet (Phase 3 is not started). The interface's simplicity means it is entirely possible to write a naive, non-atomic implementation that compiles, passes any test that doesn't specifically exercise concurrency, and silently produces duplicate Angebot numbers under real concurrent load. `CLAUDE.md` §18 and `NEXT_STEPS.md` §3 both explicitly call for a genuine concurrency test (not just a code review) once Phase 3 builds the real implementation — this is not optional diligence, it is the direct consequence of choosing interface simplicity over encoding the guarantee in types.

---

## D35 — `ConflictException`: The Third and (So Far) Final Application Exception Type

**Problem:** `CreateAngebotCommand` (Phase 2, Slice 6) needed to reject a request when a Lead already has a non-terminal Angebot (StateMachine §2.4). Neither existing exception type fit: the Lead exists (`NotFoundException` doesn't apply), and this isn't a question of *who* is allowed to act (`ForbiddenException` doesn't apply either) — it's a conflict between the request and the aggregate's own current business state, discovered via a repository query (`HasActiveAngebotForLeadAsync`), not a Domain guard.

**Alternatives considered:** (a) Reuse `InvalidOperationException` directly (the same type Domain guards throw), relying on handlers to distinguish "this came from a repository-backed Application check" vs. "this came from a Domain aggregate guard" some other way later. (b) Introduce a third, distinct, purpose-named Application exception type.

**Final decision:** (b) — `ConflictException(string message)`, following the exact same shape and reasoning as `NotFoundException` (D27) and `ForbiddenException` (D28).

**Why chosen:** A distinctly-named, distinctly-typed exception gives the not-yet-built Phase 4 API middleware an unambiguous signal to map to HTTP 409 — separate from both Domain-thrown guard failures (which propagate unwrapped as `ArgumentException`/`InvalidOperationException`, expected to map differently, likely 400/409 depending on further Phase 4 design) and from `NotFoundException`/`ForbiddenException`'s own distinct mappings (404/403). Keeping three narrow, purpose-built types (rather than one generic "AppException" with a status-code property, or reusing Domain's own exception types for an Application-layer concern) keeps each type's meaning unambiguous at both the throw site and the catch site.

**Consequences:** Three Application exception types exist as of this writing, each introduced exactly when a real scenario first needed it (D27 → `NotFoundException`, first needed in `ScheduleInspectionCommand`; the `ForbiddenException` need first arose in `CompleteInspectionCommand`, formalized alongside D28's `IOwnershipValidator` extraction; D35 → `ConflictException`, first needed in `CreateAngebotCommand`). No fourth type has been needed since. See `CLAUDE.md` §17 for the full current table and expected HTTP mappings.

---

## D36 — `IQueryHandler<TQuery, TResult>`: A Deliberate Second Dispatch Abstraction, Not Reuse of `ICommandHandler`

**Problem:** Design review for the CatalogItem Application layer reached `SearchCatalogItemsQuery` — the first query in the entire codebase. It needs a handler shape, and `ICommandHandler<TCommand, TResult>` already has the identical method signature (`Task<TResult> HandleAsync(TCommand command, CancellationToken cancellationToken)`).

**Alternatives considered:** (a) Reuse `ICommandHandler<TQuery, TResult>` for queries too, since introducing a second interface with an identical signature could be read as speculative duplication. (b) Introduce a distinct `IQueryHandler<TQuery, TResult>`, even though its shape is currently identical to `ICommandHandler`.

**Final decision:** (b), by explicit user instruction, overriding the initial recommendation of (a).

**Why chosen:** `CLAUDE.md` §3's CQRS-lite split is a real, not just nominal, distinction — commands mutate aggregates via repositories; queries return DTOs directly, bypassing full aggregate hydration entirely. The user's reasoning: commands and queries are different architectural concepts even when today's method signature happens to coincide, and the dispatch abstraction should name that difference explicitly rather than let one interface quietly represent two mutually exclusive things. An identical signature today is not evidence the two concepts are the same — it just means neither side has yet needed a concern (e.g. a caching hint on queries, an idempotency key on commands) that the other doesn't.

**Consequences:** `RenoTrack.Application.Common` gains a second interface, `IQueryHandler<TQuery, TResult>`, structurally identical to `ICommandHandler<TCommand, TResult>` but named and reasoned about separately. Its first consumer will be `SearchCatalogItemsQuery`, not yet implemented as of this writing.

---

## D37 — `SearchCatalogItemsQuery` Will Start With No `includeRetired` Parameter

**Problem:** BR-12 requires retired `CatalogItem`s to be excluded from the Catalog picker (Wireframes.md D2). During design review, the question was raised whether the query's first version should also accept an `includeRetired` flag, anticipating a possible future Admin "manage all items, including retired" screen.

**Alternatives considered:** (a) Add the flag now, defaulting to excluding retired items, on the reasoning that a management screen showing retired items is a foreseeable future need. (b) Return only non-retired items unconditionally, with no parameter at all, and add one later only once a real, documented caller needs it.

**Final decision:** (b), by explicit user instruction.

**Why chosen:** No documented use case anywhere (`Wireframes.md`, `SRS.md`, `PermissionMatrix.md`) currently shows retired items being surfaced anywhere. Adding the parameter now would be exactly the kind of "we'll need this eventually" speculative growth `CLAUDE.md` §4 and `NEXT_STEPS.md` §4 explicitly reject for repositories, DTOs, and (by the same reasoning) query interfaces.

**Consequences:** `SearchCatalogItemsQuery` (not yet implemented as of this writing) will take no filter parameter when it is built, and its query implementation will always exclude `IsRetired` items. Revisit only when a real, documented use case needs to see retired items.

---

## D38 — BR-14: A Retired `CatalogItem` Remains a Valid Direct Reference

**Problem:** During `AddAngebotItemCommand`'s design review, `NEXT_STEPS.md` §2 had flagged as an open question whether the command should reject an attempt to add an item sourced from a retired `CatalogItem`. Before answering either way, the full documentation set (`BusinessRules.md`, `PermissionMatrix.md`, `ERD.md`, `SRS.md`, `Wireframes.md`) was searched explicitly for "retired"/"retire" — at the user's specific request not to infer an answer without first confirming the documentation was genuinely silent.

**Findings:** Every existing mention ties retirement's effect specifically to **discovery** — `BR-12` says a retired item "is excluded from the Catalog picker... but the row itself is kept"; `PermissionMatrix.md` §6 says it "stops appearing in the Catalog picker (D2) but is kept so any AngebotItem previously created from it... keeps a valid `CatalogItemId` trace link." Nothing anywhere states that a retired item becomes an invalid *target* for a **new** reference — the documentation set was confirmed genuinely silent on this specific question, not merely unread.

**Alternatives considered:** (a) Reject `AddAngebotItemCommand` when the referenced `CatalogItem.IsRetired == true`, inferring this from BR-12's general "retired items are excluded from use" spirit. (b) Allow it — retirement only ever affects discovery (`SearchCatalogItemsQuery`), never direct reference by id.

**Final decision:** (b), formalized as a new rule, **BR-14** (`BusinessRules.md`), rather than left as an implicit implementation choice.

**Why chosen:** BR-8's copy-on-create semantics already make the resulting `AngebotItem` functionally independent of a `CatalogItem`'s current state (including `IsRetired`) the instant it's created — `CatalogItemTests.UpdatingACatalogItem_DoesNotAffectAnAngebotItemAlreadyCreatedFromIt_BR8` already proves this at the Domain level for edits, and retirement is no different in kind. Rejecting on a retired source would be inventing a new restriction with no documented basis, purely by extrapolating BR-12's picker-exclusion rule further than it actually states.

**Consequences:** `AddAngebotItemCommandHandler`'s call to `ICatalogItemRepository.GetByIdAsync` is deliberately **not** filtered by `IsRetired` — unlike `ICatalogItemQueries.SearchAsync`, which does filter (BR-12). `PermissionMatrix.md` §6's "Delete/retire" row was updated to cross-reference BR-14 alongside its existing BR-8/BR-12 references, per `CLAUDE.md` §15's "update all affected documents" rule.

---

## D39 — `SaveAngebotItemAsCatalogItemCommand` Deferred Out of Phase 2 (Scope Correction)

**Problem:** `NEXT_STEPS.md` had characterized `SaveAngebotItemAsCatalogItemCommand` as "the one remaining piece of Phase 2," based on following the SRS/Sequence-Diagram narrative (FR-4.10 sits in the same note block as `AddAngebotItemCommand`). Before implementing it, the user asked whether it actually belonged in Phase 2's scope, rather than assuming so because it appears in the SRS.

**Investigation:** Re-checked `PROJECT_ROADMAP.md` directly rather than trusting the prior framing. Phase 2's own title scopes it explicitly to "Lead/Inspection/Angebot" only; its explicit nine-command list (`CreateLeadCommand` through `ApproveAngebotCommand`) does not include `SaveAngebotItemAsCatalogItemCommand`, nor any CatalogItem command at all. (`CatalogItem`'s CRUD/Search feature, Slices 11–14, was a separate, deliberate insertion into Phase 2's branch because `AddAngebotItemCommand` — which *is* on Phase 2's list — needed it; that justification does not extend to this command, which nothing in Phase 2's actual scope depends on.) Separately, Phase 1b's own title already names "save as catalog item" as part of its concept, and Phase 1b already delivered the Domain-level requirement (`CatalogItem.Create(..., createdFromAngebotItemId)`).

**A second, independent finding reinforced the deferral, not just the scope check:** implementing this command per its documented route (`POST /api/v1/angebot-items/{itemId}/save-as-catalog-item` — item id only, no `AngebotId`) would require a new Application-layer lookup capability — resolving an `AngebotItem`'s owning `Angebot`/`Section` from the item's id alone — that no other command needs and that doesn't exist today. `AngebotItem` has no back-reference by design (Phase 3 EF shadow property only); `IAngebotRepository` has only `GetByIdAsync(angebotId)`; there is no `IAngebotItemRepository`, nor should there be one (`AngebotItem` is a grandchild, not an aggregate root). Building new repository surface to serve exactly one command is the kind of premature, single-purpose architecture this project has consistently avoided (`CLAUDE.md` §4's repository-growth-on-demand discipline; see also D30's earlier rejection of a similarly premature partial implementation).

**Alternatives considered:** (a) Implement it now as Phase 2's closing slice, since it was already documented as expected in `NEXT_STEPS.md`. (b) Defer it — correct `NEXT_STEPS.md`/`PROJECT_STATE.md` to reflect that it was never actually in Phase 2's roadmap-defined scope, and revisit its repository/lookup design only when a phase that actually needs it arrives.

**Final decision:** (b).

**Why chosen:** Two independent reasons converge on the same answer: it isn't roadmap-scoped work, and implementing it today would force a repository capability whose only justification would be this one command — exactly the "add it because we might need it" pressure this project has structurally avoided everywhere else (repository growth, DTO growth, `IOwnershipValidator`, query parameters).

**Consequences:** `SaveAngebotItemAsCatalogItemCommand` remains unimplemented as Phase 2 closes. Deferred, not abandoned — flagged explicitly in `PROJECT_STATE.md`/`NEXT_STEPS.md` as a future item, to be designed (including its lookup mechanism) only once a phase that depends on it actually arrives — most naturally once Phase 3's EF Core ids exist, which would trivially resolve the lookup problem this analysis surfaced.

---

## D40 — `RenoTrack.Infrastructure.Tests`: A New, Deliberate Test Project (Phase 3)

**Problem:** `Architecture.md` §3's solution structure named exactly three test projects (`Domain.Tests`, `Application.Tests`, `Api.Tests`). None can exercise real EF Core/repository behavior: `Domain.Tests`/`Application.Tests` are deliberately isolated from any database (in-memory fakes only), and `Api.Tests` only references `RenoTrack.Api` — Phase 4 hasn't built any endpoints yet, so there's nothing to test through.

**Alternatives considered:** (a) temporarily add a direct `RenoTrack.Infrastructure` reference to `RenoTrack.Api.Tests` ahead of Phase 4. (b) introduce a new `RenoTrack.Infrastructure.Tests` project, referencing `RenoTrack.Infrastructure` and `RenoTrack.Domain` only, mirroring `Domain.Tests`'/`Application.Tests`' own "reference only what's needed" discipline.

**Final decision:** (b), with the user's explicit sign-off (this is a real deviation from `Architecture.md`'s documented structure, not something to add silently).

**Why chosen:** (a) would make `Api.Tests` depend on Infrastructure before `Api` itself does — backwards from the intended dependency direction, and confusing for anyone reading the project reference graph. A dedicated project keeps the graph honest and gives Infrastructure integration tests a home that doesn't presuppose Phase 4 exists yet.

**Consequences:** `Architecture.md` §3 updated to list the new project and explain why it's an addition, not part of the original Phase 0 structure. Tests use real SQL Server LocalDB, never the EF Core InMemory provider (D-established in the Phase 3 design review — InMemory doesn't enforce the constraints/types this layer exists to verify). All tests in the project share one `ICollectionFixture`-backed LocalDB database and run serially against it (xUnit collections never parallelize against each other), avoiding interference between tests that share real, persistent state.

---

## D41 — `ERD.md` Corrected to Match Confirmed Domain State (`Subtotal`/`LineTotal`/`DecisionResult`)

**Problem:** While designing Phase 3's entity configurations, `ERD.md` was found to still list `AngebotSection.Subtotal`, `AngebotItem.LineTotal` as physical columns ("Subtotal is cached, recalculated whenever a child item changes"), and `Angebot.DecisionResult` as a nullable column — none of which exist in the actual Domain code. `AngebotSection.Subtotal`/`AngebotItem.LineTotal` are pure `=>` computed properties with no backing field (`CLAUDE.md` §2 already states this explicitly and deliberately); `Angebot.DecisionResult` was removed from the Domain entirely back in Phase 1 (D16 — "a presentation-mapping concern, not a Domain concept, out of scope for Domain").

**Investigation:** Confirmed directly against the live C# source (not just documentation) that all three properties either don't exist (`DecisionResult`) or have no backing field to persist (`Subtotal`/`LineTotal`). `ERD.md` predates these Phase 1 decisions and was never updated to match — a real, load-bearing documentation gap, since Phase 3's entity configurations literally cannot proceed without deciding whether these get columns.

**Alternatives considered:** (a) Add columns for all three anyway, matching `ERD.md` literally, treating the Domain as the thing that needs to catch up. (b) Trust the Domain code and `CLAUDE.md` (both more recent and more authoritative per `PROJECT_STATE.md`'s own stated precedence rule) and correct `ERD.md` to match.

**Final decision:** (b), confirmed explicitly by the user rather than assumed unilaterally.

**Why chosen:** `CLAUDE.md` §2 doesn't just fail to mention these fields being stored — it explicitly and reasonedly states they're computed-only ("No ERD-stated performance reason applies at that granularity"), and D16 explicitly removed `DecisionResult` as a deliberate decision, not an oversight. Reintroducing columns for either would resurrect settled Phase 1 decisions without new evidence, which `NEXT_STEPS.md`/`CLAUDE.md` both prohibit.

**Consequences:** `ERD.md`'s diagram and Physical Schema Notes updated in the same commit as the entity configurations that implement this (`CLAUDE.md` §15's documentation-first discipline). `AngebotSectionConfiguration`/`AngebotItemConfiguration`/`AngebotConfiguration` explicitly `.Ignore()` these three properties rather than silently omitting a mapping for them — makes the exclusion visible in code, not just absent.

---

## D42 — `LocalDiskFileStorage` Reassigned to Phase 4 (`CLAUDE.md` Corrected)

**Problem:** `CLAUDE.md` §13 stated `LocalDiskFileStorage` is implemented "in `RenoTrack.Infrastructure` (Phase 3)." `PROJECT_ROADMAP.md`'s Phase 4 deliverable list explicitly includes it; Phase 3's own deliverable list does not mention it at all. A direct contradiction between two documents, surfaced during Phase 3's design review.

**Investigation:** `PROJECT_ROADMAP.md` has been the authoritative, execution-driving document for every phase so far — branch names, PR titles, and (immediately prior to this) the entire basis for confirming `SaveAngebotItemAsCatalogItemCommand` was out of Phase 2's scope (D39). `CLAUDE.md` §13's "(Phase 3)" reads like a forward-reference written speculatively during Phase 2, never re-verified against the roadmap once Phase 3 was actually scoped.

**Alternatives considered:** (a) Build `LocalDiskFileStorage` for real in Phase 3, per `CLAUDE.md`'s stated (but unverified) claim. (b) Defer it to Phase 4 per `PROJECT_ROADMAP.md`, registering only a minimal placeholder in Phase 3 so DI composition succeeds for `UploadInspectionPhotoCommand`.

**Final decision:** (b), confirmed explicitly by the user.

**Why chosen:** Same reasoning as D39 — `PROJECT_ROADMAP.md` is the authoritative scope document; a stale forward-reference in `CLAUDE.md` doesn't override it. Building the real disk implementation now would also be premature relative to Phase 4's own stated ownership of it.

**Consequences:** `CLAUDE.md` §13 corrected to say "(Phase 4)" with a note explaining the correction. Phase 3 (Slice 12, per the dependency map) registers a placeholder `IFileStorage` implementation only.

---

## D43 — Encapsulated Child Collections Mapped via Backing-Field EF Core Navigation

**Problem:** `Inspection.Photos`, `Angebot.Sections`, and `AngebotSection.Items` are all exposed as `IReadOnlyList<T>` over a `private readonly List<T>` field, with no public setter — by design, so nothing outside the aggregate root can mutate a child collection directly (`CLAUDE.md` §2). EF Core's default navigation convention typically expects a settable `ICollection<T>`-shaped property.

**Investigation:** EF Core does support binding a navigation directly to a private backing field (`PropertyAccessMode.Field`), and has since EF Core 3+, but this needed to be proven with an actual round-trip test against real LocalDB, not assumed to work by convention — exactly the risk flagged in the Phase 3 design review.

**Final decision:** Explicitly configure `builder.Navigation(x => x.Photos).UsePropertyAccessMode(PropertyAccessMode.Field)` (and the equivalent for `Sections`/`Items`) in each entity configuration, rather than relying on EF's implicit field-discovery convention.

**Why chosen:** Being explicit here costs nothing and removes any ambiguity about why the mapping works, versus leaving a future reader to wonder whether it's convention-based magic. `RenoTrack.Infrastructure.Tests`' `InspectionPersistenceTests`/`AngebotPersistenceTests` prove this actually round-trips through a real database (add via the aggregate root → save → reload via a fresh `DbContext` → assert the collection is populated), not just that the code compiles.

**Consequences:** All three encapsulated collections materialize correctly on reload, confirmed by integration tests. This is the concrete resolution of the risk flagged in the Phase 3 design review — verified, not assumed.

---

## D44 — User-Referencing Foreign Keys Deferred Until the Identity Slice

**Problem:** `Lead.AssignedInspectorId`, `Inspection.InspectorId`, `Angebot.CreatedByInspectorId`/`ReviewedByAdminId`, and `AngebotReviewComment.AdminUserId` all conceptually reference a `User`, and `ERD.md` lists each as a "Notable Foreign Key." But Identity (which owns the `Users`/`AspNetUsers` table) is Slice 15 in the revised Phase 3 order — deliberately sequenced after every repository slice, per the user's explicit request to keep repository work independent of Identity.

**Final decision:** These columns are mapped as plain `int`/`int?` properties with no FK constraint in Slice 1 (and will remain so through Slice 14). The Identity slice can add the constraints retroactively via a follow-up migration once the `Users` table exists — this doesn't require revisiting any configuration written in Slice 1.

**Why chosen:** Directly follows from the user's ordering decision — a repository slice can't reference a table that doesn't exist yet, and there's no reason to block Slices 1–14 on Identity landing first just to satisfy a documentation line's phrasing.

**Consequences:** `ERD.md`'s physical notes for `Leads`, `Inspections`, `Angebote`, and `AngebotReviewComments` each note explicitly which FK is deferred and why, so this isn't a silent gap. Meanwhile, `AngebotItem.CatalogItemId` and `CatalogItem.CreatedFromAngebotItemId` **do** get real FK constraints in Slice 1, since both `CatalogItems` and `AngebotItems` tables already exist today — the deferral is specific to the Identity dependency, not a general policy against FKs.

---

## D45 — Three Missing FKs Found During Slice 2's Pre-Migration Schema Review

**Problem:** Before generating `InitialCreate`, a deliberate three-way comparison (Domain code ↔ EF configurations ↔ `ERD.md`) was performed, per the user's explicit request, rather than generating the migration straight from Slice 1's configurations. It found `Inspection.LeadId`, `Angebot.LeadId`, and `Angebot.InspectionId` had no FK constraint configured at all — a real gap, not a deliberate deferral. All three reference tables (`Leads`, `Inspections`) that already exist today, so none of them fall under the "Users table doesn't exist yet" reasoning correctly applied to the Identity-referencing columns (D44). This was a straightforward oversight in Slice 1: only the cross-aggregate `CatalogItem`↔`AngebotItem` FKs were added; these three same-table-exists-today relationships were missed.

**Final decision:** Add all three as real FKs, `DeleteBehavior.Restrict` (consistent with every other cross-aggregate FK in the model — `Lead`/`Inspection` are never deleted per the project's "never truly delete a historical record" philosophy, so cascade behavior would never trigger anyway, but `Restrict` is the correct, safe default regardless).

**Why this matters as a process point, not just a bug fix:** this is the concrete payoff of doing a schema review *before* generating a migration rather than after — the gap was caught by comparing three sources deliberately, not by re-reading the same code that already had the bug in it.

**Consequences:** `InspectionConfiguration` and `AngebotConfiguration` updated. `RenoTrack.Infrastructure.Tests` gained explicit FK-rejection tests for all three (`LeadIdForeignKey_RejectsANonExistentLead` in both `InspectionPersistenceTests` and `AngebotPersistenceTests`, `InspectionIdForeignKey_RejectsANonExistentInspection` in `AngebotPersistenceTests`) — and three existing tests that had been using a hardcoded, never-actually-inserted `leadId: 1` were fixed to seed a real `Lead` row first, since they had only been passing by accident (test-class execution order happened to let a different test class create a real `Lead` with `Id == 1` first).

---

## D46 — Owned-Child Shadow FK Columns Were Nullable by Default (Found in the Generated Migration)

**Problem:** Manual review of the first generated `InitialCreate` migration (before applying it anywhere, per the user's explicit "review the migration manually" instruction) found `InspectionPhotos.InspectionId`, `AngebotSections.AngebotId`, and `AngebotItems.SectionId` — the three shadow FK columns for encapsulated child collections — were all generated as `nullable: true`. This is wrong: by Domain design, a photo/section/item always belongs to exactly one parent; the relationship is a required composition, not optional.

**Investigation:** `HasMany(x => x.Children).WithOne()` (no back-navigation, since the child has no reference back to its parent — matching the Domain's own "no FK back-reference" design) defaults EF Core's convention to an *optional* relationship, because there's no non-nullable navigation property anywhere telling EF the relationship is required. `.IsRequired()` must be called explicitly on the relationship builder to get a `NOT NULL` shadow FK column.

**Final decision:** Add `.IsRequired()` to all three `HasMany(...).WithOne()` calls (`InspectionConfiguration.Photos`, `AngebotConfiguration.Sections`, `AngebotSectionConfiguration.Items`), then regenerate `InitialCreate` from scratch (the first, incorrect migration was removed via `dotnet ef migrations remove` before ever being applied to a database — nothing to undo).

**Why chosen:** This is a genuine correctness bug, not a style preference — a nullable FK here would have let a database-level `InspectionPhoto`/`AngebotSection`/`AngebotItem` row exist with no parent at all, silently contradicting the Domain's own invariant that these are always created through their aggregate root.

**Consequences:** All 15 (now 17, with the two new migration tests) `RenoTrack.Infrastructure.Tests` still pass with `.IsRequired()` added — confirming the fix didn't change any tested behavior, only tightened the schema to match what was always true in practice. This is exactly the kind of issue the user's insistence on manually reviewing the generated migration (not just trusting the configuration code) was designed to catch.

---

## D47 — `IDesignTimeDbContextFactory` Added for Migration Tooling, DI Composition Still Deferred

**Problem:** `dotnet ef migrations add` needs to construct `RenoTrackDbContext` at design time, but the real DI composition (`AddInfrastructure()` + `Program.cs` wiring) is deliberately Slice 14 — much later in the approved dependency map. Generating a migration in Slice 2 needed some way to build the context without jumping ahead to Slice 14's work.

**Final decision:** Add `RenoTrackDbContextFactory : IDesignTimeDbContextFactory<RenoTrackDbContext>` in `RenoTrack.Infrastructure` — the standard EF Core pattern for exactly this situation. It hardcodes a LocalDB connection string used only by `dotnet ef` tooling (never by the running application), consistent with `RenoTrack.Infrastructure.Tests`' own fixture. `Microsoft.EntityFrameworkCore.Design` added to both `RenoTrack.Infrastructure` (`PrivateAssets="all"` — dev-time only, never a runtime dependency for consumers) and `RenoTrack.Api` (as the migrations' eventual startup project once Slice 14 lands).

**Why chosen:** Keeps Slice 2 self-contained — generating a migration doesn't require jumping ahead to DI wiring that hasn't been designed yet, and doesn't leave a half-built Slice 14 in place just to unblock tooling.

**Consequences:** `dotnet ef migrations add`/`remove` work today via this factory. Slice 14 will still do the real DI registration for the running application; this factory is never consulted at runtime, only by `dotnet ef` itself.

---

## D48 — `UnitOfWork` Confirmed as an Intentionally Thin Abstraction

**Problem:** Before implementing `IUnitOfWork`'s Infrastructure side (Phase 3, Slice 3), the user asked for a short design review covering whether it should contain any logic beyond `SaveChangesAsync()`, transaction ownership, `DbContext`/repository lifetime, disposal responsibility, cancellation propagation, and whether the interface should stay minimal — explicitly asking for the "why," not just the conclusion, if the answer was "keep it thin."

**Findings, each confirmed rather than assumed:**
- **No logic beyond `SaveChangesAsync()`.** Every Phase 2 handler calls it exactly once, after all repository/Domain work; EF Core's own `SaveChangesAsync()` already wraps everything tracked by that call in an implicit transaction, so no explicit `BeginTransaction`/`Commit`/`Rollback` is needed for anything built so far.
- **Transaction ownership** stays with EF Core's implicit per-`SaveChanges` transaction. The one case that looks like it needs more — `INumberGeneratorService`'s atomic requirement (Slice 11) — is deliberately *not* solved through `IUnitOfWork`'s public contract; it's the number-generator service's own internal concern (its own explicit `BeginTransactionAsync()` wrapping a raw SQL increment and the entity's save).
- **`DbContext` and every repository share one Scoped lifetime** — this is what makes "repository adds an entity, `UnitOfWork.SaveChangesAsync()` commits it" work at all; a different lifetime pairing would silently break this.
- **`UnitOfWork` does not implement `IDisposable`** — it doesn't own the `DbContext` (constructor-injected), so disposal belongs to the DI container's scope, not to this class.
- **Cancellation token passes straight through**, no additional handling.

**Final decision:** `UnitOfWork : IUnitOfWork` is a one-line wrapper: `SaveChangesAsync(ct) => dbContext.SaveChangesAsync(ct)`. Nothing else.

**Why chosen:** The same repository/interface growth-on-demand discipline already applied everywhere else in this project (`CLAUDE.md` §4) — grow the interface only when a real, currently-being-built command needs more, never speculatively. Exposing `DbContext` or a generic `ExecuteInTransactionAsync` wrapper through the interface would leak an Infrastructure mechanism into the Application layer's contract for no current benefit.

**Consequences:** `UnitOfWorkTests` proves three things directly: `SaveChangesAsync` persists pending changes tracked by the same `DbContext`, calling it with nothing pending doesn't throw, and an already-cancelled token *does* throw — but only when there's a real pending change to save, since EF Core short-circuits `SaveChangesAsync()` entirely (skipping the cancellation check) when nothing is tracked. This was found empirically (a first draft of the cancellation test had no pending change and failed, since EF returned immediately without ever consulting the token) — a small, concrete confirmation that EF's own behavior, not just this wrapper's code, needed to be verified rather than assumed.

### Amendment (Phase 7, Slice 3) — `IUnitOfWork` gains an explicit transaction boundary

D48's **rule** is unchanged and is in fact what triggered this: *"grow the interface only when a real, currently-being-built command needs more, never speculatively."* `ConvertAngebotToProjectCommand` is the first command that needs more, so the trigger fired. Only D48's **finding** — that EF Core's implicit per-`SaveChanges` transaction covers every handler's needs — has expired.

**Why the finding expired.** Conversion is the first case where a brand-new aggregate (`Project`) requires the database-generated identity of another brand-new aggregate (`Customer`) before it can itself be validly constructed. Because the aggregates deliberately have no navigation-property relationship, EF cannot use relationship fix-up to defer that foreign-key assignment until persistence. Verified rather than inferred: a probe against real LocalDB confirmed `Customer.Id` is `0` after `Add()` and before `SaveChanges`.

**Rejected, each for a stated reason:**
- **A `Project.Customer` navigation property** — breaks CLAUDE.md §2's by-id-only aggregate separation and drags Customer's object graph into every Project load.
- **Weakening `Project.Create`'s `customerId > 0` guard** — would silently write `CustomerId = 0` and fail later at the foreign key as an unmapped 500. That guard is precisely what made this defect immediate and obvious instead of latent.
- **Two un-transacted `SaveChanges`** — orphans a Customer, which the unique index on `Customers.LeadId` then makes un-retryable without manual cleanup.
- **Compensating deletion of the Customer** — compensation is not atomicity (§22's own wording), and it leaves the crash-between-steps hole open.
- **Client-generated keys for `Customer.Id`** — changes the PK strategy for one table out of nine against `ERD.md`'s `int Id PK` convention, and reopens an already-committed migration.
- **`ExecuteInTransactionAsync<T>(Func<Task<T>>, …)`** — hides the boundary inside a lambda. The transaction boundary is part of the Application use case and should stay legible in the handler.

**Shape.** `IUnitOfWork.BeginTransactionAsync` returns an `IUnitOfWorkTransaction : IAsyncDisposable` carrying a single `CommitAsync`. **No `RollbackAsync`:** disposing an uncommitted transaction rolls it back, so `await using` covers every escape path — exception, early return, cancellation — and an explicit method would be a redundant second way to do one thing. `IAsyncDisposable` is BCL, so EF Core's `IDbContextTransaction` never reaches the Application layer's contract. `UnitOfWork` still does not implement `IDisposable`: it still does not own the injected `DbContext`, and the caller owns only the transaction it opened.

**Scope.** The transaction is opened **only** on the create-new-Customer path. Reusing an existing Customer needs one `SaveChangesAsync` and opens none — symmetry is not a reason to take a lock.

**Two standing constraints this creates.**
- A `DbContext` must never be reused after a rolled-back transaction: the change tracker still holds entities as persisted with ids the database no longer has (the D55 family of hazard). In practice the failure propagates and the request scope is disposed.
- **`EnableRetryOnFailure` must not be added to `UseSqlServer` without revisiting every caller of `BeginTransactionAsync`** — a retrying execution strategy forbids user-initiated transactions and would break this handler at runtime. Not configured today; checked, not assumed.

**A weak test, found by adversarial verification rather than inspection.** The first version of `ConversionTransactionTests.AFailedSecondWriteRollsBackTheCustomerInsert` wrapped its `DbContext` in `await using` and verified through a fresh context. It passed even when `IUnitOfWorkTransaction.DisposeAsync` was gutted to a no-op — because disposing the context tears down the connection, which rolls back any open transaction as a side effect. It proved the business outcome while proving nothing about the mechanism. The test now disposes the transaction explicitly while its context is still alive and re-reads through that same context, which fails as it should when disposal is gutted. **A rollback test that lets its own context disposal do the work is not a rollback test.**

**Correction to the original entry above:** D48's findings state that `INumberGeneratorService` uses "its own explicit `BeginTransactionAsync()` wrapping a raw SQL increment and the entity's save". That has not been true since **D52** replaced the mechanism with a single atomic `UPDATE … OUTPUT` statement — `grep -rn "BeginTransaction" src/` returned nothing at all prior to this amendment.

---

## D49 — `AuditLog` Is an Infrastructure Persistence Model, Not a Domain Entity

**Problem:** Every persisted type built so far (`Lead`, `Inspection`, `InspectionPhoto`, `Angebot`, `AngebotSection`, `AngebotItem`, `CatalogItem`, `AngebotReviewComment`) is a Domain entity, following the project's rich-domain-model convention: private constructor, static factory, self-guarded invariants (`CLAUDE.md` §2). `IAuditService` (Phase 2, `Application.Common.Interfaces`) needs a real persisted record in Phase 3, Slice 10 — raising the question of whether that record should be built the same way.

**Investigation:** `AuditLog` has no business invariant discussed anywhere in `BusinessRules.md`/`StateMachine.md` — no `BR-n` references it. `Architecture.md` §11 and `CLAUDE.md` §10 both describe it purely as cross-cutting instrumentation ("written by a small `IAuditService` called from handlers at key transition points"), not as a business concept with Domain behavior. Its only Application-layer contact point, `IAuditService`, is a plain logging-shaped interface (`LogAsync(entityType, entityId, action, performedByUserId, details, ct)`), not a repository over an aggregate — structurally closer to the notification models in `Application.Common.Notifications` (D23: pure data conveying a fact, no Domain behavior) than to any existing aggregate root, except that it is persisted rather than transient.

**Alternatives considered:** (a) Build `AuditLog` as a Domain entity, matching every other persisted type's convention, for structural consistency. (b) Build `AuditLog` as an Infrastructure-only persistence model with no Domain counterpart at all — the first EF-mapped type in this project without one.

**Final decision:** (b), by explicit user instruction.

**Why chosen:** `AuditLog` represents technical instrumentation, not business behavior — it protects no invariant beyond having its fields set at construction (there is no meaningful "invalid state" the way `Lead.Create` prevents an empty name), never transitions, and is never read back through any Domain rule. Applying the rich-domain-model machinery (private constructor, static factory, self-guards, `CLAUDE.md` §2) to a type with no actual invariants to protect would be ceremony without purpose, and would incorrectly imply `AuditLog` is a business concept participating in the ubiquitous language the way `Lead`/`Angebot`/`CatalogItem` do.

**Consequences:** `AuditLog` lives in `RenoTrack.Infrastructure/Persistence/Entities/AuditLog.cs` as a plain sealed class with a normal (not private) constructor — `RenoTrack.Application`/`RenoTrack.Domain` never reference this type at all, only `IAuditService`'s interface (primitives + `AuditAction` in, `Task` out). This is a precedent: if a future Infrastructure-only technical record is ever needed (a cache entry, a rate-limit counter, etc.), the same reasoning — no Domain business rule references it, purely cross-cutting — determines whether it belongs in `Domain` or stays Infrastructure-only, rather than defaulting to the rich-domain-model pattern for every persisted row.

---

## D50 — `IAuditService`: Best-Effort Audit Strategy — Business Consistency Never Depends on Audit Persistence

**Problem:** Every handler already follows `CLAUDE.md` §6's canonical shape: `IUnitOfWork.SaveChangesAsync()` (step 5, the business commit) happens *before* `auditService.LogAsync(...)` (step 6), and no handler calls `SaveChangesAsync` again afterward. This is pre-existing Phase 2 behavior, not reopened here — but it has a real, previously-unaddressed consequence: since audit logging happens strictly after the business transaction has already committed, it cannot participate in that transaction, and the Infrastructure implementation of `LogAsync` must independently persist its own write (calling `SaveChangesAsync` on the shared `DbContext` itself, since nothing else will). Every handler `await`s `LogAsync(...)` directly with no `try/catch` — so if that independent write throws (e.g. a transient DB fault), the exception propagates out of an already-successful handler, and the caller would receive an error response for a business operation that in fact already succeeded and is durably saved.

**Alternatives considered:** (a) Let audit-write exceptions propagate normally — simplest, but produces a false "failed" response for data that was actually committed, and makes the reliability of every business command hostage to the audit table's own health. (b) Adopt an explicit **Best-Effort Audit** strategy: catch any exception inside the Infrastructure `AuditService.LogAsync`, log it as a warning (`ILogger<AuditService>`), and never rethrow — audit failures are recorded for operational visibility but never surface to the caller or affect the business result.

**Final decision:** (b), by explicit user instruction, named and documented as the **Best-Effort Audit strategy**:
- Business consistency never depends on audit persistence.
- The business transaction (`IUnitOfWork.SaveChangesAsync()`) is always committed first, independently of audit logging.
- Audit logging executes afterward, as a separate, best-effort write.
- Audit failures are logged as warnings (`ILogger<AuditService>`), not thrown.
- Audit failures never invalidate an already-committed business operation — `LogAsync` never lets an exception propagate to its caller.

**Why chosen:** `CLAUDE.md` §10 already frames audit as being for "business milestones a reviewer would want to see" — valuable operational/observability data, not a correctness-critical invariant on the level of `Money`/BR-11. A transient failure writing one audit row is an acceptable, recoverable loss; reporting an already-persisted business operation as failed because of it is a strictly worse outcome, and would make every command's reliability depend on a secondary, non-essential write path. This requires no change to `IAuditService`'s existing signature (`Task`, no result) — the swallow-and-log behavior is entirely internal to the Infrastructure implementation, invisible to callers by design.

**Consequences:** `AuditService.LogAsync` wraps its own `DbContext.AuditLogs.Add(...)` + `SaveChangesAsync(...)` in a `try/catch`, logging any exception via `ILogger<AuditService>.LogWarning(...)` and returning normally either way. No handler code changes — this is purely an Infrastructure-side guarantee. A future reader should not expect `LogAsync` to ever throw, and should not add `try/catch` around it in handler code — that defensive layer already exists inside the implementation itself.

---

## D51 — `NumberSequence` Is an Infrastructure Persistence Model, Not a Domain Entity

**Problem:** `INumberGeneratorService` (Phase 2) needs a real persisted counter in Phase 3, Slice 11 — raising the same Domain-vs-Infrastructure question already resolved once for `AuditLog` (D49).

**Investigation:** `NumberSequence` has no business invariant referenced anywhere in `BusinessRules.md`/`StateMachine.md` — no `BR-n` discusses it. It is a technical counter (`SequenceType`, `Year`, `LastValue`) whose sole purpose is guaranteeing unique, formatted numbers for other aggregates; nothing about it participates in any Domain rule or ubiquitous-language concept the way `Lead`/`Angebot`/`CatalogItem` do.

**Final decision:** Same reasoning and outcome as D49, applied to a second technical/cross-cutting record: `NumberSequence` is an Infrastructure-only persistence model — no Domain entity, no rich-domain-model machinery (no private constructor/static factory/self-guards), living in `RenoTrack.Infrastructure/Persistence/Entities/`.

**Why chosen:** Confirmed as a genuine, direct precedent match to D49's own reasoning — technical instrumentation, not business behavior — rather than reflexively applying the rich-domain-model convention to every persisted row regardless of whether it protects a real invariant.

**Consequences:** `NumberSequence` joins `AuditLog` as the second EF-mapped type with no Domain-entity counterpart. `RenoTrack.Application`/`RenoTrack.Domain` never reference this type directly — only through `INumberGeneratorService`'s interface (`int year` in, `Task<string>` out).

---

## D52 — `INumberGeneratorService`: Atomic Single-Statement Increment, Decoupled From the Angebot's Own Transaction; Raw SQL Deliberately Introduced for This One Case

**Problem 1 (a real documentation/reality mismatch, found during Slice 11's review, not assumed away):** `Architecture.md` §8 and `ERD.md`:239 both state the sequence increment happens "inside the same DB transaction as the Angebot creation." Re-checking the *actual*, already-built `CreateAngebotCommandHandler` (`CreateAngebotCommandHandler.cs:43-50`) shows this is not achievable as written: `numberGenerator.NextAngebotNumberAsync(...)` is awaited and returns a plain `string` **before** the `Angebot` object is even constructed in memory (line 45), let alone added to the `DbContext` (line 49) or committed via `IUnitOfWork.SaveChangesAsync()` (line 50). There is no way for the sequence increment to share one physical database transaction with the Angebot's own `INSERT` without either (a) reopening and restructuring this already-approved Phase 2 handler (not permitted without a genuine bug — `NEXT_STEPS.md` §3), or (b) leaving the increment merely *tracked*, not committed, until the later `SaveChangesAsync` — which reintroduces the exact concurrent read-then-write race the "same transaction" language was meant to prevent in the first place (two concurrent requests could both read the same `LastValue`, both stage `+1` to the same target value, and neither would detect the other without a concurrency-token retry loop that has nowhere sane to live given `INumberGeneratorService`'s existing `Task<string>` signature, already fixed in Phase 2).

**Problem 2 (why EF Core alone cannot express the actual requirement):** The real, load-bearing requirement is **atomic increment-and-return of a single counter row**, safe under concurrent callers, in as small a locking window as possible. EF Core's change-tracking model is fundamentally a *read-then-track-then-write-on-SaveChanges* pattern — even loading a `NumberSequence` entity, incrementing a property in C#, and calling `SaveChangesAsync()` is still two separate round trips (a `SELECT` followed by an `UPDATE`), with the increment computed in application memory in between. That gap is exactly the race window: two concurrent callers can both `SELECT` the same `LastValue`, both compute the same `LastValue + 1` in memory, and whichever `SaveChangesAsync()` commits second will simply overwrite the first's row with the *same* incremented value (no built-in conflict detection, since no concurrency token is configured — and adding one would only convert the race into a `DbUpdateConcurrencyException` that still has no retry loop to run in). EF Core has no API to express "atomically increment this row and return the new value in one database round trip" as a single statement — that requires a database-level `UPDATE ... OUTPUT` (or equivalent), which is inherently provider-specific SQL, not an ORM abstraction EF Core exposes.

**Alternatives considered:** (a) Accept the read-then-write race and rely on a unique constraint on `Angebot.AngebotNumber` to reject duplicates after the fact — rejected: this would cause `CreateAngebotCommand` to fail with a confusing `DbUpdateException` under concurrent load, for a case the system should instead handle transparently by simply generating a different, still-unique number. (b) Add an EF Core concurrency token (`[Timestamp]`/`RowVersion`) to `NumberSequence` and retry the whole increment-and-return operation on `DbUpdateConcurrencyException` — rejected: still requires two round trips minimum per attempt, and under real contention could require multiple retries, all for a problem a single atomic statement solves in one round trip with no retry logic needed at all. (c) A single atomic `UPDATE ... OUTPUT INSERTED.LastValue` raw SQL statement, executed via `DbContext.Database.SqlQueryRaw<int>(...)` with no ambient/explicit EF transaction open — the entire increment-and-return happens as one SQL Server auto-commit unit, taking a row-level exclusive lock for the duration of that single statement only (sub-millisecond), then releasing it.

**Final decision:** (c). This is a **deliberate, narrowly-scoped exception** to the project's otherwise-consistent "EF Core only, no raw SQL" Infrastructure convention — introduced *only* inside `NumberGeneratorService`, for exactly this one atomic-increment-and-return requirement, and nowhere else in the Infrastructure layer. A first-of-year fallback (`INSERT ... OUTPUT INSERTED.LastValue` with `LastValue = 1`) handles the case where no row exists yet for a given `(SequenceType, Year)`; if that `INSERT` loses a race against a concurrent first-of-year request (caught via the table's own unique constraint violation), the `UPDATE` is retried exactly once — bounded, not an unbounded retry loop, and guaranteed to succeed since the racing request's row now exists.

**Why chosen:** EF Core cannot express "atomically increment and return in one statement" — that gap is a real limitation of the ORM's read/track/write model, not a design preference to route around. Reaching for a small amount of provider-specific SQL for exactly this one, precisely-bounded requirement is the correct, minimal response: it solves the actual concurrency problem in a single round trip with no retry-loop machinery needed for the common case, and is far simpler to reason about than either accepting a real duplicate-number race or bolting a concurrency-token retry loop onto an ORM operation that doesn't need one. This exception must not be read as license to reach for raw SQL elsewhere in Infrastructure — every other repository/query in this project (Slices 4–9) uses EF Core's LINQ surface exclusively, and should continue to.

**Documentation correction (`CLAUDE.md` §15's documentation-first discipline applied):** `Architecture.md` §8 and `ERD.md`'s `NumberSequences` row are both corrected in this same commit to describe the actual, provably-safe design — an independently-committed atomic statement, not literal same-transaction participation with the Angebot's own `SaveChangesAsync`.

**Gaps in Angebot numbering:** confirmed acceptable — searched `BusinessRules.md`/`SRS.md` directly rather than assuming: **BR-9** explicitly requires Invoice numbers to "never skip or reuse numbers, even if an Invoice is later voided" (a stated §14 UStG legal requirement), but no equivalent rule exists anywhere for Angebot numbers. If the sequence is incremented but the rest of `CreateAngebotCommand` later fails for an unrelated reason, that reserved number is simply never reused — a harmless, explicitly-permitted gap. This tolerance does **not** extend to a future Invoice-numbering implementation, where BR-9 remains fully binding and would need its own review.

**Consequences:** `NumberGeneratorService.NextAngebotNumberAsync` never throws for a genuine concurrency conflict (the atomic statement + bounded first-of-year retry structurally prevents one) — any exception that does propagate represents a real infrastructure failure (e.g. connection loss), and is allowed to surface unmodified, unlike `AuditService`'s best-effort swallow (D50): number generation is correctness-critical (an `Angebot` cannot exist without a valid, unique number), so failures here must be visible, not absorbed. Proven, not just asserted, by a real concurrency integration test issuing many parallel calls (each with its own `DbContext`) against the same year and asserting every returned number is distinct.

---

## D53 — `ApplicationUser`/Identity Roles Are Infrastructure-Only — Forced by D1, Not a Judgment Call

**Problem:** Phase 3 Slice 15 needs a real ASP.NET Core Identity user/role schema (Architecture.md §7.1). Every prior Infrastructure-only persistence model (`AuditLog` D49, `NumberSequence` D51) required weighing whether a Domain placement was *possible but not worthwhile* versus *genuinely excluded*.

**Investigation:** `RenoTrack.Domain.csproj` has zero `<ProjectReference>` entries (D1) — a structural, compiler-enforced rule, not a convention. `ApplicationUser` must inherit `IdentityUser<TKey>` (from `Microsoft.AspNetCore.Identity`, an ASP.NET Core-specific framework package) to work with `UserManager`/`SignInManager`/`RoleManager` and the built-in `[Authorize(Roles = "...")]` machinery Architecture.md §7.1 commits to. `Domain` cannot reference that package at all without violating D1.

**Final decision:** `ApplicationUser : IdentityUser<int>` and Identity's own tables live entirely in `RenoTrack.Infrastructure` (`Identity/ApplicationUser.cs`), using the framework's built-in `IdentityRole<int>` directly (no custom subclass — nothing today requires an extra property on Role).

**Why chosen — the key distinction from D49/D51:** those two were genuine judgment calls (the types *could* have been modeled as pure C# with no framework dependency, but weren't, because they represent technical instrumentation, not business behavior). `ApplicationUser` has no such choice — it structurally cannot compile in `Domain` given D1, independent of any judgment about whether it "deserves" rich-domain-model treatment. This is a precedent for future framework-mandated types: check whether Domain's own zero-dependency rule makes Domain placement literally impossible before applying D49/D51-style reasoning about whether it's merely undesirable.

**Consequences:** `ERD.md`'s simplified single-table `USER` sketch (a plain `Role` string column) is corrected in this same commit to describe the real schema — `AspNetUsers`, `AspNetRoles`, `AspNetUserRoles`, plus the framework's own `AspNetUserClaims`/`AspNetUserLogins`/`AspNetUserTokens`/`AspNetRoleClaims` — matching the same "trust the more specific, more authoritative document, correct the simplified one" precedent D41 already established. Table names stay the framework defaults (not renamed to `Users`/`Roles`) — every ASP.NET Core Identity guide/tool assumes these exact names, and renaming would be friction for zero benefit.

---

## D54 — `AddIdentityCore`, Not `AddIdentity`; Role Seeding Is Best-Effort-Safe Under Concurrent Startup

**Problem 1:** `RenoTrack.Api` will authenticate via JWT bearer tokens (Architecture.md §7.1), not cookies. ASP.NET Core offers two entry points: `AddIdentity<TUser, TRole>()` (the full package, which also wires cookie-authentication-scheme defaults meant for server-rendered web apps) and `AddIdentityCore<TUser>()` (the minimal building block, with no assumption about the authentication scheme).

**Final decision (Problem 1):** `AddIdentityCore<ApplicationUser>().AddRoles<IdentityRole<int>>().AddEntityFrameworkStores<RenoTrackDbContext>()` — no `AddDefaultTokenProviders()` either, since nothing yet needs password-reset/email-confirmation tokens (`CLAUDE.md` §4's growth-on-demand discipline applied to Identity's own optional pieces, not just this project's own abstractions). Every one of these is a pure `IServiceCollection` extension, so it integrates directly inside the existing `AddInfrastructure()` (Slice 14) with no new composition root.

**Why chosen:** `AddIdentity` registering cookie-scheme defaults for an API that will never use cookies would be dead configuration at best, and a confusing footgun at worst (a future reader wondering why cookie auth exists when Architecture.md says JWT).

**Problem 2 (raised in review — a real correctness question, not assumed away):** The naive role-seeding shape (`if (!await roleManager.RoleExistsAsync(name)) await roleManager.CreateAsync(...)`) is a classic check-then-act race. Two application instances starting simultaneously could both observe a role missing and both call `CreateAsync`. `AspNetRoles`' unique index on `NormalizedName` (`RoleNameIndex`, a framework default from `IdentityDbContext`'s own base model — not something this project configures) means the loser's `INSERT` fails. Critically, `RoleStore`/`RoleManager` do **not** catch a `SaveChanges` failure into a graceful `IdentityResult.Failed(...)` the way in-memory validation errors are — the `DbUpdateException` propagates unhandled, which would crash startup for the losing instance if left unmitigated.

**Alternatives considered:** (a) Leave the race unmitigated and document it as acceptable, on the reasoning that v1's deployment model (Architecture.md §13: a single Azure App Service/VPS) makes concurrent-instance startup unlikely — rejected: the mitigation is cheap and the assumption is fragile (deployment topology can change, and even a single instance can restart into an overlapping window during a deploy). (b) Catch the failure and re-verify existence before deciding whether it's a genuine problem — the same shape as D52's first-of-year `INSERT` race, applied to a second, independent scenario.

**Final decision (Problem 2):** (b). `IdentityRoleSeeder.SeedRolesAsync` catches `DbUpdateException` from a failed `CreateAsync` and re-checks `RoleExistsAsync`; if the role now exists, a concurrent instance won the race — benign, not rethrown. Any other cause (the role genuinely still missing) rethrows unchanged. `await` isn't permitted directly in a `catch` filter (`CS7094`), so the re-check happens in the catch body, not the filter expression.

**Why chosen:** Directly mirrors D52's already-established pattern for exactly this class of problem — a check-then-act race resolved by a framework-provided uniqueness guarantee, caught and re-verified rather than either ignored or defended against with a heavier mechanism (a distributed lock would be real over-engineering for two role rows). Proven, not assumed: a concurrency test runs 10 simultaneous seeding calls (each its own scope, mirroring real per-request/per-host lifetime) against the same database and asserts none throw and exactly the two expected roles exist afterward.

**Consequences:** This mitigation does not change `IdentityRoleSeeder`'s public shape or `AddInfrastructure()`'s registration — it's entirely internal to the seeder's own implementation, same as D50's audit-failure handling being invisible to callers.

**Update (D55):** this "does not change the public shape" claim held for the `DbUpdateException` manifestation alone, but a second, independent bug was found empirically after this decision — see D55 for the full story and the resulting (justified) shape change.

---

## D55 — `IdentityRoleSeeder` Becomes a Dedicated DI Service; `IServiceScopeFactory` Isolates Each Role's Seeding Attempt

**Problem 1 (a second real bug, found empirically during pre-merge CI verification, not assumed):** D54's `DbUpdateException` mitigation was verified by a 10-concurrent-instance test at the time — but re-running that same test repeatedly during final CI verification (prompted by an unrelated environment fix) surfaced a ~66% failure rate under both Debug and Release configurations. The actual failure: `RoleStore.CreateAsync` does `Context.Add(role); await Context.SaveChangesAsync();` — when `SaveChangesAsync` fails (the race D54 already anticipated), EF Core does **not** discard the failed entity; it remains tracked with state `Added` on that `DbContext`. `IdentityRoleSeeder.SeedRolesAsync`'s loop reused the **same** `RoleManager`/`DbContext` across both roles, so a failed "Admin" attempt left a poisoned entity that rode along into "Inspector"'s `SaveChangesAsync()` call — EF batches all pending changes into one transaction, so the whole batch (including "Inspector", which had no conflict of its own) rolled back together, surfacing as a confusingly-attributed failure on an entirely unrelated role.

**Problem 2 (a related, independently-found gap in the same D54 mitigation):** `RoleManager<TRole>.CreateAsync` calls `ValidateRoleAsync` (which re-checks uniqueness via `FindByNameAsync`) **before** ever touching the store/`DbContext`. If a concurrent instance wins the race in the window between our own `RoleExistsAsync` check and this internal re-validation, `CreateAsync` returns a graceful `IdentityResult.Failed` ("Role name 'X' is already taken") instead of throwing at all — a second manifestation of the exact same race that D54's `catch (DbUpdateException)`-only handling didn't cover.

**Investigation — is recovering the poisoned tracked entity `IdentityRoleSeeder`'s responsibility at all?** Explicitly asked before reaching for a fix, rather than defaulting to patching in place. Microsoft's own EF Core guidance is that a `DbContext` represents one unit of work, and the recommended response to a failed `SaveChanges()` is to discard that context, not attempt to recover and reuse it — manually detaching the specific failed entity (via `Entry(role).State = EntityState.Detached`) is the *non-idiomatic* path, and would require the DbContext reference in the first place, which `RoleManager.Store` doesn't expose publicly (a fix through `Store` would need reflection into a `protected` member — rejected outright, against this project's consistent no-reflection-in-production-code stance). This reframed the diagnosis: the bug isn't a missing catch clause, it's that the loop was treating two **independent** units of work (seeding "Admin", seeding "Inspector") as one, sharing mutable state between them that should never have been shared.

**Alternatives considered for the fix's shape:**
- (a) Add a `DbContext` parameter to `SeedRolesAsync`, detach the failed entity manually in the catch block — rejected: leaks an EF-specific type into what should be an Identity-domain-focused utility, and only manages the symptom (still relies on remembering to detach correctly) rather than removing the shared state that causes it.
- (b) Change `SeedRolesAsync` to accept `IServiceScopeFactory` directly as a **method parameter** — rejected: pushes "how do I get scoped resources" onto every caller (`Program.cs`, every test call site), which is a worse contract than what existed before, and is inconsistent with how every other Infrastructure service in this project takes its dependencies via constructor, not per-call parameters.
- (c) Keep `IdentityRoleSeeder` as a static utility class — rejected on a second, independent ground: it was already the one structural outlier in the whole Infrastructure layer. `IAuditService`, `INumberGeneratorService`, `IEmailSender`, `IFileStorage`, and every repository are all interface-or-class + DI-registered, constructor-injected with exactly what they need. A bare static method with no DI registration didn't match that shape, independent of this bug.
- (d) A dedicated `IdentityRoleSeeder` class, constructed via normal DI (`AddScoped<IdentityRoleSeeder>()`), with `IServiceScopeFactory` injected through its **constructor**, and a **parameterless** public `SeedRolesAsync()` method. Internally, it creates one fresh `IServiceScope` per role, resolving a correctly-wired `RoleManager<IdentityRole<int>>` from each.

**Final decision:** (d).

**Verifying this doesn't reintroduce a service-locator smell, explicitly, before accepting it:** the anti-pattern this project has consistently avoided elsewhere (`DependencyInjection.cs`'s own stated rule: no service takes `IConfiguration`/`IServiceProvider` as a dependency) is specifically about a component holding a *general* resolver and pulling *arbitrary, dynamic* types at runtime, hiding its real dependency graph. `IdentityRoleSeeder` doesn't do that: its constructor declares exactly one narrow capability ("create an isolated scope"), and the code always resolves exactly one fixed, named type from each scope (`RoleManager<IdentityRole<int>>`) — visible directly in the method body, not dynamic, not hidden. This is also Microsoft's own documented pattern for components that outlive a single scope and must perform multiple independent pieces of scoped work — the same shape recommended for `BackgroundService`/`IHostedService` implementations needing scoped dependencies. `IDbContextFactory<RenoTrackDbContext>` was reconsidered as an alternative and rejected again for the same reason as when it first came up: it would supply a fresh `DbContext` but not a correctly-validator-wired `RoleManager`, forcing either hand-construction of Identity's object graph (duplicating what `AddIdentityCore()` already wires) or exposing `RoleManager`'s several constituent dependencies directly — both worse than reusing the existing, correct DI registration via a fresh scope.

**Why chosen:** removes the shared mutable state instead of managing it — no cleanup code is needed at all, which is a net reduction in complexity, not an addition. The public contract also gets simpler as a side effect: `SeedRolesAsync()` takes no parameters, so callers (`Program.cs`, tests) don't need to know or construct anything beyond resolving the service itself.

**Consequences:** `IdentityRoleSeeder` is registered `AddScoped` in `AddInfrastructure()`, alongside every other Infrastructure service — consistent lifetime, no special-casing. `Program.cs` and the three call sites in `IdentityRoleSeederTests.cs` were updated to resolve `IdentityRoleSeeder` and call the now-parameterless `SeedRolesAsync()`, instead of resolving `RoleManager<IdentityRole<int>>` themselves and passing it in — a mechanical call-site change, not a change to any test's assertions or intent. Verified empirically, not just by re-reading the fix: 32 consecutive runs of the concurrency test (22 Debug, 10 Release) all passed, versus roughly a 2-in-3 failure rate before this fix.

---

## D56 — CI Splits Into Two Jobs by OS, So `RenoTrack.Infrastructure.Tests` Can Keep Using Real LocalDB

**Problem:** The first CI run on `feature/phase-3-infrastructure-efcore` failed — not architecturally, environmentally. The single `ci.yml` job ran on `ubuntu-latest`, and `RenoTrack.Infrastructure.Tests` requires real SQL Server LocalDB (D40), which does not exist on Linux at all (not a missing-install problem — LocalDB is a Windows-only SQL Server edition).

**Alternatives considered:** (a) Replace LocalDB with the EF Core InMemory provider or SQLite for CI only, keeping LocalDB for local runs — rejected outright, explicitly, by the user: this would let CI pass without ever exercising the real unique indexes/FKs/`decimal(18,2)` precision D40 exists specifically to verify, silently reintroducing the exact class of gap D40 closed. (b) Drop `RenoTrack.Infrastructure.Tests` from CI entirely, run it only locally — rejected: a whole test project (74 tests) going unverified by CI is a worse regression risk than a slightly more complex workflow file. (c) Run the entire workflow on `windows-latest` — rejected: slower and more expensive for the 297 non-Infrastructure tests that have no LocalDB dependency and gain nothing from a Windows runner. (d) Split `ci.yml` into two jobs by OS: `build-and-test` on `ubuntu-latest` (build + `Domain`/`Application`/`Api` tests), `infrastructure-tests` on `windows-latest` (`needs: build-and-test`, starts `sqllocaldb start MSSQLLocalDB` before running `RenoTrack.Infrastructure.Tests`).

**Final decision:** (d).

**Why chosen:** Preserves D40 exactly as decided — CI now exercises the same real LocalDB behavior a local run does, not a stand-in. The `needs:` gate means the more expensive Windows job only runs after the cheap Linux job (build + 297 tests) already passed, so a broken build fails fast without ever spinning up the Windows runner. This mirrors the project's general instinct (see D50/D52/D54's "fix the real problem, don't paper over it with a weaker substitute") applied to CI infrastructure rather than application code.

**Consequences:** `.github/workflows/ci.yml` now has two jobs instead of one; a PR's "all checks passed" status now depends on both. No test file changed — the fix is entirely in the workflow definition, matching the user's explicit constraint not to touch test code to make CI green. Verified directly via the GitHub Actions API, not assumed: both jobs passed (`build-and-test` in ~26s, `infrastructure-tests` in ~1m39s including a successful LocalDB start) on the commit that introduced the split.

---

## D57 — API Versioning by URL Segment, With No Versioning Library

**Problem:** `Architecture.md` §5.1 mandates routes versioned from day one (`/api/v1/...`) but names no mechanism. ASP.NET Core offers a dedicated package (`Asp.Versioning.Mvc`) providing version negotiation across URL segments, query strings, headers, and media types, plus deprecation metadata and per-version API explorer grouping. Phase 4 builds the first controllers, so the convention must be settled before any route exists.

**Alternatives considered:** (a) Adopt `Asp.Versioning.Mvc` now, configuring URL-segment versioning through it, so a future v2 is a configuration change rather than a structural one. (b) Header or media-type versioning — rejected immediately: contradicts `Architecture.md` §5.2's own literal endpoint table, which spells out `/api/v1/...` paths throughout. (c) Literal `api/v1` route-template prefix (`[Route("api/v1/[controller]")]`) with no library at all.

**Final decision:** (c).

**Why chosen:** There is exactly one version, and no documented plan for a second anywhere in the source documents. Installing version-negotiation infrastructure for a version that does not exist is precisely the speculative-abstraction failure mode `CLAUDE.md` §4 already forbids for repositories, DTOs, and schema — applied here to routing. The literal prefix satisfies `Architecture.md` §5.1 completely and is readable without knowing any library's conventions, which matters for a project whose stated goal is that every step be traceable by a junior developer.

**Consequences:** Every controller carries an explicit `[Route("api/v1/[controller]")]`; sub-resource routes (e.g. `POST /api/v1/leads/{leadId}/inspections`) are explicit route templates on the owning controller. When a genuine v2 is needed — a real breaking change, not a hypothetical one — v2 controllers are added alongside v1 under `api/v2/...` so v1's behavior never silently changes underneath existing clients; a versioning library is reconsidered only if content negotiation or deprecation headers become an actual recurring need. Also settled here: controllers are `[Authorize]` by default with `[AllowAnonymous]` opted into per action (e.g. `POST /api/v1/leads` for the website contact form), since a forgotten `[Authorize]` silently exposes an endpoint while a forgotten `[AllowAnonymous]` merely fails closed.

---

## D58 — `RenoTrack.Api.Tests` Runs the Real Pipeline Against Real LocalDB, Migrated Not `EnsureCreated`

**Problem:** `RenoTrack.Api.Tests` existed as an empty project through Phases 0–3. Phase 4 gives it its first real job, and its testing strategy had to be settled before the first endpoint was written — including what "real" means for its backing store, given `RenoTrack.Infrastructure.Tests` had already established one answer (real LocalDB, D40) via a different mechanism (`EnsureCreatedAsync`).

**Alternatives considered — what to test:** (a) Re-verify business rules over HTTP — rejected: Domain and Application tests already cover those exhaustively; duplicating them per endpoint would be expensive and would drift. (b) Test only what the API layer adds over the layers beneath it: routing, model binding, role/ownership enforcement reaching from a JWT to a real 403, and ProblemDetails shape — one happy path plus one representative guard failure per endpoint.

**Alternatives considered — backing store:** (c) A hand-rolled fake `IUserStore`/in-memory Identity so tests need no database — rejected: it builds a second, parallel Identity mechanism that exists only in tests, and login is meaningless without a real `UserManager` and real password hashing. (d) Real LocalDB via `WebApplicationFactory<Program>`, matching D40's stance.

**Alternatives considered — schema creation:** (e) `EnsureCreatedAsync()`, mirroring `RenoTrackDbContextFixture`. (f) `Database.MigrateAsync()`.

**Final decision:** (b) + (d) + (f). No mocking framework, consistent with `CLAUDE.md` §14.

**Why chosen:** (f) was chosen over (e) after the user challenged an initial proposal that had defaulted to (e) purely on the strength of `Infrastructure.Tests`' precedent. That precedent does not transfer: `Infrastructure.Tests` constructs a `DbContext` directly and never executes `Program.cs`, so it has no production startup path to stay faithful to; `Api.Tests` boots the real application, which in production always runs against a migrated database. Three further points settled it. **Schema fidelity:** the two are provably equivalent *today* (no migration in this repo contains `migrationBuilder.Sql`, `InsertData`, or `HasData`, and `InitialCreateMigrationTests` proves migrations match the model) — but that equivalence is a property of the current migrations, not a guarantee, and `EnsureCreated` would silently diverge the moment raw SQL or seed data entered a migration. **Migration coverage:** `EnsureCreated` would leave `InitialCreateMigrationTests` as the only place migrations are ever executed. **Forward-compatibility, the decisive point:** `EnsureCreated` never writes `__EFMigrationsHistory`, so if the still-open migration-application decision (Phase 4's final slice) lands on startup-time `Database.MigrateAsync()`, that call — which `WebApplicationFactory` executes via the real `Program.cs` — would find zero applied migrations against existing tables and fail on `CREATE TABLE`. `MigrateAsync` in the fixture is correct under *both* outcomes of that pending decision: a no-op if startup migrates, a faithful stand-in if CI/CD does.

**Consequences:** `RenoTrackApiFactory` (a `WebApplicationFactory<Program>` + `IAsyncLifetime`) owns schema creation and teardown against its own database (`RenoTrackApiTests`, deliberately separate from `RenoTrackInfrastructureTests` so the two suites cannot interfere even when run as concurrent processes), overrides `ConnectionStrings:RenoTrackDb` via `UseSetting`, and forces `UseEnvironment("Development")` because `WebApplicationFactory` otherwise defaults to `Production`, where `Program.cs` does not map the OpenAPI document. All API tests share it through a `[CollectionDefinition("Api")]` `ICollectionFixture`, so they run serially against one database — the same shape as `Infrastructure.Tests`. `RenoTrack.Api.csproj` gained `<InternalsVisibleTo Include="RenoTrack.Api.Tests" />` because top-level statements compile `Program` as `internal` (granting one named assembly access, rather than making `Program` public to every consumer, matches the D7 precedent). CI: `Api.Tests` moved off the Linux `build-and-test` job onto the Windows job, renamed `database-backed-tests`, for exactly D56's reason — the OS split exists so real-database tests keep using a real database.

The mechanism by which the fixture creates its schema was considered for a decision entry of its own and deliberately rejected as one: it is a test-harness implementation detail, not a cross-cutting architectural rule, and padding this log with implementation minutiae dilutes it. The reasoning lives in `RenoTrackApiFactory`'s own XML doc comment and in `PHASE4_PROGRESS.md`'s Slice 1 entry.

---

## D59 — One Exception Handler With an Explicit Mapping Table; `ArgumentException`→400 / `InvalidOperationException`→409 as a Knowingly-Accepted Risk

**Problem:** `Architecture.md` §5.3 requires every error to funnel through one middleware producing RFC 7807 `ProblemDetails`. Two things needed settling: the mechanism, and the exact status code for Domain's own `ArgumentException`/`InvalidOperationException` — deferred since Phase 2 (`CLAUDE.md` §17 recorded a lean toward 400/409 but explicitly left it open for Phase 4's middleware design).

**Alternatives considered — mechanism:** (a) One `IExceptionHandler` implementation per exception type, registered in sequence, with ASP.NET trying each until one returns `true` — rejected: registration order silently determines behavior, and the full mapping ends up spread across six files with no single place to read it, the same "hidden pipeline" property D22 rejected MediatR for. (b) A hand-written `IMiddleware` with a `try`/`catch` — rejected: `IExceptionHandler` + `AddProblemDetails()` is the framework's own supported seam and gets content negotiation and the `application/problem+json` content type for free. (c) One `IExceptionHandler` containing a single explicit `switch` expression over exception type.

**Final decision — mechanism:** (c). The whole mapping table is one readable block reachable by "Go to Definition" from one place — the same reasoning D24 used to choose one shared `AuditAction` enum over per-entity ones.

**Alternatives considered — the `ArgumentException`/`InvalidOperationException` mapping:** (d) Leave both unmapped, falling through to 500 — rejected: plainly wrong for the 24 Domain guards that exist today; BR-10's "Cannot add a photo to a completed Inspection" is a client error, and reporting it as a server fault is a worse inaccuracy than the one being avoided. (e) Change Domain to throw dedicated exception types — rejected for this slice: it reopens `CLAUDE.md` §17's "no generic base exception type" decision and modifies the Domain baseline `NEXT_STEPS.md` §3 marks stable, on a risk that is real but so far hypothetical. (f) Map `InvalidOperationException` only when it originated in the Domain assembly, via `ex.TargetSite?.DeclaringType?.Assembly` — rejected despite targeting the risk precisely: it is reflective, degrades silently when `TargetSite` is null, and would force `RenoTrack.Api` to take an explicit Domain project reference purely to run an assembly comparison. Clever-but-fragile is what this codebase consistently avoids. (g) Map as documented (400/409), and make the masking observable through logging.

**Final decision — mapping:** (g), with the risk recorded rather than inherited silently.

**Why chosen:** the risk is genuine — `ArgumentException` and `InvalidOperationException` are BCL-wide types, and EF Core throws `InvalidOperationException` for tracking conflicts and untranslatable queries, so a real infrastructure fault could surface as an intelligible-looking 409 instead of a 500. What made (g) acceptable was checking the actual exposure rather than reasoning abstractly: every request-path occurrence of both types in this codebase today originates in a Domain guard. Infrastructure throws `InvalidOperationException` in exactly two places (`DependencyInjection`'s missing-connection-string check and `IdentityRoleSeeder`'s failure path), both startup-only, neither reachable during a request. The mitigation is that **every** mapped exception is logged at `Warning` *with its full stack trace* (unmapped ones at `Error`), so a mis-mapped infrastructure fault remains discoverable in logs rather than invisible. Reopen only with concrete evidence of a real masking incident, not on principle.

**Consequences:** `ProblemDetailsExceptionHandler` (`src/RenoTrack.Api/ErrorHandling/`) maps `NotFoundException`→404, `ForbiddenException`→403, `ConflictException`→409, FluentValidation's `ValidationException`→400, `ArgumentException`→400, `InvalidOperationException`→409, everything else→500. **Message-leakage policy:** mapped exceptions carry their message outward as `detail`, because each is authored here and phrased for a caller; anything unmapped gets a fixed generic title and *no* `detail` member at all, so an unexpected `SqlException` can never surface connection strings or schema names — this is why the fallback is a separate branch rather than shared code, and it is covered by a test that throws a message containing a fake password and asserts it never reaches the client. `ValidationException` produces a field-keyed `errors` dictionary (multiple failures on one property group under one key) rather than a flat string, matching what ASP.NET already emits for model-binding failures, because the Angular Dashboard (Phase 10) needs to highlight individual inputs. `traceId` is added via `AddProblemDetails(options => options.CustomizeProblemDetails = ...)` in `Program.cs` rather than inside the handler, so it appears on *every* `ProblemDetails` response including ones ASP.NET produces itself with no exception involved — a handler-only approach would have missed those. `app.UseExceptionHandler()` is first in the pipeline. `RenoTrack.Api` gained an explicit `FluentValidation` package reference (it catches `ValidationException` by type; the transitive reference through `RenoTrack.Application` would have compiled, but D2's discipline is to declare what a project actually uses).

`OperationCanceledException` (thrown on client disconnect, currently falling through to 500 and logging at `Error`) was raised during review and deliberately left out of scope: it belongs to the hosting/runtime layer rather than to Domain/Application exception mapping, and is to be addressed with real evidence of log noise rather than speculation.

---

## D60 — Authentication Sits Outside the CQRS Pipeline, With Persisted, Rotating, Hash-Stored Refresh Tokens

**Problem:** Phase 4 Slice 4 had to answer several authentication questions at once, and the answers interact: where login lives architecturally, what the refresh-token model is, and how both fit the conventions every other operation in this system follows.

### Part 1 — Login is not an Application-layer command. This is deliberate; do not "fix" it.

**The most important thing to understand about this decision:** every other operation in RenoTrack is a `Command` + hand-written `Handler` in `RenoTrack.Application` (`CLAUDE.md` §3). `AuthController` is the single exception, and a future contributor noticing the inconsistency should read this section before attempting to make it uniform.

**Alternatives considered:** (a) `LoginCommand` + `LoginCommandHandler` in `RenoTrack.Application`, requiring a new `IIdentityService` abstraction over `UserManager`/`ApplicationUser` (both Infrastructure types, forced there by D53 and D1's zero-project-reference rule) plus an `ITokenService`, so the Application layer could participate. (b) Login lives entirely in `RenoTrack.Api`, calling `UserManager` and `ITokenService` directly.

**Final decision:** (b).

**Why chosen — the reasoning that matters:** the CQRS-lite convention exists to keep *business use cases* traceable and testable, and authentication is not one. It has **no aggregate**, **no Domain invariant**, **no state machine transition**, and **no audit milestone** (§10's audit rule covers business milestones; a login is not one). Routing it through a command handler would produce an abstraction (`IIdentityService`) whose sole purpose is to let a layer with no business rules about authentication appear to own it — ceremony with no business value, exactly the failure D49 rejected when it declined to make `AuditLog` a rich Domain entity. The uniformity gained would be cosmetic, and the cost is two interfaces plus an indirection layer that no reader benefits from following.

**Consequences:** `AuthController` (`src/RenoTrack.Api/Controllers/AuthController.cs`) injects `UserManager<ApplicationUser>` and `ITokenService` directly. `ITokenService` is declared in `RenoTrack.Infrastructure.Identity`, **not** in `RenoTrack.Application.Common.Interfaces` where every repository/service interface lives — because the Application layer neither consumes nor could consume it, and declaring an abstraction a layer never uses would be worse than the inconsistency it papers over. This does not weaken §3: it narrows it to what it was always about. **If a future authentication concern acquires a genuine business rule** (e.g. an audited "user account locked" milestone that must appear on a Lead timeline), that specific concern becomes a command — the boundary is "does this have business rules," not "is it authentication."

### Part 2 — Refresh tokens are persisted, hashed, and rotated

**Alternatives considered:** (c) No refresh tokens at all, just a longer-lived access token — rejected: contradicts `Architecture.md` §7.1, which names the pattern explicitly, and a long-lived bearer token cannot be revoked at all. (d) Stateless refresh tokens (a second signed JWT) — no storage needed, but **cannot be revoked**, which defeats most of the reason to have a refresh token rather than a longer access token. (e) A persisted `RefreshToken` table.

**Final decision:** (e), with three specific properties:

- **Only a SHA-256 hash is stored, never the plaintext.** The client receives the plaintext once; every later lookup hashes the incoming value. A database read yields no usable credential — the same reasoning already applied to passwords. SHA-256 rather than a password hash (PBKDF2/bcrypt) is correct because the input is already 32 bytes of cryptographic randomness: there is no entropy to stretch and nothing to brute-force.
- **Rotation on every use.** The presented token is revoked (`RevokedAt` + `ReplacedByTokenHash`) and a new pair issued. **`RevokedAt` is an EF concurrency token, which is what makes "a token transitions from active to revoked exactly once" a guarantee the database enforces rather than one that depends on request timing.** Added during the Phase 4 closeout review after the PR review identified the gap; it is not a refinement but a real fix. Without it the check-then-revoke sequence is a plain read-modify-write race, and **that race was fully reproducible, not theoretical: eight concurrent refreshes of one token all succeeded, producing eight live chains from a single token and bypassing reuse detection entirely** (measured, 3/3 runs). With the concurrency token the losing `UPDATE` matches zero rows and raises `DbUpdateConcurrencyException`; because EF wraps `SaveChanges` in one transaction, the loser's replacement `INSERT` rolls back with it, so revocation and its successor are always committed together. The loser returns the same 401 as every other refresh failure and is deliberately **not** treated as reuse — it is a legitimate concurrent request, not a replay, and revoking the chain there would let a client's double-submit log itself out. Its tracked entities are detached, because the request-scoped `DbContext` is shared and a failed `INSERT` left in `Added` state could otherwise be committed by a later `SaveChangesAsync` on the same request. **No migration was required:** a concurrency token on a non-`rowversion` column is model metadata only, confirmed by `has-pending-model-changes` reporting no drift.
- **Reuse detection.** Presenting an *already-revoked* token revokes **every** outstanding token for that user. A revoked token arriving means either a stolen token is being replayed or a client bug; in the theft case the attacker and the legitimate user both hold live tokens, and breaking the whole chain is the only way to end the attacker's access. Forcing one re-login is the correct trade against leaving a compromised session alive. This is why `ReplacedByTokenHash` exists rather than rows simply being deleted on rotation.

`RefreshToken` is **Infrastructure-only, not a Domain entity** — same reasoning as `AuditLog` (D49) and `NumberSequence` (D51): no business invariant references it, and authentication is a mechanism rather than a business concept.

**Deliberately not built:** a logout endpoint. *(Revised by D123, which built it.)* Revocation is a *capability* this model enables, but no requirement documents logout, and building it now would be speculative (`CLAUDE.md` §4). The storage supports it the moment a real requirement appears.

### Part 3 — Retention: chosen consciously, not left to accumulate

A row carries information only until `ExpiresAt`. Revoked-but-unexpired rows **must** be kept — they are exactly what makes reuse detection possible — but once expired, a token is rejected on expiry grounds regardless of revocation state, so the row is dead weight. **Retention is therefore until `ExpiresAt`; anything older can be deleted at any time with zero behavioural change.**

**No cleanup mechanism is built, and that is a decision rather than an omission.** With 15-minute access tokens an active user produces roughly 32 rows per working day; at a 7-day window, steady state is about `users × 32 × 7` — a few hundred rows for this company's real staff count, a few thousand even at twenty users. Building a background job for that would be solving a non-problem. **Revisit when** the table reaches a size that actually matters (tens of thousands of rows, or an order-of-magnitude increase in users); the fix is then a background job deleting rows past `ExpiresAt`. Note `CLAUDE.md` §2's "never truly delete a historical record" does **not** apply here — that rule governs business records, not authentication mechanisms.

### Part 4 — Lockout, lifetimes, and configuration

- **SRS FR-10.3 (rate-limit failed logins) is honoured in this slice, not deferred.** `AddIdentityCore` deliberately does not register `SignInManager` (D54, avoiding cookie-auth defaults a JWT API never uses), and `UserManager.CheckPasswordAsync` does **not** touch lockout counters by itself. `AuthController` therefore calls `IsLockedOutAsync` / `AccessFailedAsync` / `ResetAccessFailedCountAsync` explicitly. Without those three calls the documented requirement would silently not exist.
- **Every login failure returns an identical 401** — unknown email, wrong password, inactive account, and locked-out account are indistinguishable, because distinguishing them turns the endpoint into an account-enumeration oracle. This is a deliberate, narrow exception to D59's "mapped exceptions carry a useful message" policy: here unhelpfulness is the feature. Failures are logged server-side with the real reason, so operators lose nothing.
- **15-minute access tokens, 7-day refresh tokens, both from configuration** (`Jwt` section), not constants — they are operational knobs.
- **`ClockSkew = TimeSpan.Zero`.** The framework default of five minutes would keep a 15-minute access token usable for twenty — a third longer than configured, silently.
- **Configuration is validated eagerly at startup** (`JwtOptions.Validate()`): issuer, audience, and signing key must be present, and the key at least 32 characters (HMAC-SHA256's own floor). Failure throws naming the exact configuration key, matching `AddInfrastructure`'s connection-string check. The signing key is never committed — `appsettings.Development.json` locally, environment/secrets elsewhere (Architecture.md §13).
- **`AddJwtAuthentication` is a separate extension from `AddInfrastructure`**, and registers `ITokenService` itself despite that service touching persistence: `TokenService` depends on `JwtOptions`, which only this method supplies, so splitting them would leave `AddInfrastructure` advertising a service that cannot be constructed — caught immediately by the `ValidateOnBuild` DI test when it was first written the other way round.

---

## D61 — An Endpoint's Request Contract Is Narrower Than Its Command; Identity and Context Are Always Server-Derived

**Problem:** `CreateLeadCommand` has seven parameters. Two of them — `Source` and `CreatedByUserId` — must not come from an HTTP request body on the public contact-form endpoint. The general question this raised, which recurs on every remaining Phase 4 slice: when a controller translates a request into an existing command, does it pass the request straight through, or is the wire contract deliberately smaller?

**Alternatives considered:** (a) Bind `CreateLeadCommand` directly as the action parameter — zero mapping code, no new type, and it looks like the purest expression of "the endpoint contract is driven by the existing use case." Rejected: it would let an anonymous caller set `CreatedByUserId` to any user id (mis-attributing the Lead and its audit entry) and set `Source` to `Phone`, which is not cosmetic — `CreateLeadCommandHandler` notifies the Admin **only** when `Source == Website` (SRS FR-9.2), so a caller controlling that field can suppress the notification for Leads they create. (b) Keep the direct binding but overwrite the sensitive fields in the controller after binding — rejected: the fields still appear in the generated OpenAPI document as inputs, inviting clients to send them, and "we bind it then ignore it" is a convention a future edit can quietly break. (c) A dedicated request record containing only the fields a caller may legitimately supply, with the controller constructing the command and filling the rest.

**Final decision:** (c), generalized into a standing rule:

> **A controller never accepts, from the request body or query string, any value that represents *who the caller is* or *what context they are acting in*. Those are derived server-side — from the authenticated principal, from the route, or from the endpoint's own fixed meaning. The request contract is therefore normally a strict subset of the command's parameters, and a new request record is justified exactly when that subset differs.**

**Why chosen:** the alternative fails closed nowhere — every field a caller can set is a field an attacker can set, and the damage is not always obvious from the field's name (`Source` reads like a harmless label until you notice it gates a notification). Making the wire contract structurally unable to express those values is stronger than any amount of controller-side sanitisation, and it keeps the OpenAPI document honest about what the endpoint actually accepts. This does **not** contradict the standing instruction to let the existing use case drive the endpoint: the *handler* is unchanged, and remains correct for both the website and the future Admin-entry path. The endpoint is narrower than the use case, which is the right relationship — one use case can have several endpoints exposing different subsets of it.

**Consequences:** `CreateLeadRequest` (`src/RenoTrack.Api/Leads/Dtos/`) has five fields to the command's seven; `LeadsController.Create` supplies `Source: LeadSource.Website` and `CreatedByUserId: null`. A test posts `source` and `createdByUserId` anyway and asserts the created Lead is still `Website` with no assigned inspector — the rule is verified, not just documented. **This rule governs the remaining Phase 4 slices directly**: the aggregate id comes from the route, and the acting user's id comes from the JWT's `sub` claim.

> **Correction, made in Slice 7.** This paragraph originally read *"the inspector id for scheduling (Slice 7), photo upload (Slice 8), and completion (Slice 9) all come from the JWT's `sub` claim, never from the request."* That is wrong for scheduling, and the error was over-broad in a way that would have caused real harm: `ScheduleInspectionCommand` carries **two** user ids of opposite kinds. `ScheduledByAdminId` is who is acting and is server-derived, as the rule says — but `InspectorId` is *who the work is assigned to*, a third party the Admin deliberately chooses (`PermissionMatrix.md` §2 marks scheduling Admin-`F`). Taking it from the token would have made it impossible for an Admin to schedule anyone but themselves, which is the entire operation. The rule is about **the caller's own identity and context**, not about every user id that appears in a request. In Slices 8 and 9 the inspector id *is* server-derived, because there the Inspector acts on their own Inspection — but that is a property of those use cases, not of the field's name. A new request record is *not* introduced when the subset happens to be the whole command — this rule justifies the DTO, it does not mandate one per endpoint.

**Related, decided in the same slice (no separate entry):** enums serialize as names, not ordinals (`JsonStringEnumConverter` in `Program.cs`). An ordinal contract silently changes meaning if anyone reorders an enum — an invisible breaking change for every client — while the database already stores these same enums as strings for the readability reason `ERD.md` gives, and every project document refers to statuses by name. Also: `POST /api/v1/leads` is deliberately **not** idempotent (two identical submissions create two Leads), because silently de-duplicating would be an invented business rule that discards a genuine second enquiry; a duplicate row is something an Admin can close, a swallowed enquiry is a lost customer.

---

## D62 — Business Rules About Staff Accounts Go Through `IUserQueries`; a Database FK Is Not a Business Rule

**Problem:** `ScheduleInspectionCommand` takes an `InspectorId` chosen by an Admin, and nothing checked it. `Inspection.InspectorId` has a real FK to `AspNetUsers` (D53), so a mistyped id failed at `SaveChangesAsync` with a `DbUpdateException` — unmapped by D59's middleware, and therefore **500 on an ordinary client mistake**. Worse, the FK could not catch the other two ways the value can be wrong: a real user who is an **Admin** rather than an Inspector, or an Inspector whose account has been **deactivated** (`ApplicationUser.IsActive`). Both would have been accepted by the database and produced invalid business data — site work assigned to someone who cannot or should not do it.

**Alternatives considered:** (a) Accept the 500 and defer to a later hardening pass — rejected by the user on the grounds that this is not hardening but a business rule: an Inspection assigned to a non-existent, non-Inspector, or deactivated account is invalid data, and the Application layer should refuse it before persistence rather than relying on a storage constraint. (b) Map `DbUpdateException` FK violations to 400 in the exception middleware — rejected: it fixes only the status code, still permits the Admin-as-assignee and inactive-assignee cases, and requires sniffing provider-specific SQL error numbers, which is fragile. (c) Verify in the handler through a new Application-layer abstraction over Identity.

**Final decision:** (c). `IUserQueries.IsActiveInspectorAsync(int userId, CancellationToken)` in `Application.Common.Interfaces`, implemented by `UserQueries` in `Infrastructure/Identity/`.

**Why chosen, and why this does not contradict D60:** D60 kept *authentication* out of the Application layer because logging in has no aggregate, no invariant, and no business rule — it is a mechanism. This is the mirror image: "an Inspection may only be assigned to an active Inspector" **is** a business rule, so the Application layer must be able to enforce it, and it cannot reach `UserManager` directly because Identity types are Infrastructure-only (D53, forced by D1). An abstraction here with an Infrastructure implementation is the standard resolution, and the two decisions state one consistent principle: **business rules live in Application, mechanisms live in Infrastructure.**

**Consequences:** One method, not three, deliberately — every caller wants the same conjunction of "exists, active, is an Inspector", and splitting it would invite a caller to check two of the three and quietly permit the case the third would have caught. The name states the business question rather than the lookup (CLAUDE.md §4). It lives in `Common.Interfaces` rather than a feature folder because it returns no feature DTO, so D23's constraint does not apply. The handler throws `NotFoundException` (→404) for all three cases: from the caller's point of view the resource they named — an assignable Inspector with that id — does not exist, which is honest for all three and, as a side benefit, does not disclose whether the id belongs to some other kind of account. The check runs **before** the Lead is mutated, so a rejected assignee leaves no partial in-memory state; a test asserts the Lead's status and assignment are untouched.

**Verified by reproducing the defect**, not by argument: disabling the check made `Scheduling_to_a_non_existent_user_...` return `InternalServerError`, exactly the failure the check exists to prevent.

**Related cleanup made in the same slice:** role names became named constants (`IdentityRoleSeeder.AdminRole`/`InspectorRole`), with the API's `Roles` class forwarding to them rather than repeating the literals. The names are now referenced from three places — the seeder, `UserQueries`' role predicate, and `[Authorize(Roles = ...)]` attributes — and a mismatch between any two fails **open** for an `IsInRole` scope check, which is precisely the defect shape found in Slice 6.

---

## D63 — Production Applies Migrations Outside Application Startup; Startup Verifies Migration History and Required Roles

**Problem:** nothing in `src/` had ever applied a migration. `grep` for `Migrate`/`EnsureCreated` across the whole of `src/` returned no match outside the migration files themselves, while `Program.cs` unconditionally ran `IdentityRoleSeeder.SeedRolesAsync()` at startup — whose first action is a `SELECT` against `AspNetRoles`. A fresh production deployment therefore could not start at all, and had never been able to.

**Verified by reproduction, not inference.** Running the real application against a brand-new database produced:

```
Unhandled exception. Microsoft.Data.SqlClient.SqlException: Invalid object name 'AspNetRoles'.
   at Microsoft.AspNetCore.Identity.RoleManager`1.RoleExistsAsync(String roleName)
   at RenoTrack.Infrastructure.Identity.IdentityRoleSeeder.SeedRolesAsync() ... line 64
```

Two further findings came out of that reproduction:

1. **There are two distinct fresh-deploy failures, not one.** A database that does not *exist* fails with SQL error 4060, which EF Core wraps as *"likely due to a transient failure. Consider enabling transient error resiliency by adding 'EnableRetryOnFailure'"* — actively misleading, pointing an operator at retry policies rather than a missing database. Only once the database exists but is empty does the error 208 above appear.
2. **`RenoTrackApiFactory` already documented the bug.** Its comment reads *"The schema must exist before the host is first created: Program.cs seeds Identity roles during startup, which fails against a database with no tables."* The test harness had been working around, in test code, the exact step production lacked.

**Alternatives considered:** (a) `Database.MigrateAsync()` at startup — rejected on three grounds: it requires the application's *runtime* login to hold DDL permission permanently, turning any future application-level compromise into a schema-destruction capability; it applies schema changes on every unplanned restart with no review, dry run, or backup window; and EF Core takes no cross-process lock, so two instances starting together race — which Azure App Service (Architecture §13's target) does on every overlapped-restart deploy, *even at one configured instance*. That last hazard is the one D54/D55 already refused to hand-wave for role seeding, so relying on "we only run one instance" here would contradict a decision this codebase has made. (b) A separate migrator process/init-container — has (a)'s permission profile without its convenience, and earns its keep with orchestration this project does not use. (c) Explicit deployment step, application verifies only.

**Final decision:** (c), as a durable policy:

> **Production applies schema changes through an explicit deployment step and the application never mutates schema at startup; startup instead performs a read-only readiness check — migration-history compatibility plus required roles — and refuses to serve if it fails. Development may opt into migrating, and must say so in configuration. `DatabaseInitializer` never provisions users, in any environment.**

*(The final clause originally read "Startup never provisions users, in any environment." **Amended by D64**, which added `DevelopmentBootstrap` as a separate startup step that provisions accounts in the Development environment only, and is refused everywhere else. `DatabaseInitializer` itself is unchanged and still provisions no users anywhere; **no code path reachable in Production creates a user**, so this decision's Production position is untouched.)*

**Why chosen:** least-privilege is the decisive factor. Verification is read-only, so the runtime login needs no DDL rights at all, while a short-lived deployment credential holds them. The verification half is what makes this safe rather than merely correct: without it, "someone forgot to run migrations" surfaces as scattered runtime 500s instead of one unmissable startup failure.

**Mechanism.** `DatabaseInitializationOptions` (`Database:Mode`) with exactly two modes, `Verify` and `Migrate`. **`Verify` is the default when the key is absent**, so an unconfigured deployment fails safe rather than silently mutating. An unrecognised value fails eagerly, naming the key and the allowed values. `Migrate` is **refused outright in Production** — a warning was explicitly rejected, since a setting that logs disapproval and then does the dangerous thing anyway provides none of the least-privilege benefit that motivates the policy.

**A "None"/"Skip" mode was considered and deliberately not built.** Every environment that might seem to want one — including a DBA-managed database the application must not touch — is better served by `Verify`, which is already read-only. An escape hatch would exist only to disable the check that catches the exact failure this decision exists to prevent. If a real environment is ever found that genuinely cannot perform a read-only verification, that evidence should reopen this decision rather than a mode being added pre-emptively.

**Migration-history compatibility is checked in both directions**, deliberately, and is *not* a schema diff:
- *Known but not applied* → the database is behind this build → refuse, naming the pending migration ids.
- *Applied but not known* → the schema is newer than this build, the realistic cause being a rollback to an older release → refuse, naming the unknown ids. **`GetPendingMigrationsAsync` alone cannot detect this direction**, which is why applied-vs-known sets are compared instead.

Anything beyond that — a general schema-comparison engine, expand/contract compatibility checking — is explicitly out of scope.

**Role seeding moved out of normal startup** into the same explicit initialization step, on operational grounds rather than symmetry: it shares migrations' precondition and failure mode, and it *writes*, which conflicts with a read-only startup posture. Startup verifies the roles exist instead, because a missing role otherwise presents as a fleet-wide permissions outage with no obvious cause — every `[Authorize(Roles = ...)]` silently denying. **`IdentityRoleSeeder` itself is unchanged**; D54/D55's race-tolerant design is orthogonal and only its caller moved.

**User provisioning stays out.** Schema initialization, role reference data, and user provisioning are three separate concerns. SRS **OQ-1** remains unresolved, and a database having roles must never imply a privileged user silently exists. A fresh production database therefore has schema and roles and nobody able to log in — the known OQ-1 gap, sharpened rather than closed.

**Amended in part by D64**, for Development only: the "nobody able to log in" consequence proved to make the API undrivable by hand, so a separate startup step now provisions development accounts behind three stacked guards. The separation of the three concerns is *preserved* by that change rather than weakened — provisioning went into its own component, not into this one — and **Production is unchanged: no code path there creates a user, and OQ-1 remains open.**

**Deployment artifacts:** an **EF migration bundle** (`dotnet ef migrations bundle`) is the primary recommended mechanism — a self-contained executable needing no SDK on the target. An **idempotent SQL script** (`dotnet ef migrations script --idempotent`) is the supported alternative where a DBA reviews and applies changes. Building an actual deployment pipeline was explicitly out of this slice's scope.

**Concurrency, stated honestly:** the Development `Migrate` path is *not* concurrency-safe, and deliberately so. Production never migrates at startup, so concurrent migration is not a production scenario, and adding distributed locking to make a developer convenience horizontally scalable would be architecture built for a case that does not exist.

**Consequences:** `AddInfrastructure()` now depends on `IHostEnvironment` in addition to `ILogger<T>` — both supplied free by the generic host, both absent in a hand-composed container. Three test helpers add it, exactly as they already add `AddLogging()`; the requirement is documented on `AddInfrastructure` itself. **The Slice 3 DI safety net caught this within minutes**, failing with *"Unable to resolve service for type 'IHostEnvironment' while attempting to activate 'DatabaseInitializer'"* — the second time that test has caught a later slice's mistake (the first was `TokenService` in Slice 4). D40 and D58 are untouched: `Api.Tests` still migrates its own database and `Infrastructure.Tests` still uses `EnsureCreated`; neither test lifecycle is routed through the initializer.

---

## D64 — Development Login Accounts Are Provisioned by a Separate `DevelopmentBootstrap` Step, Allowlisted to Development, Create-Only, With No Compiled-In Credential

**Problem:** D63 deliberately left a fresh database with schema and roles and **nobody able to log in**. Every endpoint except `POST /api/v1/leads` and `POST /api/v1/auth/login` is `[Authorize]`, and login needs an account that exists — so after a clone, or any `EnsureDeleted`, the API cannot be driven by hand at all. Scalar is wired up and unusable. Phase 5 (Angebot builder + review) makes this acute: the flow is two-actor by definition — an Inspector builds and submits (ownership-scoped, `S`), an Admin approves or requests changes (`F`) — so neither role alone can exercise it.

Automated coverage was never the gap: `RenoTrack.Api.Tests` already provisions seven users through the real `UserManager`. This is exclusively about a human driving the application.

**This does not answer SRS OQ-1.** Whether Admins manage Inspector accounts from the dashboard, or v1 provisions them directly in the database, remains open and untouched. **No code path reachable in Production creates a user**, so D63's closing position — "a database having roles must never imply a privileged user silently exists" — is unchanged where it matters. What this decision adds is a Development-only carve-out, and the guard is what makes that claim true rather than aspirational.

**Alternatives considered:** (a) no seeding, documented manual SQL — rejected: hand-writing an Identity `PasswordHash` is error-prone, and every database drop re-blocks manual work. (b) A separate console tool run out-of-band — the strongest alternative, since the API binary would then contain no user-creating code at all and no guard could fail open; rejected for this phase on cost (a new project, a second composition root, CI wiring) and **recorded as the escalation path**: if this system ever deploys to a real production environment with real customers, the correct move is to extract the seeder into a tool, not to harden the guard further. (c) An Admin "create user" endpoint — that *is* OQ-1, needs a business decision, and is chicken-and-egg anyway since calling it requires a first Admin. (d) A startup step, gated.

**Final decision:** (d), as `DevelopmentBootstrap` — **its own startup step, not a fourth responsibility of `DatabaseInitializer`.**

**Why a separate component.** `DatabaseInitializer` exists to make exactly one statement — *this database is ready to serve* — and to refuse startup when it is not. Whether a convenience account exists says nothing about readiness. Folding it in would mean the component whose entire justification is a least-privilege, read-only Production posture also owning the one operation that mints a privileged credential. They run as two `await`ed steps in separate scopes in `Program.cs`.

**When something earns a `Program.cs` startup orchestrator — the four-condition test.** Two distinct things are easy to conflate here. The *component shape* (dedicated DI service, constructor-injected `IServiceScopeFactory`, parameterless public method, one fresh scope per independent unit of work) is an established pattern with three instances: `IdentityRoleSeeder` (D55), `DatabaseInitializer` (D63), `DevelopmentBootstrap` (D64). The *number of orchestrators resolved directly from `Program.cs`* is two, and is expected to stay two — `IdentityRoleSeeder` already shows the difference, since it has the shape but is invoked by `DatabaseInitializer` rather than by `Program.cs`.

A new startup orchestrator is justified only when **all four** hold:

1. It must run **once per process, before the first request** — not per request, and not after the server binds.
2. Failure must be **fail-closed**: the correct response is refusing to serve, not logging and continuing.
3. It needs **scoped services outside a request scope** (a `DbContext`, a `UserManager`), which is what forces the `IServiceScopeFactory` shape in the first place.
4. Its claim is **genuinely distinct** from what an existing orchestrator already asserts.

Condition 4 is the one that keeps the count at two, and it is what this decision turned on: user provisioning fails it against `DatabaseInitializer` — "ready to serve" and "a login exists" are different claims — so it became a second call site rather than a fourth step. Anything failing 1 or 2 is configuration validation (eager, in `AddInfrastructure`) or middleware; anything failing 3 needs no orchestrator at all; anything failing 4 belongs *inside* an existing one, exactly as `IdentityRoleSeeder` sits inside `DatabaseInitializer`.

Checked against the remaining roadmap, nothing in Phases 5–15 qualifies: Phases 5–8 are request-path CQRS; Phase 9's email provider is a DI registration plus eager config validation; Phase 14's asset checks belong in an eager `Validate()`; Phase 15's rate limiting and CORS are middleware. Catalog reference data is explicitly *not* a seeding candidate — `PermissionMatrix.md` §6 makes `CatalogItem` Admin-managed and no document specifies starter content, so inventing some would be the speculative move §4 forbids.

**The rejection of an `await app.InitializeStartupAsync()` extraction is therefore conditional, not permanent.** At two orchestrators, naming both explicitly in `Program.cs` is clearer than hiding the two-step structure D63/D64 exist to make visible. A genuine third that satisfies all four conditions flips that judgement — three near-identical `using (var scope = …)` blocks are worth extracting — and would also deserve its own decision entry, because a third would mean this test is either being applied loosely or genuinely needs revising.

The first draft *did* fold it in, ordering user seeding after `Verify()` so that role existence was guaranteed by the step before. That crutch was removed: **`DevelopmentBootstrap` now checks its own precondition** (required roles present) and throws naming the missing role. The `Program.cs` ordering still means a database that fails verification is never reached, but nothing *relies* on it — which is what makes the separation real rather than cosmetic.

**The environment guard is a positive allowlist, deliberately stricter than D63's.** `Migrate` is refused with `!IsProduction()`; this is permitted only on `IsDevelopment()`. The asymmetry is the point: migrating a Staging database is recoverable, silently minting a known-credential Admin on any reachable non-development host is not. This is `CLAUDE.md` §22's fail-secure rule applied literally — the privileged outcome is reached only by positively establishing the condition — so a new environment name, a typo, or an unset `ASPNETCORE_ENVIRONMENT` all land on refusal. Enabled-but-not-permitted **throws**, never silently skips, for D63's own reason: a deployment that skipped would run while its operator believed the opposite.

**Three independent conditions must all hold:** `DevelopmentBootstrap:Enabled` is explicitly `true` (absent ⇒ `false`, matching `Database:Mode` ⇒ `Verify`); the environment is Development; and a password is present in configuration.

**Credentials come from configuration with no default, and User Secrets is the recommended source.** The reason is stronger than tidiness: `WebApplication.CreateBuilder` registers the user-secrets provider **only when the environment is Development**, so a credential stored there cannot reach a Production host at all — a second gate, independent of the guard above. `appsettings.Development.json` (gitignored) and environment variables remain supported, with standard precedence. Rejected: a constant in source (a committed credential whose only protection is the guard) and generating a random password and logging it (writes a live credential to every log sink, and idempotency means it is printed only on the run that created the account).

**Guard ordering is itself a decision.** `Enabled` is checked first and silently, because absent-or-false is the normal state of every environment including Production. The environment check comes next, and account validation only after it — so a Production host enabled without a password is told the feature is refused in Production, not asked to supply a credential it must never supply. Both orderings are pinned by tests.

**Create-only.** An existing account is left completely untouched: no password reset, no role re-assignment, no reactivation. Three reasons, in order of weight: a developer who deliberately deactivated the seeded Inspector to observe the rejected-login path must not have it silently reactivated by the next restart; a "repair" path is precisely the shape that turns dangerous if the guard ever fails, since the worst case of a guard bug becomes *resetting* an existing privileged account rather than adding one; and it keeps the contract identical to `IdentityRoleSeeder`'s. Accepted cost, documented in the README: repairing a broken development account means deleting the row, not restarting.

**Create-only means never *modified*, not never *inspected* — a distinction added during review.** `CreateAsync` and `AddToRoleAsync` are two operations with no transaction spanning them, so a fault or a process kill between them leaves an account with no role; every subsequent start then skips it as "already exists" and **succeeds**, leaving an account that logs in but is refused by every `[Authorize(Roles = ...)]` endpoint, over a startup log saying nothing is wrong. The fix is a **read-only** role-membership check on the already-exists path that logs a `Warning` naming the account, the expected role, and the remedy (delete the account). Reading is not mutating, so create-only is fully preserved; repairing automatically was rejected for the same reason a password reset was. The check is deliberately **not** applied to the two concurrent-creation paths, where another instance may simply not have reached its own `AddToRoleAsync` yet — there it would report a race in progress as a defect.

**Two accounts configured with the same address are rejected before anything is created — also added during review.** Left unchecked, create-only would create the first account, find the address taken for the second, leave it untouched exactly as designed, and log a benign-sounding message — silently producing one account holding only the first role. Validation names both colliding keys and compares addresses **case-insensitively**, matching Identity's upper-invariant `NormalizedEmail`: two addresses differing only in case are one account to `UserManager`, so an ordinal comparison would admit precisely the configuration the check exists to catch.

**Concurrency is handled exactly as D54/D55 handle roles**, because the hazard is identical in shape — `AspNetUsers` carries a unique index on `NormalizedUserName`, and check-then-create races under overlapped restarts. One fresh `IServiceScope` per account (so a failed `CreateAsync` cannot leave an entity tracked as `Added` and ride into the next account's `SaveChangesAsync` — the D55 bug verbatim), and both manifestations of the loss are tolerated: a graceful `IdentityResult.Failed` from Identity's own `UserValidator`, and a `DbUpdateException` from `SaveChangesAsync`. Per `CLAUDE.md` §14, the 10-instance concurrency test was re-run repeatedly, not trusted on one green.

**Two accounts, not one.** An Admin alone cannot exercise a single `S`-scoped path in `PermissionMatrix.md`, so the first thing anyone would do is hand-create an Inspector — the exact manual step this removes. Nothing further is provisioned: `Api.Tests`' deactivated, role-less and dual-role accounts exist because tests must *prove* edge behaviour, and every extra account is more privileged surface behind the same guard. Growth-on-demand (`CLAUDE.md` §4) applied to seed data. The **role is fixed in code per account, never read from configuration** — configuration choosing the role would turn a development convenience into a way to mint an arbitrary privileged account from a settings file.

**Consequences:** `RenoTrackApiFactory` sets `DevelopmentBootstrap:Enabled=false` **explicitly** rather than leaving it unconfigured. Its host is Development, which is exactly the environment where the API project's user secrets load — so a developer with bootstrap passwords set on their own machine would otherwise have accounts provisioned into the test database, and the suite would pass in CI's fresh clone while failing locally. Same reasoning as the JWT settings it already supplies explicitly. `RenoTrack.Api.csproj` gains a `UserSecretsId` (it had none, so `dotnet user-secrets` previously did nothing). `DatabaseInitializerTests` gains a regression pin asserting the initializer creates no users, so this responsibility cannot creep back.

---

## D65 — Public-Surface Rate Limiting: Fixed Window, 30/Minute per Client IP, `ForwardedHeaders` Deliberately Not Configured

**Context.** `Architecture.md` §12 requires "rate limiting / basic abuse protection on public endpoints (`/api/v1/public/...` and the contact form) to prevent scraping or brute-forcing token guesses", and `PROJECT_ROADMAP.md` assigns basic limiting of `/api/v1/public/*` to Phase 6. **A threat is documented; no limit, window, algorithm, partition key, queue behaviour or rejection shape is documented anywhere** — searched across all nine source documents. Every one of those is therefore a policy decision made here, not a requirement implemented.

**Decision.**

| Aspect | Choice |
|---|---|
| Partition key | **Client IP**, from the connection's `RemoteIpAddress` |
| Algorithm | **Fixed window** |
| Limit | **30 requests per 60 seconds** |
| Scope | **One shared policy** across all of `/api/v1/public/*`; GET and POST share the allowance |
| Queue | **None** — reject immediately |
| Rejection | **429 + RFC 7807 ProblemDetails**, with `Retry-After` |
| Application | Opt-in **named policy** via `[EnableRateLimiting]`, never a global limiter |

**Why per-IP and not the alternatives.** Partitioning **per token** was rejected outright: it does not address the documented threat at all, because every guessed token would open a fresh partition with a full allowance, so enumeration would be unlimited. A **global** limiter was rejected because one abusive client could then consume the entire allowance and deny service to every genuine customer. Per-IP is the only partition that makes token guessing expensive while leaving an unrelated customer unaffected.

**Why 30/minute.** A real customer opens one link and clicks one button; 30 requests in a minute is far beyond that and far below anything that makes enumerating a 256-bit secret worth attempting. The number is arbitrary within a wide band — that is precisely why it is recorded here and named in `PublicRateLimitOptions` rather than left as a literal in `Program.cs`.

**Why fixed window.** The requirement says "basic". A sliding window or token bucket would smooth the boundary burst a fixed window allows (up to 2× across a window edge), but nothing documents a need for that, and this project does not build for hypothetical load (`CLAUDE.md` §4 applied to middleware).

**`ForwardedHeaders` is deliberately NOT configured, and `X-Forwarded-For` is never read.** Correct configuration requires knowing which proxies are trusted, how many hops, and which networks — deployment facts not knowable in Phase 6. Guessing is worse than absence: a wrongly-trusted forwarded header lets any caller spoof a fresh partition per request and defeat the limiter completely, converting a security control into decoration. **Known and accepted consequence:** behind a reverse proxy, clients collapse into the proxy's address and share one bucket until trusted `ForwardedHeaders` is configured at deployment with real `KnownProxies`/`KnownNetworks`. Recorded as an operational prerequisite in `NEXT_STEPS.md`, not as a code gap.

**Compiled-in defaults, unlike `TokenLinkOptions`.** A token lifetime has no safe default — silently guessing "longer than intended" on a credential is dangerous, so absence must fail startup. A throttle's default *is* the policy, and a deployment expressing no opinion should get the policy rather than a startup failure. Configuration overrides it, which is also what lets tests exercise rejection without waiting out a real minute.

**Scope, stated precisely so §12 is not read as closed.** This covers `/api/v1/public/*` only. **`POST /api/v1/leads` — the contact form §12 names in the same sentence — remains unthrottled**, deferred by explicit decision since Phase 4 Slice 5 and still tracked in `NEXT_STEPS.md`. CORS likewise remains unconfigured. §12 is partially, not fully, satisfied.

**Consequences.** `PublicRateLimitOptions`/`PublicRateLimitPartition`/`RateLimitingRegistration` live in `RenoTrack.Api/RateLimiting/`. `UseRateLimiter()` sits after `UseRouting()` and after `RouteDiagnostics.Capture` — so a 429 on a token route is redacted exactly like every other response — and before `UseAuthentication()`, since the protected surface is anonymous and an abusive caller should not be able to make the server do authentication work either. Rejections go through `IProblemDetailsService`, so `CustomizeProblemDetails` adds `traceId` and the token-safe `instance`. Partitioning is proven by unit tests against real `HttpContext` instances, because `TestServer` supplies no `RemoteIpAddress`; the API tests state explicitly what they can and cannot prove rather than simulating the framework behaviour under test.

---

## D66 — Invoice Numbers Are Unique and Never Reused, But Not Gapless; Reserved as Late as Possible

**Phase 8, Slice 3.**

### The conflict, found while reconstructing the slice

`Architecture.md` §8 said invoice numbering "must never skip or reuse numbers". The mechanism this project actually has cannot deliver the first half of that. `NumberGeneratorService` reserves a number with a single `UPDATE … OUTPUT` statement that commits **independently** of the caller's unit of work — that independence is exactly what D52 chose, because EF Core cannot express atomic increment-and-return inside the caller's transaction. So if anything fails after the reservation and before the Invoice row commits, the number is consumed and never appears on any document: a gap.

§8 also attributed the requirement to **BR-5**. BR-5 is the mandatory §14 UStG *field list*; the numbering rule is **BR-9** ("An Invoice number, once issued, is never reused or reassigned — even if that Invoice is later Voided"). `StateMachine.md` §3.1 and §3.4 carried the same mis-citation and were corrected in Slice 1.

Read literally, **BR-9 requires uniqueness and non-reuse — not gaplessness.** The stricter claim existed only in §8's own prose.

### The decision

1. **Guarantee uniqueness and non-reuse.** Both hold absolutely: the sequence only ever increments, a voided Invoice keeps its row and number, and the unique index on `Invoices.InvoiceNumber` is the backstop. Proven by a 50-parallel-caller integration test on the invoice sequence specifically, not inherited from the Angebot one.
2. **Do not claim gaplessness.** `Architecture.md` §8 now states the real guarantee and names the accepted failure window.
3. **Reserve as late as practical.** `CreateInvoiceCommandHandler` takes the number only after every guard that can be evaluated beforehand has passed — the Project exists, the Project is not `Completed`, the originating Angebot exists, and the VAT allocation has been computed. Four Application tests assert `ReservationCount == 0` on each rejection path, so a future reordering that burns a number on an ordinary bad request fails visibly.

**Accepted failure window:** between the reservation statement committing and the Invoice's own `SaveChangesAsync` committing. In practice that is one insert. A gap can still occur if the database connection drops, the process dies, or the insert violates a constraint at that instant.

**No claim is made about German legal requirements.** The documents this project owns require non-reuse; whether the law additionally requires an unbroken sequence is not something this decision asserts in either direction. If it is confirmed as a requirement, it needs its own design — reserving at send time rather than creation, or a compensating reservation table — not a re-reading of this entry.

### Alternatives rejected

- **Reserve inside the caller's transaction.** D52 established that EF Core cannot express this atomically; achieving it would need raw SQL participating in an explicit transaction held open across the whole handler, taking a row lock on the sequence for the duration of unrelated work. It would narrow the window, not close it — a rollback still discards the number — while adding contention to every concurrent invoice creation.
- **Allocate the number after the commit and update the row.** Moves the gap into a worse place: an Invoice would briefly exist with no number, and a failure between the two writes leaves a permanently unnumbered legal document.
- **Detect and reuse gaps.** Directly forbidden by BR-9's "never reused or reassigned".
- **A gapless-at-read-time renumbering view.** Would make the number on a sent document differ from the number in the database — the one thing invoice numbering exists to prevent.
- **Leave §8's wording alone.** Rejected outright: a document asserting a guarantee the code does not provide is worse than no document, and this is a legally-adjacent claim.

## D67 — A Project's Completion Guard: Two Clauses, One Override, and a Reason That Lives Only in the Audit Log

**Date:** 2026-08-09 (Phase 8 Slice 6). **Status:** Accepted. **Supersedes nothing.**

### Context

`StateMachine.md` §5 assigns "a Project cannot silently become `Completed` with unpaid Invoices" to
`CompleteProjectCommand` by name, and SRS FR-8.6 grants an Admin override "with a reason". Building
it required answering three questions the documents either contradicted themselves on or never
asked.

**1. Which Invoice statuses block — contradicted three ways.** `StateMachine.md` §4.3's guard read
"All Invoices.Status == `Paid` (or `Void`)"; §3.4's invariant, four sections away in the *same
file*, read "while any of its Invoices are in `Sent` or `Overdue`"; `Sequence Diagram.md` §10's
`alt Any invoice not Paid` would have blocked on a `Void`, contradicting both. FR-8.6's "remain
unpaid" is ambiguous between all three.

**2. A Project with no Invoices at all — never asked.** "All Invoices are `Paid` or `Void`" is
vacuously true over an empty set, so the guard as written would let a Project that was never
invoiced close silently. FR-7.3's "once its final invoice has been paid" presupposes one exists.

**3. Where the override reason is stored — no column exists.** `ERD.md`'s `PROJECT` defines none.
§4.3 says the AuditLog entry records it.

### Decision

- **Blocking predicate:** a Project is blocked when it has **no Invoices at all**, **or** at least
  one Invoice is `Draft`, `Sent` or `Overdue`. `Paid` and `Void` never block. §4.3 wins over §3.4
  and over Sequence §10; both losing documents were **corrected**, and `StateMachine.md` §4.4 now
  records the reconciliation in full rather than leaving the winner to be inferred from the code.
- **The zero-Invoice clause is a new rule**, decided with the Product Owner, not a reading of an
  existing one. Such a Project is completable only through the override.
- **The override reaches the invoice precondition and nothing else.** `Project.Complete()`'s
  `Active`-only invariant lives inside the aggregate and no request field can reach it, so an
  `OnHold` or already-`Completed` Project is refused regardless of `forceOverride`.
- **Nothing is mutated until every precondition has passed, and the resulting error precedence is
  accepted.** The invoice predicate and the override rules are evaluated first; `Complete()` is
  called last. For a non-`Active` Project this means an invoice-derived refusal can be reported
  ahead of the Project's own state refusal — a blocking-Invoice 409 in one cell, and the 400
  "nothing to override" in another. **No combination of inputs completes a non-`Active` Project**;
  only the reported reason differs, and all eight cells are enumerated in tests.
- **An override with nothing to override is a 400**, thrown as FluentValidation's own
  `ValidationException` so both of the endpoint's 400s share one field-keyed body, and **no audit
  entry is written** for the refused attempt.
- **A reason without `forceOverride` is also a 400**, never silently dropped.
- **Every successful completion is audited** (`ProjectCompleted` against the Project); `details`
  carries the override reason and is `null` otherwise.
- **The AuditLog row is the reason's only storage.** No `Projects` column, no migration.

### Why

- **§4.3 over §3.4 because a `Draft` Invoice is money the company still intends to collect.**
  Closing a Project over one produces a bill nobody will ever chase, and the dashboard would show
  the Project settled while its own balance read still counted the draft toward `alreadyInvoiced`
  (Slice 3 excludes `Void` and nothing else). §3.4's narrower wording would have made those two
  screens disagree.
- **§4.3 over Sequence §10 because BR-9 makes `Void` a settled outcome, not an unpaid one.** A
  voided Invoice is explicitly excluded from remaining-balance math (§3.3); blocking on it would
  make voiding an Invoice permanently un-completable work.
- **The zero-Invoice clause exists because vacuous truth is not consent.** The likeliest way to
  reach it is forgetting to invoice at all, and a guard whose entire purpose is "do not close over
  unbilled work" should not be silent in exactly that case. It is not made impossible — the
  override is there, and it costs one typed sentence.
- **The 400 for an empty override protects the audit trail, which is the whole point of requiring a
  reason.** Accepting it would write "override: customer waived the final instalment" against a
  Project that was fully paid — a false justification, permanently, in the one record FR-8.6 exists
  to produce.
- **No `Projects.CompletionOverrideReason` column, deliberately, and this is the uncomfortable
  half of the decision.** `ERD.md` defines none, and §4.3 assigns the reason to the AuditLog — so
  following the documents means accepting **D50's best-effort semantics**: `AuditService` swallows
  its own failures, so a failed audit write loses the reason silently while the Project stays
  completed. This is close to the FR-6.3 rejection-reason problem, which was resolved *against*
  AuditLog storage — the difference is that no document assigned FR-6.3's reason anywhere, while a
  document assigns this one here. **Recorded as a known limitation in `NEXT_STEPS.md`, not solved
  by inventing schema.** Revisit trigger: any requirement that reads an override reason back, or
  any audit of completed Projects for compliance.

### Alternatives rejected

- **Following §3.4 (only `Sent`/`Overdue` block).** See above — it lets a Project close over an
  unsent bill and puts the completion screen at odds with the balance read.
- **Following Sequence §10 literally (`Void` blocks).** Contradicts BR-9 and §3.3, and makes a
  voided Invoice a permanent obstacle.
- **Letting a zero-Invoice Project complete normally.** Vacuous truth, in the one case the guard
  most needs to speak up.
- **Accepting a pointless override silently.** Puts a false reason in the permanent record.
- **A `Projects.CompletionOverrideReason` column + migration #9.** Durable, but it invents schema no
  document defines, on a table `ERD.md` specifies exactly. Recorded as the alternative to reach for
  if the D50 limitation ever bites.
- **Letting the override bypass the `Active` guard.** FR-8.6 is about Invoices; nothing suggests an
  override should reopen a closed Project or skip `Resume`.
- **Re-checking `Project.Status` in the handler before calling `Complete()`.** CLAUDE.md §6 forbids
  it — its only exception is ordering "for a non-Domain reason… never to duplicate a state check",
  and this would be exactly a duplicated state check.
- **A public `Project.EnsureCanComplete()` throwing precondition method**, so the state guard could
  run before the invoice predicate. §2 says "do not grow the Domain's public surface just to answer
  a question the aggregate's own mutator already answers by throwing" — and that sentence is
  general; the `IsEditable` parenthetical is an example, not the scope. Reading it as limited to
  *properties* in order to make this ordering implementable was considered and **rejected by the
  Product Owner**: a rule is not reinterpreted to fit an implementation. Note the codebase agrees
  independently — `ProjectTests.ExposesExactlyTheDocumentedTransitions` pins the aggregate's public
  mutating surface to `Complete`/`PutOnHold`/`Resume`, so such a method fails a Domain test.
- **Calling `Complete()` first as the state check, letting scope disposal discard the mutation when
  a later guard throws.** Implemented, then **rejected**: it uses a Domain state transition as a
  validation probe, and it makes correctness depend on the request-scoped `DbContext` never being
  committed between the mutation and the refusal — a property no guard enforces. (The comparable
  Phase 4 Slice 9 ordering is tolerated there because reordering would cost error quality on a
  double-submit; here a clean alternative existed.)
- **Amending §6 to permit a handler-level state check for guard precedence.** Strictly worse than
  amending §2: it puts a second copy of the `Active`-only rule in Application, which is the drift
  §6 exists to prevent.
- **`ArgumentException` for the empty-override 400.** Maps to 400 (D59) but produces a different
  body shape from the validator's own 400 on the same endpoint, for the same class of caller error.
- **A new Application exception type for it.** CLAUDE.md §17 adds one when a real scenario needs a
  *distinct* status; this one needs 400, which two existing types already produce.

## D68 — Email Transport Is SMTP via MailKit; OQ-3 Splits Into a Code Decision and a Deployment Decision

**Date:** 2026-08-09 (Phase 9 design review, before any implementation). **Status:** Accepted. **Supersedes nothing.**

### Context

SRS OQ-3 asked one question — "existing company mailbox via SMTP, or a transactional provider such as SendGrid/Postmark?" — and `PROJECT_ROADMAP.md` made it a hard prerequisite for Phase 9. It could not be answered as asked: **no company mailbox exists yet**, because the product is still being built, and the only address available belongs to the developer personally. Picking a provider to unblock development would have recorded a vendor choice on no evidence; using a personal address would have baked one person's mailbox into a product intended for a company.

The question turned out to contain two independent decisions with different owners and different deadlines.

### Decision

**OQ-3a — transport mechanism. Resolved: SMTP, via MailKit, behind the unchanged `IEmailSender`.** The dependency direction is Application → `IEmailSender` → Infrastructure → MailKit/SMTP. Application references no SMTP type, no MailKit type, no host and no credential; its package list stays FluentValidation + DI.Abstractions + Logging.Abstractions.

**OQ-3b — production mailbox and sender identity. Deferred to deployment, and blocking nothing.** SMTP host, port, security mode, username, password, sender address, sender display name, optional `Reply-To`, and the Admin notification recipients are per-deployment configuration. **No value is compiled in and none has a default**; an absent required value fails startup naming the exact key, matching `TokenLinkOptions`/`JwtOptions`. Secrets follow D64's precedent: `dotnet user-secrets` in Development (registered only in Development, so a credential cannot reach Production), environment variables in Production, never committed.

### Why

A company mailbox and a transactional provider's **SMTP relay** are the same implementation with different settings, so the vendor question moves out of code entirely. Only an API/SDK client would have made it sticky. That matters beyond convenience: the product is intended to be deployable for other companies later (each with its own mailbox), so a vendor recorded in code would be wrong for the second deployment and would have to be reopened.

Two further reasons specific to this codebase. First, **token secrecy**: `AngebotReadyNotification`/`InvoiceReadyNotification` carry the raw token that *is* the customer's credential, and this project has spent real effort keeping it out of logs and diagnostics (`CLAUDE.md` §22, `RouteDiagnostics`, `LoggingNoOpEmailSender`'s deliberate omission of the token). Routing every token through a third party's retained message store is a decision deserving an explicit processor agreement, not a library choice made in passing. Second, **testability**: MailKit's transport can be exercised over a real socket against an in-process listener, whereas an HTTP SDK would leave a boundary this project's no-mocking rule (`CLAUDE.md` §14) cannot exercise for real.

### Consequences

- Phase 9 can be built, tested and completed **without any real mailbox existing**, because no value is compiled in and non-production refuses to deliver by default.
- Deliverability, DNS/SPF/DKIM alignment, and any Microsoft 365 SMTP-AUTH/OAuth2 obstacle surface **at deployment, not during development**. This defers that risk rather than eliminating it, and is accepted knowingly.
- Switching to a transactional provider later is a configuration change, not a code change — which is exactly what `Architecture.md` §4's "swappable without touching business logic" claims and, until now, had not been tested by a real decision.

### Alternatives rejected

- **Answer OQ-3 as one question by choosing a provider now.** Would record a vendor decision on no evidence, and would be re-made per deployment anyway.
- **Choose an arbitrary company address to unblock development.** Invents a business fact; explicitly refused by the Product Owner.
- **Use the developer's personal address as a default.** Would place one person's mailbox into a product built for a company.
- **A provider HTTP API/SDK.** Its advantages — delivery telemetry, bounce webhooks, suppression lists — serve requirements no document states, at the cost of vendor lock-in in code and a third-party processor holding every token link.

---

## D69 — Notification Delivery State Is Persisted in One Infrastructure-Owned `NotificationDeliveries` Table, Written After the Business Commit

**Date:** 2026-08-09 (Phase 9 design review). **Status:** Accepted. **Supersedes nothing.**

### Context

Every one of the six `IEmailSender` call sites `await`s the sender **uncaught**, after `SaveChangesAsync` and after `auditService.LogAsync`. With the placeholder that is harmless — `LoggingNoOpEmailSender` cannot throw. With a real SMTP client it means a transport fault becomes **HTTP 500 on already-committed work**: the Angebot is sent, the token link exists, the audit row is written, and the caller is told the operation failed.

The Product Owner set two requirements beyond merely not failing: the failure must be **visible to an Admin**, and it must be **retryable**. That rules out logging alone, and for a concrete reason rather than a stylistic one — **two of the six senders are anonymous public endpoints** (`CreateLeadCommandHandler`, the website contact form; `RecordAngebotDecisionCommandHandler`, the customer's token-link decision). In those flows no Admin is present in the request, so a failure cannot be reported to the caller in any actionable way.

No existing durable surface can hold this. `AuditLog` is best-effort and swallows its own failures (D50), and `CLAUDE.md` §10 restricts audit to *business milestones* — a transport failure is not one.

### Decision

**The business operation and email delivery are separate concerns. A committed business operation is a success even when delivery fails**, on every flow including the anonymous ones. The API never converts one into the other.

**Delivery state is persisted in one Infrastructure-owned table, `NotificationDeliveries`**, with the lifecycle `Pending → Sending → Sent` or `Pending → Sending → Failed → (retry) → Sending → Sent`. The row is created **after** the business commit — *not* inside it.

The record must answer: which notification this is, which business object it belongs to, who the recipient was, its status, when it was created, when it was last attempted, when it was successfully sent, what the last failure was, and how many attempts have occurred. It must **not** store SMTP credentials, a rendered email body, or any customer/business data reloadable from the source aggregate.

**Ownership: Infrastructure, not Domain** — alongside `AuditLog` (D49), `NumberSequence` (D51) and `RefreshToken` (D60). No Domain `Notification` aggregate is created, and no notification state is added to an existing aggregate. The Domain stays unaware of email, SMTP, delivery attempts and retry state.

### Why

**Why persistence at all** — the requirement forces it. "An Admin can see the failure and retry it" is an in-product read and an in-product action; with two anonymous senders there is no caller to return it to, and no existing table may carry it.

**Why no payload is stored.** All six notifications are reconstructible from already-persisted state: Angebot-ready from `Angebot` + `TokenLink` (whose `Token` is stored raw, deliberately, because the public read looks it up), invoice-ready from `Invoice` + `Customer` + `TokenLink`, decision from `Angebot` + `Lead`, submitted-for-review from `Angebot`, new-lead from `Lead`, changes-requested from `Angebot` + `AngebotReviewComment`. The record therefore needs identity, not content — and storing no second copy of the token means this table adds no new class of credential exposure.

**Why Infrastructure-owned.** D49's test applied unchanged: no Domain aggregate has an invariant that references delivery state, no business rule branches on it, and no state transition depends on it. A `Notification` aggregate would put an operational concern inside the consistency boundary and would drag email semantics into a Domain that is deliberately transport-ignorant.

**Why written after the commit, not inside it.** Writing it inside the business transaction is the Outbox pattern (option C3 of the design review). That would change the transaction shape of six handlers and require a dispatcher to send — the first `IHostedService` in the codebase.

### Consequences

- **An accepted, documented crash window.** If the process dies between the business commit and the notification-row insert, the record is lost: the business operation stands, and nobody learns an email was owed. This is a deliberate trade-off at single-company scale, where email is a notification side effect rather than business evidence (`LoggingNoOpEmailSender`'s own doc comment makes the same distinction against BR-10). **Stated here rather than hidden.** It is the one thing an Outbox would fix, and the reason to revisit is a real incident, not principle.
- One new table and one migration (**#9**), whose exact columns are derived from this repository's conventions and reviewed before implementation.
- No message broker, no queue, no `BackgroundService`, no `IHostedService`, no dispatcher — none exists in `src/` today and none is added.

### Alternatives rejected

- **Direct send + catch-and-log only.** Satisfies "don't fail the business operation" and nothing else. A log line is not Admin-visible, and the two anonymous flows make that gap concrete rather than theoretical.
- **Outbox (row inside the business transaction).** Correct where a lost notification is a business failure; here it is not. Changes six handlers' transaction semantics and needs a dispatcher.
- **In-memory queue + background worker.** Would be the first hosted service in the codebase, and is *worse* than catch-and-log for durability — an in-memory queue loses everything on restart, invisibly. It solves latency, not the stated requirements.
- **Recording failures in `AuditLog`.** Forbidden twice over: D50 makes audit writes best-effort and swallowed, so business-visible data must never depend on them; and `CLAUDE.md` §10 reserves audit for business milestones.
- **Per-aggregate delivery columns** (e.g. `Angebote.NotificationFailed`). Six notification types would mean columns scattered across five tables, and would put an operational concern into Domain aggregates.

---

## D70 — Notification Retry Is Manual, Synchronous, and Retries Only the Notification

**Date:** 2026-08-09 (Phase 9 design review). **Status:** Accepted. **Supersedes nothing.**

### Decision

Retry is **manual only**, triggered by an Admin, executed **synchronously** within that Admin's API request. There is **no automatic retry, no background retry, no delay/backoff, and no maximum attempt count**.

A retry re-sends **only the notification**. It loads the persisted record, reconstructs the message from persisted business data, sends, and updates the status. **It never re-executes the underlying business operation** — retrying a decision notification must not re-record the decision; retrying an Angebot link must not re-send the Angebot as a business action.

### Why

The Admin is present and is the rate limiter, so backoff and attempt caps solve nothing a human clicking does not already solve. Automatic retry would need a scheduler this codebase deliberately does not have (D69). Reconstruction rather than replay is what makes "retry the notification, not the operation" structural rather than a matter of care: the retry path loads an aggregate and calls `IEmailSender`, and has no access to a command handler at all.

### Duplicate sends — explicitly acknowledged, not eliminated

- **Definite failure** (connection refused, authentication rejected): retry is safe.
- **Ambiguous failure** (e.g. an SMTP timeout after `DATA`): the message may already have been delivered, so a retry can produce a duplicate. **Accepted.** No message-ID deduplication or distributed idempotency infrastructure is introduced to eliminate this edge case.
- **Admin double-click**: prevented by the status transition `Failed → Sending → Sent`, not by any distributed mechanism. The exact concurrency mechanism is designed before implementation.

The harm profile is what makes this acceptable: every notification is **content-idempotent** — the same link, the same facts — so a duplicate is a second identical email, never a second business effect.

### Consequences

- No retention or archival policy is defined; notification rows remain until a real requirement exists. No 30/90-day deletion and no archival job is invented.
- A permanently-failing notification is retried by a human until it succeeds or the Admin stops. Nothing escalates it automatically.

---

## D71 — Admin Notification Recipients Are a Configured List, Deliberately Independent of the Identity Admin Role

**Date:** 2026-08-09 (Phase 9 design review). **Status:** Accepted. **Supersedes nothing.**

### Context

FR-9.2, FR-1.3, FR-6.5, SRS §2.2 and §2.3 all use the definite singular — "notify **the Admin**", "the Admin … owns the business relationship" — while `PermissionMatrix.md` opens with "There are two internal **roles** (Admin, Inspector)" and the Identity implementation places no limit on how many accounts hold the Admin role. **No document reconciles the two, and none states how a notification is addressed.** It was an open decision, not a settled rule to be inferred.

### Decision

Admin notifications go to a **configured list of company-level recipients** (e.g. `buero@firma.de`, `owner@firma.de`), supplied per deployment. Operational notifications are **not** sent to every Admin user's personal mailbox, and **no `IUserQueries` lookup is added for this purpose**.

The configured list is the **notification distribution policy**, deliberately independent of Dashboard authorization: who may *act* in the dashboard and who receives *operational mail* are different questions with different answers.

The **Inspector** recipient is unaffected and remains per-person — `AngebotChangesRequestedNotification` carries only `InspectorId`, so resolving it to an address needs a lookup regardless.

### Why

A single configured address satisfies FR-9.2's singular reading exactly; making it a **list** costs one line of validation and removes the most likely future change request ("also send to the owner"). Deriving recipients from the Admin role instead would invent a distribution policy from documentary silence, turn one notification into N sends and N notification rows, need a new interface method, and **fail open in the worst way — silently sending nothing when no active Admin exists.**

### Consequences

- Adding an Admin account does not subscribe that person to operational mail, and removing one does not unsubscribe them. The list is maintained as deployment configuration. **This is intended, and is the cost of keeping notification distribution independent of authorization.**
- The list is required configuration: absent or empty fails startup naming the key, since FR-9.2 would otherwise silently never fire.

---

## D72 — The Dashboard Is a Working Surface Built Around a Cockpit, Not a CRUD Skin Over the API

**Date:** 2026-08-15 (Phase 10). **Status:** Accepted. **Supersedes nothing.**

### Context

`PROJECT_ROADMAP.md`'s Phase 10 entry describes login, the Lead pipeline and the Inspection screens. `Architecture.md` §1 says something stronger: *"The dashboard is the primary deliverable."* A screen-per-endpoint dashboard satisfies the first sentence and not the second — it produces a competent table for every resource and no answer to "what should I do now", which is the question a Handwerksbetrieb's owner actually opens the application with.

### Decision

**`/cockpit` is the landing page**, not the Lead pipeline. It carries the headline figures, a queue of what is waiting on the signed-in user, the pipeline as a funnel, and the day's site visits. The Lead pipeline is one workspace among several, reached from the navigation like any other.

**Role changes priority, not product.** Verwaltung and Bauleitung see *the same screen with different content in the same slots*, never two dashboards. What differs is decided by `PermissionMatrix.md`, and it decides more than emphasis: §5 gives Bauleitung no Invoice permission, so their Cockpit **does not request** the money reads at all — a 403 avoided by not asking rather than handled after the fact.

**German is the primary language throughout** (with D79's runtime switch to English), because the users are a German company's office and site staff.

### Why

The commercial value SRS §1.1 claims — replacing a 3–4 hour manual Word/Excel job — is only visible if the Dashboard shows the state of the business and routes into the work. Every Cockpit tile and queue entry therefore navigates somewhere real, and an empty queue is omitted rather than rendered as a zero (D78).

### Consequences

- Two more read endpoints existed as permissions but not as routes before Phase 10 (D76), because a Cockpit needs cross-resource figures the per-Lead reads could not answer.
- The Lead pipeline lost its status as "the app", which is what makes room for Angebote, Rechnungen and Projekte to be first-class workspaces rather than sub-pages.

---

## D73 — The Access Token Lives in Memory; the Refresh Token Lives in `sessionStorage`; Exactly One Refresh Is Ever in Flight

**Date:** 2026-08-15 (Phase 10). **Status:** Accepted. **Supersedes nothing.**

### Context

D60 returns both tokens in the login response body, rotates refresh tokens on every use, and revokes the whole chain on reuse. Where the client keeps them was never decided, and there is deliberately no logout endpoint.

### Decision

- **The access token is held in memory only.** No script arriving later can read it back, and no restart resurrects it.
- **The refresh token is held in `sessionStorage`, never `localStorage`.** `localStorage` would leave a credential valid for `RefreshTokenDays` (default 7) readable by any injected script *and* surviving browser restarts — which would also make D60's client-side-only logout close to meaningless. `sessionStorage` dies with the tab.
- **Cookies were rejected for Phase 10**: they would change `AuthController`, add CSRF surface, and contradict D60's body-returned token. **No backend change was made for any of this.**
- **Concurrent 401s share one refresh** (`shareReplay({ refCount: false })`) and replay on success. **The refresh request is itself never retried** — presenting an already-revoked token *is* reuse, and reuse revokes the chain.

### Why

The shared in-flight refresh is not about protecting the server: `TokenService.RotateAsync` already treats a lost race as a race rather than as reuse. It exists so the losing 401 is not read by the user as "your session ended".

### Consequences

- Closing the tab ends the session. That is the intended trade, and it is what makes the absence of a logout endpoint acceptable.
- The role mapping (`Admin` → `admin`, anything else → `inspector`) **fails secure**, mirroring `LeadsController.RequestingInspectorId()`: the wider role is only ever reached by matching it explicitly.

---

## D74 — The Dashboard Calls Relative `/api/v1/...` Paths; the Port Gap Is a Development-Only Proxy

**Date:** 2026-08-15 (Phase 10). **Status:** Accepted. **Supersedes nothing.**

### Decision

Every call the Dashboard makes is a **relative path**. There is no configured API base URL, no environment file naming a host, and no build-time substitution. `proxy.conf.json` bridges `ng serve` (4200) and Kestrel (5294) **in development only**, and is not read by `ng build`.

### Why

`Architecture.md` §13 keeps same-origin hosting open — the Dashboard served by the API, or by a reverse proxy in front of it. Relative paths work unchanged under that arrangement, need no CORS configuration, and remove an entire class of "which environment am I pointed at" defect. A base-URL setting would have to be decided per deployment for a benefit no requirement asks for.

### Consequences

Cross-origin hosting would require a real decision (CORS policy, and where the origin is configured), rather than being reachable by editing a settings file. That is the intended cost.

---

## D75 — Angular Material Is the Component and Accessibility Foundation; Its Default Look Is Not Shipped

**Date:** 2026-08-15 (Phase 10). **Status:** Accepted. **Supersedes nothing.**

### Decision

`@angular/material` and `@angular/cdk` are dependencies and supply component behaviour and accessibility primitives (focus management, overlays, a11y utilities). **The visual layer is the project's own** — a token file (`styles/_tokens.scss`) and a base layer (`styles/_base.scss`) define the palette, the type ramp, the surfaces, the tables and the buttons, and Material's system tokens are pointed at ours so its components sit on our palette rather than introducing a second one.

**No second UI dependency is added without an explicit decision** — no chart library, no icon package, no component kit, no translation library, no date library. Where Phase 10 needed one of those it built the narrow thing it actually needed (the Cockpit's funnel and segmented bar; the typed i18n dictionary of D79).

### Why

A default Material dashboard looks like an admin template, and this is a commercial product for a company whose customers see its documents. Conversely, reimplementing focus trapping, overlays and keyboard semantics is exactly how an internal tool becomes unusable with a keyboard. Taking behaviour and refusing the look is the split that gets both.

### Consequences

Every new UI need is a build-or-adopt decision on the record, not an `npm install`. The one new-behaviour need in the second Phase 10 session (a modal) was met with the **native `<dialog>` element** plus `cdkTrapFocus` from the CDK already present — no new package.

---

## D76 — Phase 10's Backend Work Is Reads Only: New Query Endpoints Where a Documented Permission Had No Route, and No New Write Endpoint or Schema Change

**Date:** 2026-08-15 (Phase 10). **Status:** Accepted. **Supersedes nothing.**

### Context

Phases 4–9 built every command the workflow needs. Several **reads**, however, existed as permissions in `PermissionMatrix.md` with no endpoint to serve them: there was no cross-Lead Angebot list, no Invoice list at all (the only Invoice read in the system was the anonymous token-link page), no Project list, no Inspection schedule or single-Inspection read, and no way to list staff for an Inspector picker.

### Decision

Phase 10 adds **queries only**. Every screen is built on commands that already existed, and where a screen needed data no endpoint served, the gap was closed with a read that a documented permission already implied — never with a new write, never with a new column, and never with a migration. **The migration count is unchanged at nine.**

`IUserDirectoryQueries` is **Infrastructure-owned end to end**, applying D77's rule.

### Why

A UI phase that quietly grows the write surface is a UI phase that has stopped being reviewable against the documents. Holding the line at reads means every mutation the Dashboard performs is one whose rules were already agreed, tested and audited — and it is what makes "authorization is enforced by the backend, not by Angular" true rather than aspirational.

### Consequences

- Two capabilities the Dashboard could plausibly want do **not** exist and were not invented: a per-Lead Inspection list (so a new Angebot is created with `inspectionId: null` — D84) and an audit-log read (so no Activity Timeline is rendered — D85).
- `GET /api/v1/invoices/{id}` still does not exist. No document defines it, and the list plus the Project detail read cover every screen built.

---

## D77 — An Identity-Backed Read Is Infrastructure-Owned End to End, Like `INotificationDeliveryQueries`

**Date:** 2026-08-15 (Phase 10). **Status:** Accepted. **Extends D60's exception; applies D69's precedent.**

### Decision

`IUserDirectoryQueries` — the staff list behind the Inspector picker — lives in `RenoTrack.Infrastructure.Identity`, interface, DTO and implementation, and its controller consumes it directly rather than through the CQRS pipeline.

### Why

It is D60's own test applied a third time: no aggregate, no Domain invariant, no state transition, no audit milestone. The data lives in `AspNetUsers`, which is Identity's table and not part of this project's Domain at all. An Application-side query would exist purely so a layer with no business rules about user accounts could appear to own them.

**Do not "fix" this asymmetry with the other `*Queries` interfaces** — those return Domain-derived DTOs and correctly live in Application.

### Consequences

Because the reflection-driven registration safety net in `DependencyInjectionTests` only discovers types in the Application assembly, this registration is pinned by its own explicit resolution test — exactly as D69's is.

---

## D78 — The Cockpit Reports Exact Counts and Omits Empty Queues; It Never Computes a Figure the API Can Answer

**Date:** 2026-08-15 (Phase 10). **Status:** Accepted. **Supersedes nothing.**

### Decision

- **Every per-status count is a `pageSize=1` request read from `totalCount`**, never a client-side bucketing of a fetched page. A page-bucketed count is silently wrong past page one, and a cockpit's whole value is that its numbers are trustworthy.
- **An empty queue is not rendered as a zero.** A cockpit lists work; "0 overdue invoices" is the absence of work, not work.
- **No figure is invented.** The funnel attaches money only to the stage the API can actually attribute it to; the Angebote workspace labels its own sum as *this page's* value rather than presenting it as company quote volume; and the Angebot document reads its totals and VAT breakdown from the server rather than summing rows in the browser (BR-11's rounding is the Domain's).

### Why

Every one of these is the same rule seen three times: a number on a management screen is a claim, and a claim that is *nearly* right is worse than an absent one, because it will be acted on.

---

## D79 — Runtime Bilingual UI via a Typed Dictionary; German Is Primary and URLs Are Never Translated

**Date:** 2026-08-15 (Phase 10). **Status:** Accepted. **Supersedes nothing.**

### Decision

- **A typed dictionary (`de.ts` / `en.ts`), not Angular's `$localize`.** `$localize` compiles one bundle per locale and cannot switch at runtime, which is exactly what a `DE | EN` toggle in the header needs. A translation library would be a second UI dependency, which D75 forbids without an explicit decision.
- **German is the source of truth.** `Strings` is *derived* from the German dictionary, and `en.ts` is annotated with it — so **a German key with no English translation is a compile error**, not an English word appearing in a German UI.
- **URLs are never translated.** Route segments are German (`/angebote`, `/rechnungen`, `/besichtigungen`) in both languages: a URL is an address, not a string a user reads.
- **Date and time *patterns* live in the dictionary, not only the locale.** German writes `04.08.2026`, English `4 Aug 2026`; passing the active locale to a pipe translates the words but not the order or the separators.
- **Money is never in the dictionary.** The currency is always EUR and only its formatting changes with the language. The value is the same value.
- **A backend `ProblemDetails` `detail` is never rendered.** Server messages are English and phrased for an API caller; the Dashboard maps the *status code* (or a validation `errors` field key) onto its own wording.

### Consequences

A spec asserts that no English value is byte-identical to its German counterpart except on an explicit allowlist (language codes, format patterns, words German borrowed from English, and "Pos."), which is what catches a key copied across without being translated.

---

## D80 — The Angebot Builder and the Admin Review Are One Route; Capability Is Derived, Not Duplicated

**Date:** 2026-08-16 (Phase 10, commercial workflows). **Status:** Accepted. **Supersedes nothing.**

### Context

Wireframe D1 is the Inspector's builder; D3 is the Admin's review screen. D3 describes itself as *"the same read view as D1, but read-only for Admin"*.

### Decision

**One route, `/angebote/:id`, and one component.** What differs between the two wireframes is *capability*, and capability is a pure function of role and status in `angebot-capabilities.ts`, derived directly from `PermissionMatrix.md` §3–§4 and `StateMachine.md` §2.4.

### Why

Two components would mean two renderings of the same commercial document, each free to disagree with the other about what a subtotal is. Extracting the permission table instead makes it **exhaustively testable over every status** — which is where a permission rule actually goes wrong, and which a template scattered with `@if (role === …)` cannot be.

### Consequences

- `canEdit` is true only for Inspector in `Draft`/`ChangesRequested`; Admin is `R` on a draft and never edits one, so a change goes through Request Changes. **Superseded by D115:** `canEdit` and `canSubmitForReview` are now true for Inspector *and* Admin in the two editable states, and an Admin in `InReview` gets `canReturnForCorrection`. The one-route, derived-capability design of this decision is unchanged.
- `canSubmitForReview` is true only in `Draft`, because a `ChangesRequested` quote returns to `Draft` **by being edited** (`Angebot.EnsureEditable()`), and no reopen endpoint exists. The screen therefore *explains* that state rather than offering a disabled button (`awaitingRework`).
- This is presentation only. Deleting the file would make the screen ruder, not less secure.

---

## D81 — Every Angebot Mutation Re-Reads the Document; Command Responses Are Not Merged Into Client State

**Date:** 2026-08-16 (Phase 10, commercial workflows). **Status:** Accepted. **Supersedes nothing.**

### Decision

After any successful mutation the screen **re-reads `GET /api/v1/angebote/{id}`** and replaces its state wholesale. The response bodies — `AngebotDto`, `SectionDto`, `AddAngebotItemResult`, `AngebotSummaryDto` — are used only to know the call succeeded.

### Why

Those four shapes are all different, deliberately (CLAUDE.md §7), and **none carries the whole tree plus the VAT breakdown**. Merging partial shapes is how a screen begins to disagree with the server about what a document contains — and here the disagreement would be about money. Sequence Diagram §4 prescribes the same thing in its own words: totals are "recalculated on every change" by calling the API.

### Consequences

One extra round trip per edit, on a document a single user is building. That is the cheapest possible price for the totals on screen always being the totals in the database.

---

## D82 — The Invoice Write Workflow Lives on the Project Screen; the Invoice List Links to It

**Date:** 2026-08-16 (Phase 10, commercial workflows). **Status:** Accepted. **Supersedes nothing.**

### Context

Invoice creation is `POST /api/v1/projects/{projectId}/invoices` — Project-scoped. Send, mark-paid and void are id-scoped and could technically be driven from anywhere.

### Decision

**All four Invoice actions live on the Project detail screen** (Wireframes E1–E3). The Rechnungen workspace stays a receivables view and links each row to its Project.

### Why

BR-3's *remaining balance* — the one figure that tells an Admin what to invoice next — exists only in a Project's context. Creating an invoice from a flat list would mean choosing a Project first, with no balance in sight. And putting the three id-scoped actions in both places would be two implementations of one workflow, free to drift; the requirement was explicit that competing implementations are not wanted.

### Consequences

- The invoice list gains a link column rather than an action column.
- The Invoice action rules are extracted to `invoice-capabilities.ts` and tested exhaustively over every status, exactly as D80's are — including the assertion that Bauleitung, who may *read* a Project's invoices (§5 `R`), gets no action in any state.

---

## D83 — Actions With a Consequence Outside the Screen Are Confirmed; the Completion Override Is Offered Only After a Real Refusal

**Date:** 2026-08-16 (Phase 10, commercial workflows). **Status:** Accepted. **Supersedes nothing.**

### Decision

- **Submit for review, approve, send an Angebot, convert to a Project, send an Invoice, mark it paid, void it, and complete a Project each open a confirmation** naming what will happen. Adding a section or a line item does not — it is reversible from the same screen.
- **Every completed write raises a notice.** A screen that merely re-renders with different data tells the user that something is different, not that *their action happened*.
- **Project completion tries the ordinary call first.** The override dialog (FR-8.6's reason) opens **only** after the server has actually answered 409.

### Why

The confirmations track a real distinction: each confirmed action either emails a customer, burns a number, or moves a document out of its author's hands. The override rule is stricter than it looks — the API rejects `forceOverride` when nothing is blocking, precisely so a false justification cannot enter the audit trail (D67), so offering the override speculatively would be offering a 400.

---

## D84 — A New Angebot Is Created With `inspectionId: null`, Because No Per-Lead Inspection Read Exists and None Was Invented

**Date:** 2026-08-16 (Phase 10, commercial workflows). **Status:** Accepted. **Consistent with D76.**

### Context

`CreateAngebotRequest.InspectionId` is optional in both the request and the aggregate. The only Inspection reads are a **date-window** schedule and a single-Inspection read by id — neither answers "which Inspection belongs to this Lead".

### Decision

The Dashboard sends `inspectionId: null` when an Inspector starts a quote from a Lead.

### Why

The two alternatives were both worse than an honest null. Scanning a date window and guessing would attach the wrong site visit as readily as the right one, on a field whose entire purpose is traceability. Adding `GET /api/v1/leads/{id}/inspections` would be a new endpoint no document defines, in a phase that deliberately added no capability beyond serving a documented permission (D76).

### Consequences

`Angebot.InspectionId` is null for quotes created through the Dashboard. **Revisit trigger:** if the Inspection link is ever needed on a screen or a document, add the read endpoint deliberately and populate it — do not infer it.

---

## D85 — The Lead Detail Screen Renders No Activity Timeline

**Date:** 2026-08-16 (Phase 10, commercial workflows). **Status:** Accepted. **Consistent with D76.**

### Decision

Wireframe C1's "Activity Timeline (audit trail)" is **not** rendered. The Lead detail shows contact details, notes, and the real Angebot history for that Lead.

### Why

No audit-log read endpoint exists. `PermissionMatrix.md` §8 assigns the Audit Log to Admin and `PROJECT_ROADMAP.md` puts that screen in Phase 15. Rendering the section would require either inventing a read endpoint (D76) or assembling a plausible-looking history from the Lead's own fields — a fabricated audit trail, which is worse than an absent one on the one surface whose purpose is to be believed.

### Consequences

The gap is recorded here and in `NEXT_STEPS.md` rather than papered over. C1 is served in part, and the part that is missing is missing for a stated reason.

---

## D86 — Manual Lead Entry Is Its Own Admin-Only Route, and Its Source Is a Narrower Type Rather Than a Validated Field

**Date:** 2026-08-16 (Phase 10, operational completion). **Status:** Accepted. **Amends the depiction in Sequence Diagram §2.**

### Context

`PermissionMatrix.md` §1 grants "Create Lead manually (phone/email)" to Admin as `F`, and SRS FR-2.1 names the fields. `CreateLeadCommand` was built for both paths from the start — it carries `Source` and a nullable `CreatedByUserId`, and `CreateLeadRequest`'s own remarks anticipated the manual endpoint "when that endpoint is built". Only the API surface was missing.

**Sequence Diagram §2 depicts manual entry posting to `POST /api/v1/leads` under `[Authorize(Roles="Admin")]`.** That is not implementable: the same route and verb is the anonymous website contact form, and one action cannot be both `[AllowAnonymous]` and Admin-only.

### Decision

1. Manual entry is **`POST /api/v1/leads/manual`**, Admin-only. The anonymous contact form keeps `POST /api/v1/leads` unchanged.
2. Its request carries **`ManualLeadSource`**, an API-layer enum with exactly two members, `Phone` and `Email`.

### Why

**On the route split.** Serving both from one action would mean an `[AllowAnonymous]` action branching on `User.Identity.IsAuthenticated` to decide whether to trust a body-supplied `Source`. That puts a decision in a controller (CLAUDE.md §22), on precisely the field D61 identifies as a security boundary, behind the fail-closed default D57 exists to protect. A separate route keeps the anonymous surface exactly as small as it was.

**On the narrower enum.** `Source` gates the FR-9.2 Admin notification: `CreateLeadCommandHandler` sends it only when `Source == Website`. A manually-entered Lead must never be able to claim it arrived through a form nobody filled in. Expressing that as a type rather than a validator rule means no rule can be forgotten, no controller `if` is needed, and an invalid value fails at model binding as a 400 — CLAUDE.md §2's "structurally impossible to construct in an invalid state", applied at the API boundary.

### Consequences

`Sequence Diagram.md` §2 and `Architecture.md` §5.2 are corrected to name the real route. No notification is sent on this path, deliberately: an Admin typing a Lead in is already at the keyboard.

---

## D87 — `Lead.UpdateContactDetails` Covers Four Fields and Deliberately Excludes `Notes`

**Date:** 2026-08-16 (Phase 10, operational completion). **Status:** Accepted. The notes got their own permission in **D143**; the four fields here are unchanged.

### Context

`PermissionMatrix.md` §1 grants "Edit Lead contact details" as Admin `F` / Inspector `S`, with the example of an Inspector correcting a wrong phone number found on-site. No Domain method and no endpoint existed. SRS defines no FR for editing a Lead at all, so §1 is the sole authority.

### Decision

`Lead.UpdateContactDetails(name, phone, email, address)` — four fields, replaced wholesale by a `PUT`. **`Notes` is not editable.** No `LeadStatus` guard applies.

### Why

§1 grants editing of *contact details*, and FR-2.1 lists `notes` separately from name/phone/email/address. Including it would widen a documented permission by assumption rather than evidence — the same discipline CLAUDE.md §2 applies to child-entity update methods, and the discipline whose absence caused the `AngebotItem.Remove` mistake recorded in that section.

No status guard, for the same reason `Lead.AssignInspector` has none: this is clerical correction, not a lifecycle transition. StateMachine.md defines no event for it and §1 places no timing restriction, so refusing it in a terminal state would invent a rule. A wrong phone number is worth fixing on a `Won` Lead too — the `Customer` record copied at conversion is unaffected either way.

### Consequences

Lead `Notes` remain writable only at creation. Recorded in `NEXT_STEPS.md` as a known gap rather than quietly closed. `PUT` semantics mean an omitted address clears it, which the screen states.

---

## D88 — Two Id Parameters Where a Command Is Both Scoped and Audited

**Date:** 2026-08-16 (Phase 10, operational completion). **Status:** Accepted. **Refines D61.**

### Context

`UpdateLeadContactDetailsCommand` is the first command whose permission is split `F`/`S` *and* which writes an audit entry. The established scoping shape (`GetLeadByIdQuery.RequestingInspectorId`) uses `null` to mean "Admin, unrestricted".

### Decision

Such a command carries **both** `RequestingInspectorId` (nullable — the scope) and `PerformedByUserId` (non-null — the actor).

### Why

They answer different questions and collapsing them breaks one. The scoping value's `null` is load-bearing: it is how Admin's `F` access is expressed, so it cannot also carry the Admin's identity. Deriving the audit actor from it would leave every Admin-made correction attributed to nobody — a silent hole in the trail, on exactly the surface Wireframe C1 exists to render. Both still come from the JWT and neither is accepted from the body, so D61 is unchanged; this only says which of the two a given parameter is.

---

## D89 — Reassignment Is Guarded by BR-10 on an Inspection and Unguarded on a Lead

**Date:** 2026-08-16 (Phase 10, operational completion). **Status:** Accepted.

### Context

`PermissionMatrix.md` §1 and §2 grant an Admin reassignment of a Lead and of an Inspection respectively. `Lead.AssignInspector` already existed, unguarded and unreachable; `Inspection` had no equivalent.

### Decision

`Inspection.Reassign(inspectorId)` is guarded by `EnsureNotCompleted` (BR-10). `Lead.AssignInspector` stays unguarded. Reassigning an Inspection also re-applies BR-13, moving the Lead's `AssignedInspectorId` in the same `SaveChangesAsync`.

### Why

The asymmetry is real, not an inconsistency. A Lead is an open-ended pipeline record that stays administratively editable for its whole life. A completed Inspection is explicitly immutable *evidence of who was on site and what they found* — rewriting the Inspector on a finished visit would falsify that record, which is the same reasoning that already stops notes and photos changing after completion.

BR-13 must follow the visit or the Lead keeps pointing at a colleague who is no longer going. That is not merely stale data: §1's pipeline is filtered server-side, so the outgoing Inspector would keep seeing the Lead while the incoming one could not.

---

## D90 — Project Hold and Resume Are Two Named Endpoints With No Reason Field

**Date:** 2026-08-16 (Phase 10, operational completion). **Status:** Accepted.

### Context

`PermissionMatrix.md` §5 grants "Put Project On Hold / Resume" to Admin. `Project.PutOnHold()`/`Resume()` existed with correct guards and were unreachable through the API. StateMachine.md §4.3's row notes "Reason optional/free text".

### Decision

`POST /api/v1/projects/{id}/hold` and `POST /api/v1/projects/{id}/resume`, Admin-only, **no request body**, audited as `ProjectPutOnHold`/`ProjectResumed`.

### Why

**Two named endpoints, not one status setter.** BR-7's reasoning for Leads applies here: this codebase names every transition, and Architecture.md §5.2 records the removal of `PATCH /leads/{id}/status` for exactly this reason. A status-setting endpoint would be the free-standing status edit the project has already refused once.

**No reason field**, despite §4.3's note. `ERD.md`'s `PROJECT` defines no column for one, and `Project.PutOnHold()` accepts none. Taking a reason would either discard it silently or force it into `AuditLog.details` as its only home — and D50 makes audit writes best-effort and swallowed, so that is not storage a caller can rely on. `CompleteProjectCommand`'s override reason lives there only because FR-8.6 makes it mandatory; nothing makes this one mandatory, so no storage is invented for it.

### Consequences

Pausing does not disturb invoicing: StateMachine §5 permits an Invoice against an `Active` *or* `OnHold` Project, and an API test pins it. A paused Project cannot be completed (§4.2 draws no such edge), which the screen explains rather than showing a disabled control.

---

## D91 — No Customers Workspace, and No Read Endpoint Invented for One

**Date:** 2026-08-16 (Phase 10, operational completion). **Status:** Accepted. **Consistent with D76.**

### Context

`Customer` is a real aggregate, created at Project conversion. A Customers workspace was considered as part of the operational scope.

### Decision

No Customers workspace and no `GET /api/v1/customers`. Customer identity surfaces where it is acted on — on the Project detail, the Invoice list, and the originating Lead.

### Why

`PermissionMatrix.md` has **no Customers section at all**, and SRS names no functional requirement for managing one — §3.7's only customer operation is FR-7.1's carry-over at conversion. The aggregate has **zero commands**: nothing in the system edits, retires or otherwise acts on a Customer after creation. A workspace would therefore be a read-only list existing because an entity exists, which is precisely what a workspace must not be, and it would require a new endpoint justified by nothing but its own screen.

### Consequences

Recorded so the absence reads as a decision rather than an oversight. **Revisit trigger:** the first documented requirement that lets someone *act* on a Customer.

> **Amended by D112 (Phase 14 Slice 2b).** The revisit trigger fired: BR-5 requires the customer's address on every invoice, and a Customer converted from a website Lead has none. The aggregate gains exactly one command — an Admin's correction of `Customer.Address` — and one Admin-only single-Customer read for the panel that performs it. **Everything else here stands:** no Customers workspace, no `GET /api/v1/customers` list, no search, and no correction of name, email or phone.

---

## D92 — BR-10's Immutability Keeps a Named Escape Hatch: `Inspection.Reopen`

**Date:** 2026-08-16 (Phase 10, QA round 2). **Status:** Accepted. **Implements BR-10's own stated remedy; does not weaken it.**

### Context

QA found a completed site visit was a dead end: a typo in the notes, or a photo taken after the Inspector tapped "complete", could never be corrected. The screen said so plainly and that was the end of it.

The obvious reading is that BR-10 is too strict. It is not. Its changelog records it as **requested by the Product Owner** during Phase 1, and its rationale is real: a completed Inspection is the evidentiary basis the Angebot is built from (FR-3.4), so silent edits would blur exactly what evidence a quote rests on.

**BR-10's own text already names the way out:** "Any future need to change a completed Inspection's record requires a distinct, explicit action (e.g. a 'reopen' use case), not implicit editing."

### Decision

`Inspection.Reopen()` clears `CompletedAt`, and `POST /api/v1/inspections/{id}/reopen` exposes it to the **assigned Inspector only**. `AddPhoto`, `UpdateNotes` and `Reassign` still refuse outright while the visit is complete — nothing about the lock changed. Reopening is audited as `InspectionReopened`.

### Why this shape

**Inspector, not Admin.** `PermissionMatrix.md` §2 marks photos, notes and completion Inspector `S` / Admin `—`, deliberately, so the evidence chain-of-custody points at whoever was on site. The action that *re-enables* those edits belongs to the same person.

**The Lead does not rewind.** It stays at `InspectionDone`: the visit did happen, and any Angebot already built on it remains valid. Reopening corrects evidence; it does not reverse the pipeline.

**The completion is not erased.** Clearing `CompletedAt` is what unlocks the aggregate, but the audit trail is what preserves the history — it reads `InspectionDone → InspectionReopened → InspectionDone`. The field is the lock; the log is the record.

### Consequences

`BusinessRules.md` BR-10 now records that the anticipated action exists. A visit can be completed, corrected and completed again — which is what made D93 necessary.

---

## D93 — Completing a Reopened Visit Must Not Re-Drive the Lead Transition

**Date:** 2026-08-23 (Phase 10, browser QA). **Status:** Accepted. **Fixes a defect introduced by D92.**

### Context

D92 made a completed visit reopenable. Browser QA then found it could not be **closed again**: `POST /inspections/{id}/complete` returned 409 on the second attempt, leaving the visit permanently open and defeating the entire point of reopening.

`CompleteInspectionCommandHandler` drove `Lead.MarkInspectionDone()` unconditionally, and that transition runs only from `InspectionScheduled`. After the first completion the Lead has already moved, so the second call threw.

**Every test suite passed throughout.** The Domain test exercises the aggregate alone, which is perfectly happy to complete twice. The defect lived in the cross-aggregate step, which no unit test touched and no API test covered.

### Decision

The Lead transition fires only when the Lead has **not already moved past the visit**, expressed as an explicit status set: `InspectionDone`, `AngebotInProgress`, `AngebotSent`, `Won`, `Lost`.

### Why this shape

**An explicit set, not an ordinal comparison.** `Lost` sits last in `LeadStatus` but is a terminal branch, not a later stage — "greater than `InspectionScheduled`" would be true for the wrong reason.

**A Lead that has *not* reached the visit is deliberately absent from the set**, so `MarkInspectionDone()` still runs and still throws for it. That combination means the Inspection and its Lead genuinely disagree, which BR-13 makes unreachable in production and which should fail loudly rather than be skipped. An existing test pins exactly that case.

**This is CLAUDE.md §6's sanctioned "an `if` that decides which side effect to trigger", not a duplicated guard.** `Inspection.Complete()` still runs unconditionally and still refuses a second completion on its own; what is conditional is the *Lead* transition, a pipeline milestone that happens once.

### Consequences

Verified in the browser with the Lead at `Won` — well past the visit — where complete, reopen and complete again all succeed and the Lead does not move. Three Application-layer tests pin it, which is the layer the bug was actually in.

---

## D94 — `SubmitForReview` Accepts `ChangesRequested` as Well as `Draft`

**Date:** 2026-08-16 (Phase 10, QA round 1). **Status:** Accepted. **Amends StateMachine.md §2.3.**

### Context

`StateMachine.md` §2.3 routed a returned quote back to `Draft` only as an implicit side effect of editing it — "Inspector edits items — no explicit state event" — and `SubmitForReview` guarded on `Draft` alone.

That left a dead end QA hit immediately: an Inspector who read the Admin's comment and concluded **nothing needed changing** had no way to send the quote back. The UI offered no Submit button and the aggregate would have refused one. The only workaround was to add and delete a section purely to trip `EnsureEditable()` — a state change made solely to satisfy a guard.

### Decision

`Angebot.SubmitForReview()` accepts `Draft` **or** `ChangesRequested`. `StateMachine.md` §2.3 gains the `ChangesRequested → InReview` row.

### Why

Nothing is weakened. The "at least one section with at least one item" guard still applies, and §2.4 already treats `ChangesRequested` as an editable state — so a caller who may edit may equally resubmit. The rejected alternative, a separate reopen event on Angebot, would add a transition the documents do not define in order to reach a state the Inspector is already in.

### Consequences

The exhaustive state-machine test now pins a transition with **two** legal source states, which is why its helper takes a set rather than a single status. `angebot-capabilities.ts` mirrors it, so the screen and the aggregate still agree.

---

## D95 — `CatalogItems.CreatedFromAngebotItemId` Is `SetNull`, Not `Restrict`

**Date:** 2026-08-16 (Phase 10, QA round 1). **Status:** Accepted. **Migration #10 `RelaxCatalogItemOriginFkToSetNull`.**

### Context

Removing a draft line that had been contributed to the Catalog (FR-4.10) failed with a `DbUpdateException` on `FK_CatalogItems_AngebotItems_CreatedFromAngebotItemId`, surfacing to the user as an unmapped **500**.

That contradicted CLAUDE.md §2, which states plainly that sections and items in a `Draft`/`ChangesRequested` Angebot are unsent working material and may be removed — the edit-lock is what separates them from records.

### Decision

The relationship is `DeleteBehavior.SetNull`. The line is removed, the Catalog entry survives, and its `CreatedFromAngebotItemId` becomes `NULL`.

### Why

`CreatedFromAngebotItemId` is a **provenance trace** (BR-8) and nothing branches on it, so it must never be able to veto an unrelated operation. BR-12 keeps the *Catalog entry* alive; it says nothing about the draft line that entry was copied from, which BR-8's copy-on-create semantics make independent the instant it exists. A `NULL` is the honest record of an entry whose origin no longer exists.

**Cascade was never a candidate** — it would delete a shared library entry as collateral damage of a draft edit (BR-12). **Restrict's only other alternative** was refusing the removal, which invents a rule no document states.

### Consequences

Four LocalDB integration tests pin it against the real constraint, including that the surviving entry keeps its title and is not retired. This is the only schema change in Phase 10; the migration count moves from nine to **ten**.

---

## D96 — `TokenLinks.UsedAt` Is an Optimistic-Concurrency Token, and `UnitOfWork` Translates the Loss

**Date:** 2026-09-04 (Phase 11, Slice 1). **Status:** Accepted. **Migration #11 `AddTokenLinkConcurrencyToken` (empty `Up`/`Down` — snapshot only).**

> **Superseded in part.** "`Angebot` and `Lead` need no tokens of their own" held while the token link was the only contended path. D115 gave `Angebot` a token, and **D120 gave `Lead` one**. The decision on `TokenLinks.UsedAt` stands unchanged.

### Context

BR-4 says a token link is single-use for decisions, and `TokenLink.MarkUsed()` enforces it — but only against the state that one `DbContext` happens to have loaded. `RecordAngebotDecisionCommandHandler` reads the link, checks `UsedAt`, mutates three aggregates and commits them in one `SaveChangesAsync`. Nothing made that read-then-write atomic across requests.

So two simultaneous decisions on the same link — a customer double-clicking, or answering from two tabs — both read `UsedAt` as null, both passed the in-memory guard, and **both committed**. `TokenLinks` had no concurrency token; only `RefreshToken.RevokedAt` did.

The visible damage was not merely a duplicate: `Angebot` and `Lead` carry no concurrency token either, and the two transactions wrote them independently. An Approve racing a Reject could therefore leave `Angebot = CustomerApproved` with `Lead = Lost` — the one pair of rows StateMachine.md §5 exists to keep in agreement — plus two audit rows and two Admin notification emails for a decision the customer made once.

This was found by reading the code during the Phase 11 assessment, not by a failing test. Every existing test drove the decision endpoint sequentially, where `MarkUsed()`'s guard is sufficient.

### Decision

**`TokenLinks.UsedAt` is an EF Core optimistic-concurrency token.** The decision `UPDATE` becomes `UPDATE TokenLinks SET UsedAt = @now WHERE Id = @id AND UsedAt IS NULL`. The loser matches no row, EF Core throws `DbUpdateConcurrencyException`, and **its entire batch rolls back** — so the `Angebot` and `Lead` writes it had queued never land either.

**`UnitOfWork.SaveChangesAsync` catches `DbUpdateConcurrencyException` and rethrows `ConflictException`**, which the API already maps to 409. `ConflictException` gained an inner-exception overload so the real cause survives for D59's Warning-with-stack-trace logging.

### Why this shape

**A token on one column protects all three aggregates**, because EF Core wraps the batch in a transaction — so `Angebot` and `Lead` need no tokens of their own, and none was added. The token link is the gate for this path; nothing else can reach those two transitions (StateMachine.md §5).

**`UsedAt` is the natural token because it is the only column anything ever mutates on this table** — `MarkUsed()` is the aggregate's one mutator. There is no cost anywhere else, and no `rowversion` column, and therefore **no schema change**: a non-`rowversion` concurrency token is client-side `WHERE`-clause behaviour. This is exactly the shape `RefreshToken.RevokedAt` already uses (D60).

**The translation had to live in `UnitOfWork`, not in the handler.** `DbUpdateConcurrencyException` is an EF Core type and `RenoTrack.Application` references FluentValidation and two Microsoft.Extensions abstractions packages and nothing else (CLAUDE.md §22) — a handler cannot name the type it would need to catch. Infrastructure referencing Application is the permitted direction, so Infrastructure is the only layer that can name both sides. This is D60's boundary — business rules in Application, mechanisms in Infrastructure — applied to a failure mode rather than to a service.

**The translation is blanket rather than token-specific.** A lost optimistic-concurrency race always means the same thing and 409 is always the honest answer, so there is nothing for a per-entity branch to decide — and any concurrency token added later is mapped correctly the day it is added, instead of surfacing as an unmapped 500 until someone notices. **Only `DbUpdateConcurrencyException` is caught, never its `DbUpdateException` base:** a unique-index or foreign-key violation is a defect, not a conflict a caller should be invited to retry, and must keep surfacing as a 500 with its stack trace intact.

**The message names nothing.** The first caller to reach this path is the anonymous public decision endpoint, where the loser is a real customer holding a token link, and a mapped exception's message becomes the ProblemDetails `detail` (D59). No row id, table, timestamp or token appears in it.

**No new arm was added to `ProblemDetailsExceptionHandler`.** Mapping `DbUpdateConcurrencyException` there would have pushed a persistence mechanism into the presentation layer's mapping table — the very thing §22 already records as an accepted *risk* for `ArgumentException`/`InvalidOperationException` rather than as a pattern to extend.

**`TokenService` is unaffected.** It saves through `DbContext` directly, never through `IUnitOfWork`, and already catches `DbUpdateConcurrencyException` itself for refresh-token reuse detection. The authentication path's behaviour is unchanged.

### Consequences

**The 409 is deterministic whichever way two decisions interleave**, and that is the property the tests assert rather than which guard fired. A genuine race loses at the database and surfaces as `ConflictException`; a serialized second request reloads a consumed link and loses to `MarkUsed()`'s `InvalidOperationException`. Both map to 409, so the caller-visible contract is identical — which is also why these tests have no flaky branch to tolerate.

Ten tests pin it: five repeated LocalDB races on the aggregate, four on `UnitOfWork`'s translation (including that the message discloses nothing and that a constraint violation is *not* translated), and three repeated end-to-end races through the real HTTP endpoint with the two requests deliberately disagreeing. **Repetition is not decoration** — D55 is the precedent: a race proof that passed when written then failed about two runs in three once it was actually repeated.

**Migration #11 has empty `Up`/`Down` and that is the correct product of the model.** The column, its type and its nullability are unchanged; the migration exists only because `RenoTrackDbContextModelSnapshot` records `.IsConcurrencyToken()`, and without it `dotnet ef migrations has-pending-model-changes` would report a pending change forever. It must still be applied, because startup verification compares migration history in both directions (D63). The migration count moves from ten to **eleven**.

**Known, deliberately unfixed in this slice:** the *sequential* second decision still surfaces `MarkUsed()`'s own message, which names the token link's row id and the first use's timestamp. That is a pre-existing disclosure on the anonymous surface, narrower than a credential but wider than it needs to be. It is recorded in `NEXT_STEPS.md` rather than fixed here, because changing a Domain guard's message is not what this slice is for.

---

## D97 — The Customer Page Is Server-Rendered by `RenoTrack.Website`, and the API's Rate Limiter Finally Gets a Trust Boundary

**Date:** 2026-09-04 (Phase 11, Slice 2). **Status:** Accepted. **No migration.**

### Context

`EmailMessageFactory.CreateAngebotReady` has been composing `{TokenLink:PublicBaseUrl}/angebot/{token}` since Phase 6 (D4.1), and `GET /api/v1/public/angebote/{token}` has answered it since then. Nothing served that URL: `RenoTrack.Website` was still the untouched Razor scaffold. Slice 2 builds the page.

Two questions had to be settled before it could exist: **how the page reaches the API**, and **what that does to D65's rate limiter**.

### Decision

**The page is server-rendered Razor Pages in `RenoTrack.Website`, calling the API through a typed `HttpClient` on the server.** No browser-JS-to-API flow, no SPA, no script on the page at all. The boundary is one interface, `IPublicAngebotClient`, and the Website references no backend project — it mirrors the API's JSON contract in its own types.

**`X-Forwarded-For` is now honoured on both sides, but only from an explicit allowlist.** `TrustedForwardersOptions` (one copy in each application) clears ASP.NET Core's pre-trusted loopback defaults and adds only what `TrustedForwarders:KnownProxies`/`KnownNetworks` name. **Empty is the default and means trust nothing**, in which case `UseForwardedHeaders` is not registered at all and behaviour is byte-for-byte what it was before D97. The Website sends the *connection's* address on each outgoing API call, never a header the customer supplied.

### Why this shape

**Server-side rendering keeps the token out of the browser's script context entirely**, needs no CORS surface (Architecture.md §12 records CORS as still unconfigured), and never discloses the API's origin to the customer. A browser-side flow would have required all three, on the one surface in this system any anonymous holder of a forwarded email can reach.

**Server-side rendering is also what forced the trust boundary.** D65 partitions `/api/v1/public/*` per client IP and deliberately never read `X-Forwarded-For`, because believing a forwarded header with no known proxy trust boundary lets any caller mint a fresh partition per request and defeat the limiter entirely. That was right, and Architecture.md §12 recorded the consequence as a deployment prerequisite. Once the Website calls the API on the customer's behalf, it stops being a prerequisite and becomes a live defect: **every customer would share one 30-per-minute bucket**, so one busy afternoon — or one abusive visitor — throttles everybody else's quote. D97 supplies the half D65 declined to invent, and only that half: a named forwarder, or nothing.

**Fail-closed when unconfigured is the whole design.** A trust list that silently defaults to trusting something is worse than none, because it looks configured. For the same reason a malformed entry **fails startup naming the key** rather than being skipped — a typo that quietly shrinks the list yields a limiter that appears to work and does not. This is the stance `LeadsController.RequestingInspectorId()` takes on role scope and `DevelopmentBootstrap` takes on provisioning: reach the permissive branch only by positively establishing it.

**A non-canonical network is refused, and that guard is ours because the framework's is documented but absent.** `System.Net.IPNetwork`'s type remark says "the constructor and the parsing methods will throw in case there are non-zero bits after the prefix", and its constructor declares an `ArgumentException` for exactly that. **Neither is true in the shipped implementation** — it calls `ClearNonZeroBitsAfterNetworkPrefix` and normalises silently, so `TryParse("10.0.0.1/8")` returns `true` with `BaseAddress` `10.0.0.0`. Established by reading `dotnet/runtime` at tag **`v10.0.11`** (the version CI installs), after an earlier revision of this decision asserted the documented rejection and a test proved it never happens.

Left alone, that is a **silent widening**: an operator who wrote a host address with a network prefix would trust all 16,777,216 addresses of `10.0.0.0/8` rather than the one host they meant. D97's principle is that a trust list must mean exactly what it says, and silently *widening* is the same failure as silently shrinking with a worse blast radius — so `TrustedForwardersOptions` compares the parsed `BaseAddress` against the address the operator supplied and **fails startup**, naming the key, the range that would have been trusted, and `KnownProxies` as the right home for a single host. `KnownProxies` itself is unchanged: exact-match, no CIDR, no normalisation.

**The containment semantics are pinned by tests, not by having read the source once.** `ForwardedHeadersMiddleware.CheckKnownAddress` iterates `KnownIPNetworks` calling `Contains`, so `10.0.0.0/8` trusts `10.0.0.1`, `10.0.0.50` and `10.255.255.255` and refuses `11.0.0.1` and `9.255.255.255` — asserted directly, along with loopback not being trusted despite the framework defaulting to it.

**Nothing the API says reaches the customer.** `CustomerAngebotResult` carries one of four outcomes and never a status code, a ProblemDetails `detail`, an exception message or an internal id. Every mapped exception in the API is authored for an API caller in English and may name an aggregate or an id (D59). This is `CLAUDE.md` §23's Dashboard rule — map the outcome, never render the backend's `detail` — and it matters more here, because the audience is not staff.

**An outage is not a bad link.** `Unavailable` is a distinct outcome from `NotFound` and answers **503**, not 404. Telling a customer their link is invalid when the API is merely unreachable sends them away permanently over a transient fault. Equally, a 200 whose body does not match the contract is reported as an outage, not as a missing quote — the quote may well exist.

**The strict response headers are keyed on a route parameter named `token`**, exactly as `RouteDiagnostics` keys the API's redaction. It covers Slice 4's `{token}/entscheidung` and a future invoice route without anyone maintaining a list of paths. `Referrer-Policy: no-referrer` is not hygiene here: without it every outbound click hands the full token URL to whatever the customer clicked.

**Two framework log sources had to be silenced, and one of them was found in review rather than by design.** `Microsoft.AspNetCore` stays at `Warning` because ASP.NET's hosting diagnostics log every request line at Information, and on `/angebot/{token}` the request line *is* the credential — `appsettings.json` now says so rather than leaving it looking like tidiness. The second was worse: **`IHttpClientFactory` attaches its own logging handlers** that write `Sending HTTP request GET {uri}` at Information, and every URI this Website requests contains the token. Those handlers log under `System.Net.Http.HttpClient.*`, *outside* the `Microsoft.AspNetCore` category, so the existing setting did not cover them and the `Default` level of Information would have written a live credential to every sink on every page view. It is removed **structurally**, with `RemoveAllLoggers()` on the client builder, so no configuration change can reintroduce it; the category is also pinned to `Warning` as defence in depth. **The general rule this produces: when a URL is a credential, enumerate every framework component that logs a URL, not just the obvious one.**

### Consequences

`Architecture.md` §12's "deployment prerequisite, not a code gap" bullet is superseded: the code half exists, and the deployment half is now naming the forwarder rather than accepting a degraded limiter. **A deployment that names none is unchanged, not broken.**

**`TrustedForwardersOptions` is deliberately duplicated** between `RenoTrack.Api` and `RenoTrack.Website` rather than shared. The Website references no backend project (`CLAUDE.md` §1), and inventing a shared library to hold two short lists would breach that boundary to save a few lines.

**Three defects in this decision's own implementation were found by CI rather than by review, and all three are recorded because each is a trap anyone would fall into.** The first was mechanical: `ForwardedHeadersOptions.KnownNetworks` is deprecated in .NET 10 in favour of `KnownIPNetworks`, and `TreatWarningsAsErrors` turned it into four build errors. The second was not: the `"//"` comment convention this codebase uses throughout `appsettings.json` is **only safe in a section bound with `.Get<T>()`**, which ignores unknown keys. `Logging:LogLevel` is enumerated as category-to-level pairs, so every key under it must parse as a `LogLevel` — a comment key there throws at `builder.Build()` and **the Website would not have started in any environment**. The notes now live in a sibling key outside `Logging`. The third was the canonicality claim above: this decision originally stated that `IPNetwork.TryParse` rejects a non-canonical network, which is what the framework documents and not what it does. All three were invisible to inspection and are exactly what a green-CI gate exists to catch — and the third is the one worth remembering, because the wrong belief came from trusting a framework's written contract over its implementation on a security boundary.

`RenoTrack.Website.Tests` is the fifth test project and joins CI's **Linux** job, because it deliberately needs no database — the API is stubbed at the `IPublicAngebotClient` boundary. That is a real gain: the customer-facing surface stays verifiable on any OS, unlike the LocalDB-bound suites (D40, D56).

**Not decided here, and deliberately still open:** the rendered quote (Slice 3), the decision buttons and rejection reason (Slices 4–5), link re-issue (Slice 6), and the company identity and legal pages (Slice 7 — `CompanyIdentityOptions` is the structure, and no value is invented).

---

## Decisions Explicitly Rejected (Collected for Quick Reference)

| Rejected approach | Where | Why rejected |
|---|---|---|
| Enum + nullable string as two independent fields for `Unit` | D10 | Allows contradictory states (e.g. `Custom` kind with no label) |
| `Money.Of(decimal)` single factory silently applying rounding | D11 | Conflates a permanent invariant with a specific, named, potentially-future-pluggable policy |
| `Money` multiplication operator | D11 | Would hide BR-11's rounding application behind an innocuous-looking operator |
| `Angebot.NetTotal`/`GrossTotal` as pure computed properties | D15 | ERD's caching rationale genuinely applies at this level; reverted after user pushback |
| `Angebot.DecisionResult` as a computed property (rather than removed) | D16 | Presentation-mapping concern, not a Domain concept at all — even deriving it is out of scope for Domain |
| `AngebotSection.AddItem` public, matching Sequence Diagram's literal pseudocode | D13 | Reopens the "caller must remember an extra step" footgun |
| `Angebot.AddItemToSection(int sectionId, ...)` | D14 | Ambiguous before real ids exist — a genuine bug, not a style issue |
| `Inspection.IsEditable` read-only property | D29 | Exposes Domain state solely to optimize an Application workflow; a second way to ask a question BR-10 already answers |
| Generic `OwnershipGuard.EnsureOwnedBy(int, int, string, int)` helper | D28 | Loses business intent at the call site; user explicitly preferred named methods over maximal reuse |
| `IOwnershipValidator` used for `ApproveAngebotCommand`/`RequestAngebotChangesCommand` | D31 | These are Admin-`F` (role-based only) actions with no ownership concept — using it would blur the abstraction's meaning |
| Implementing `AddAngebotItemCommand`'s custom-item path only, deferring Catalog-sourced path | D30 | Would produce an incomplete slice requiring immediate rework once Catalog exists |
| Two separate `CatalogItem` factories (`CreateByAdmin`/`CreateFromAngebotItem`) | D20 | Same Domain shape either way; the difference is an authorization concern, not a Domain one |
| MediatR | D22 | Adds indirection that hides orchestration steps this educational project needs to keep visible |
| AutoMapper | `CLAUDE.md` §8 | Hidden mapping logic not worth the boilerplate savings at this project's scale |
| Reusing `ICommandHandler<TQuery, TResult>` for `SearchCatalogItemsQuery` | D36 | Commands and queries are different concepts even with an identical signature today; user preferred a distinct `IQueryHandler` |
| `SearchCatalogItemsQuery` with an `includeRetired` flag from the start | D37 | No documented use case surfaces retired items anywhere yet; add only when one does |
| Adding `RenoTrack.Infrastructure` reference to `RenoTrack.Api.Tests` instead of a new test project | D40 | Would make `Api.Tests` depend on Infrastructure before `Api` itself does — backwards dependency direction |
| Keeping `ERD.md`'s `Subtotal`/`LineTotal`/`DecisionResult` columns and adding them to the schema | D41 | Would resurrect settled Phase 1 decisions (computed-only properties, D16) without new evidence |
| Building `LocalDiskFileStorage` for real in Phase 3 | D42 | `PROJECT_ROADMAP.md`'s Phase 4 deliverable list explicitly owns it; `CLAUDE.md`'s "(Phase 3)" was a stale forward-reference |
| `AuditLog` as a rich Domain entity (private constructor, static factory, self-guards) | D49 | No business invariant references it anywhere; ceremony without purpose for a type with nothing to protect |
| Letting `AuditService.LogAsync` exceptions propagate to the caller | D50 | Would report an already-committed business operation as failed; audit is best-effort instrumentation, not a correctness invariant |
| Read-then-write sequence increment via plain EF Core (`SELECT`, increment in memory, `SaveChangesAsync`) | D52 | Two round trips with an in-memory gap between them is a real concurrent-duplicate race; EF Core has no single-statement atomic increment-and-return |
| EF Core concurrency token + retry loop for the sequence increment | D52 | Still two-plus round trips per attempt, with no sane place for the retry loop given `INumberGeneratorService`'s existing signature; a single atomic statement needs no retry at all in the common case |
| `AddIdentity<TUser,TRole>()` for API/JWT authentication | D54 | Wires cookie-authentication-scheme defaults the API never uses — dead config at best, a confusing footgun at worst |
| Leaving the role-seeding concurrent-startup race unmitigated, citing v1's single-instance deployment | D54 | Cheap to fix properly; the "single instance" assumption is fragile against deploy topology changes and restart-overlap windows |
| `DbContext` parameter on `SeedRolesAsync`, manual `Entry(role).State = Detached` | D55 | Leaks an EF-specific type into an Identity-domain utility; manages the symptom instead of removing the shared state that causes it |
| `IServiceScopeFactory` as a `SeedRolesAsync` method parameter (not constructor-injected) | D55 | Pushes scope-creation concerns onto every caller; inconsistent with every other Infrastructure service taking dependencies via constructor |
| `IDbContextFactory<RenoTrackDbContext>` instead of `IServiceScopeFactory` | D55 | Supplies a fresh `DbContext` but not a correctly-wired `RoleManager` — would force hand-constructing Identity's object graph, duplicating `AddIdentityCore()`'s own registration |
| EF Core InMemory/SQLite for `RenoTrack.Infrastructure.Tests` in CI only | D56 | Would let CI pass without exercising the real constraints/precision D40 exists to verify — reintroduces the exact gap D40 closed |
| Running the entire CI workflow on `windows-latest` | D56 | Slower/costlier for 297 tests with no LocalDB dependency and nothing to gain from a Windows runner |
| `Asp.Versioning.Mvc` (or any versioning library) for `/api/v1` | D57 | Version-negotiation infrastructure for a second version that doesn't exist — speculative abstraction |
| Header/media-type API versioning | D57 | Contradicts `Architecture.md` §5.2's own literal `/api/v1/...` endpoint table |
| Hand-rolled fake `IUserStore`/in-memory Identity for `Api.Tests` | D58 | A second Identity mechanism existing only in tests; login is meaningless without real password hashing |
| `EnsureCreatedAsync()` for `RenoTrack.Api.Tests`' schema | D58 | Never writes `__EFMigrationsHistory`, so it breaks if startup-time migration is chosen later; also leaves migrations executed in only one test |
| Re-verifying business rules over HTTP in `Api.Tests` | D58 | Domain/Application tests already cover them exhaustively; duplication would be costly and would drift |
| Making `Program` public to enable `WebApplicationFactory<Program>` | D58 | Widens the public surface for one test project; `InternalsVisibleTo` to one named assembly matches the D7 precedent |
| A health/ping endpoint added solely to give Slice 1's smoke test something to call | D58 | Inventing an undocumented endpoint to serve a test; the OpenAPI document is already-intended behavior and serves the same purpose |
| One `IExceptionHandler` per exception type, chained | D59 | Registration order silently determines behavior and the mapping scatters across six files — the "hidden pipeline" property D22 rejected MediatR for |
| Leaving `ArgumentException`/`InvalidOperationException` unmapped (→500) | D59 | Plainly wrong for the 24 Domain guards that exist today; a BR-10 violation is a client error, not a server fault |
| Dedicated Domain exception types to make the mapping unambiguous | D59 | Reopens `CLAUDE.md` §17's "no base exception type" and modifies the stable Domain baseline, on a so-far-hypothetical risk |
| Mapping `InvalidOperationException` by originating assembly (`ex.TargetSite`) | D59 | Reflective, degrades silently when `TargetSite` is null, and forces a Domain project reference into `RenoTrack.Api` purely for an assembly comparison |
| Echoing an unmapped exception's message as ProblemDetails `detail` | D59 | An unexpected `SqlException` would surface connection strings or schema names to the client |
| Handling `OperationCanceledException` in Slice 2 | D59 | Hosting/runtime concern, not Domain/Application exception mapping; address with real evidence of log noise, not speculation |
| `LoginCommand` + `IIdentityService` to route authentication through CQRS | D60 | Authentication has no aggregate, invariant, transition, or audit milestone — an abstraction existing purely to preserve cosmetic uniformity |
| No refresh tokens (longer-lived access token instead) | D60 | Contradicts Architecture §7.1, and a long-lived bearer token cannot be revoked at all |
| Stateless refresh tokens (a second signed JWT) | D60 | Cannot be revoked, which defeats most of the reason to have a refresh token rather than a longer access token |
| Storing refresh-token plaintext | D60 | A database read would yield usable credentials; same reasoning that forbids plaintext passwords |
| A logout endpoint in Slice 4 | D60 | Revocation is a capability the model enables, but no requirement documents logout — speculative until one does |
| A background cleanup job for expired refresh tokens | D60 | Steady state is a few hundred rows; building it now solves a non-problem. Revisit at tens of thousands of rows |
| Distinguishing "unknown email" from "wrong password" in the 401 | D60 | Turns login into an account-enumeration oracle; the real reason is logged server-side instead |
| Default `ClockSkew` (5 minutes) on token validation | D60 | Would keep a 15-minute access token usable for twenty, silently overriding the configured lifetime |
| Binding `CreateLeadCommand` directly as the action parameter | D61 | Lets an anonymous caller set `CreatedByUserId` and `Source` — the latter gates the Admin notification (FR-9.2), so controlling it suppresses that notification |
| Binding the command directly and overwriting sensitive fields after binding | D61 | The fields still appear as inputs in the OpenAPI document, and "bind then ignore" is a convention a future edit can quietly break |
| Serializing enums as ordinals (the System.Text.Json default) | D61 | Reordering an enum would silently change the wire contract's meaning for every existing client |
| De-duplicating identical contact-form submissions | D61 | An invented business rule that discards a genuine second enquiry; a duplicate row can be closed, a swallowed enquiry is a lost customer |
| Rate limiting the public Lead endpoint in Slice 5 | Slice 5 review | Architecture §12 requires it, but it is public-endpoint hardening infrastructure, not this slice's purpose — deferred to a dedicated hardening slice once the public endpoints exist |
| Letting the `AspNetUsers` FK be the only check on a scheduled Inspector | D62 | Surfaces as an unmapped 500 for a mistyped id, and cannot catch an Admin or a deactivated account as assignee |
| Mapping `DbUpdateException` FK violations to 400 in the middleware | D62 | Fixes the status code only, still permits invalid assignees, and needs fragile provider-specific error-number sniffing |
| Splitting `IsActiveInspectorAsync` into separate exists/role/active checks | D62 | Every caller wants the same conjunction; splitting invites checking two of three and permitting the case the third would catch |
| Taking `InspectorId` from the JWT when scheduling | D61 correction | It is the assignment target chosen by an Admin, not the caller's identity — deriving it would make it impossible to schedule anyone but oneself |
| Validating that `ScheduledAt` is in the future | Slice 7 review | No document requires it, and back-dating a visit already carried out is plausible; it would need a numbered `BusinessRules.md` rule first |
| An Admin-driven `MarkWon`/`MarkLost` endpoint (`PATCH /api/v1/leads/{id}/status`) | Slice 10 review | `AngebotSent` is unreachable (`Lead.MarkAngebotSent()` is called by nothing), so it would 409 for every Lead; and StateMachine §5 states Lead reaches `Won` only inside the Angebot decision handler's transaction — an Admin path would be a second route to a decision BR-4 makes tamper-proof |
| `Database.MigrateAsync()` at application startup | D63 | Requires the runtime login to hold DDL permission permanently, applies schema changes on unplanned restarts with no review or backup window, and races across instances — which App Service does on every overlapped-restart deploy |
| A separate migrator process / init-container | D63 | Same DDL-permission profile as startup migration without the convenience; earns its keep only with orchestration this project does not use |
| A warning instead of a hard refusal for `Migrate` in Production | D63 | A setting that logs disapproval and then does the dangerous thing anyway provides none of the least-privilege benefit motivating the policy |
| A `None`/`Skip` database initialization mode | D63 | Every environment that might want one is better served by `Verify`, which is already read-only; it would exist only to disable the check that catches the failure the decision exists to prevent |
| Distributed locking for concurrent Development `Migrate` | D63 | Production never migrates at startup, so it is architecture for a case that does not exist |
| Adding development user provisioning as a fourth step of `DatabaseInitializer` | D64 | Makes the component whose entire justification is a read-only, least-privilege Production posture also own the one operation that mints a privileged credential |
| A separate console tool for seeding development accounts | D64 | Strongest isolation and the **recorded escalation path**, but a new project, second composition root and CI wiring for a phase that needs speed — revisit on a real production deployment |
| `!IsProduction()` for the development-bootstrap environment guard | D64 | Hands accounts to Staging, a typo'd environment name, or an unset `ASPNETCORE_ENVIRONMENT` — the fail-open shape CLAUDE.md §22 forbids |
| A compiled-in default development password | D64 | A committed credential whose only protection is the guard; the design's third condition exists so no such value is present to leak |
| Generating a random development password and logging it | D64 | Writes a live credential to every log sink, and create-only means it is printed on one run and unrecoverable after |
| Updating (repairing) an existing development account on re-run | D64 | Silently undoes a deliberately changed password or deactivation, and makes a guard failure able to reset an existing privileged account rather than merely add one |
| Reading each development account's role from configuration | D64 | Turns a development convenience into a way to mint an arbitrary privileged account from a settings file |
| A `MigrateAndSeedUsers` value on `DatabaseInitializationMode` | D64 | Conflates two of the three concerns D63 keeps separate, and would combinatorially require `VerifyAndSeedUsers` too |
| Leaving `DevelopmentBootstrap:Enabled` unconfigured in `RenoTrackApiFactory` | D64 | Its host is Development, where the API project's user secrets load — a developer's own passwords would provision accounts into the test database, passing in CI and failing locally |
| Extracting both startup steps into `await app.InitializeStartupAsync()` | D64 | **Conditional, not permanent.** At two orchestrators it hides the two-step structure D63/D64 exist to make visible, for a two-line saving. Revisit if a genuine third satisfies D64's four-condition test |
| Duplicating the environment guard at the `Program.cs` call site | D64 | Two guards that can drift, and it makes the component *look* unguarded — the authoritative check belongs where it cannot be bypassed by a second caller |
| An `IDevelopmentBootstrap` interface | D64 | One implementor, one caller, no test double — an abstraction for symmetry, which §9 and D28 reject by name |
| Registering `DevelopmentBootstrap` only when `IsDevelopment()` | D64 | Moves a runtime guard into composition, makes the guard untestable against a Production host, and turns a misconfiguration into "service not registered" instead of the message explaining the policy |
| Per-token rate-limit partitioning | D65 | Every guessed token opens a fresh partition with a full allowance, so it does not address the token-guessing threat §12 names at all |
| A single global rate-limit partition | D65 | One abusive client could consume the whole allowance and deny service to every genuine customer |
| Configuring `ForwardedHeaders` in Phase 6 to get the real client IP | D65 | Requires trust-boundary facts (which proxies, how many hops, which networks) not knowable yet; a wrongly-trusted forwarded header lets any caller spoof a fresh partition per request and defeats the limiter entirely — worse than the known proxy-collapse limitation |
| Reading `X-Forwarded-For` manually without a configured trust boundary | D65 | Same defeat, with none of the framework's validation |
| Sliding-window or token-bucket limiting | D65 | The requirement says "basic"; no documented evidence that boundary bursts matter |
| A global rate limiter instead of an opt-in named policy | D65 | Internal and authenticated routes would inherit the public allowance silently; tightening it would look like a Dashboard outage |
| Extending Phase 6's limiter to `POST /api/v1/leads` | Slice 4 review | Phase 6's approved scope is the token-link surface; the contact form stays tracked separately in `NEXT_STEPS.md` rather than being folded in without review |
| Faking `RemoteIpAddress` in `WebApplicationFactory` to test per-IP partitioning | Slice 4 review | Would simulate the framework behaviour under test and prove nothing; partitioning is tested at unit level against real `HttpContext` instances instead |
| Accepting an FR-6.3 rejection reason and discarding it | Slice 4 (approved earlier) | If the API accepts a value, users may reasonably expect it preserved; storing it is an open ADR, so the honest contract is not to accept one |
| Storing the FR-6.3 rejection reason in `AuditLog.Details` | Slice 4 (approved earlier) | Audit is best-effort by D50 and swallows its own failures — business data must never depend on it |
| Reusing `AngebotReviewComment` for the customer's rejection reason | Slice 4 (approved earlier) | `AdminUserId` is a required FK to `AspNetUsers` and the type is documented as the *internal* review loop; a customer's words would be misattributed as staff review and surface in the Inspector's comment history |
| A `Project.Customer` navigation property so EF could fix up the FK in one `SaveChanges` | D48 amendment | Breaks CLAUDE.md §2's by-id-only aggregate separation and drags Customer's graph into every Project load |
| Weakening `Project.Create`'s `customerId > 0` guard | D48 amendment | Would silently persist `CustomerId = 0` and fail later at the FK as an unmapped 500; the guard is what made the defect immediate |
| Two un-transacted `SaveChanges` for Customer then Project | D48 amendment | Orphans a Customer that `Customers.LeadId UK` then makes un-retryable without manual cleanup |
| Compensating deletion of the Customer after a failed Project write | D48 amendment | Compensation is not atomicity (§22), and it leaves the crash-between-steps hole open — a rollback has neither problem |
| Client-generated keys for `Customer.Id` | D48 amendment | Changes the PK strategy for one table of nine against `ERD.md`'s `int Id PK` convention, and reopens an already-committed migration |
| `ExecuteInTransactionAsync<T>(Func<Task<T>>, …)` on `IUnitOfWork` | D48 amendment | Hides the boundary inside a lambda; the transaction boundary is part of the use case and belongs in the handler where it can be read |
| An explicit `RollbackAsync` on `IUnitOfWorkTransaction` | D48 amendment | Disposing an uncommitted transaction already rolls back (verified against LocalDB), so `await using` covers every escape path; a second way to do one thing |
| Opening a transaction on the reuse-existing-Customer path for symmetry | D48 amendment | One `SaveChangesAsync` is already atomic through EF's implicit transaction — it would take a lock for nothing |
| Matching Customers by email, phone, name or address during conversion | Phase 7 Slice 3 | A customer-identity policy no document specifies; getting it wrong merges strangers or splits a genuine repeat customer. `ERD.md` records the `LeadId UK` consequence as a known limitation instead |
| Refreshing an existing Customer's copied details from the Lead at conversion | Phase 7 Slice 3 | Would let an unrelated Lead edit rewrite the party an earlier Project was agreed with — the drift BR-8 forbids for `AngebotItem`; no document asks for a refresh |
| Blocking an Invoice that exceeds the Project's agreed total | D66 / Phase 8 Slice 3 | BR-3 says the system "warns (does not hard-block)"; a 409 or validator maximum would convert a documented warning into a prohibition |
| Clamping `Remaining` at zero on the invoice-balance read | D66 / Phase 8 Slice 3 | The negative value *is* BR-3's warning — flooring it deletes the only signal the rule asks the system to produce |
| An `isOverInvoiced`/`warning` field on the balance DTO | Phase 8 Slice 3 | Sequence Diagram §8 defines three figures; a flag would invent a contract no document specifies, and the number already carries the information |
| Excluding `Draft` invoices from `AlreadyInvoiced` | Phase 8 Slice 3 | StateMachine §3.3 excludes `Void` and nothing else |
| Reserving the invoice number before the Project/Angebot guards | D66 | A reservation is irreversible (D52), so a number taken before an ordinary bad request is a number burned for nothing |
| Reserving the invoice number inside the caller's transaction | D66 | D52 established EF Core cannot express it; would hold a sequence row lock across unrelated work and still not close the gap |
| Inventing a VAT rate for a positive Invoice against a zero-gross Angebot | Phase 8 Slice 3 | No proportion exists to allocate by; assuming 0%, picking among zero-valued groups, or blending would fabricate a legally relevant figure. Rejected with a 409 instead, kept as narrow as the arithmetic problem |
| Rejecting a **zero-gross** Invoice against a zero-gross Angebot | Phase 8 Slice 3 | It needs no proportion, so the arithmetic problem does not arise — widening the rule would invalidate a Project the documents allow |
| A blended effective VAT rate derived from the Angebot's totals | Phase 8 Slice 3 | Collapses a legally mixed-rate document (BR-6) into a rate appearing on no document |
| Promoting the residual-cent rule into `BusinessRules.md` or an ADR of its own | Phase 8 Slice 3 | Deterministic rounding machinery, not business policy; no requirement specifies which rate group absorbs a cent, and the per-rate detail is neither stored nor returned |
| An explicit transaction in `CreateInvoiceCommandHandler` | Phase 8 Slice 3 | One insert is already atomic under EF Core's implicit transaction; D48's amendment exists for genuine multi-save identity problems, not for symmetry |
| An `IOwnershipValidator` call on Invoice creation or the balance read | Phase 8 Slice 3 | `PermissionMatrix.md` §5 marks them `F` and `R` respectively, never `S` — an ownership check would be a semantic error (CLAUDE.md §16) |
| A `GET /api/v1/invoices/{id}` invented so 201 could carry a `Location` | Phase 8 Slice 3 | No document defines an invoice read endpoint; `POST /leads/{id}/inspections` already returns 201 without one |
| Following StateMachine §3.4's narrower guard (only `Sent`/`Overdue` block) | D67 / Phase 8 Slice 6 | Lets a Project close over an unsent `Draft` — money still intended for collection — and puts the completion screen at odds with the balance read, which counts `Draft` toward `alreadyInvoiced` |
| Following Sequence §10 literally, so a `Void` Invoice blocks completion | D67 / Phase 8 Slice 6 | Contradicts BR-9 and StateMachine §3.3, which make `Void` a settled outcome excluded from balance math; voiding would become permanently un-completable work |
| Letting a Project with no Invoices at all complete normally | D67 / Phase 8 Slice 6 | "All Invoices are Paid or Void" is vacuously true over an empty set, so the guard would stay silent in the one case it most needs to speak — forgetting to invoice. Reachable through the override instead |
| Accepting `forceOverride` when nothing is blocking | D67 / Phase 8 Slice 6 | Writes a false justification permanently into the one record FR-8.6 exists to produce. Refused with 400, and no audit entry at all |
| Accepting a reason without `forceOverride` and ignoring it | D67 / Phase 8 Slice 6 | The same accept-and-discard pattern Phase 6 refused for the FR-6.3 rejection reason — a caller would believe they had recorded something that went nowhere |
| Letting the override bypass `Project.Complete()`'s `Active`-only guard | D67 / Phase 8 Slice 6 | FR-8.6 is about Invoices; nothing suggests an override should reopen a `Completed` Project or skip `Resume` on an `OnHold` one |
| Re-checking `Project.Status` in `CompleteProjectCommandHandler` | D67 / Phase 8 Slice 6 | CLAUDE.md §6 forbids a handler duplicating an aggregate's state check, and it would create a second place for the `Active`-only rule to drift |
| A `Projects.CompletionOverrideReason` column and migration #9 | D67 / Phase 8 Slice 6 | Invents schema on a table `ERD.md` specifies exactly, when §4.3 already assigns the reason to the AuditLog. The D50 best-effort consequence is recorded as a known limitation instead — and this is the alternative to reach for if it ever bites |
| `ArgumentException` for the empty-override 400 | D67 / Phase 8 Slice 6 | Maps to 400 (D59) but yields a different body shape from the validator's own 400 on the same endpoint, for the same class of caller error |
| A new Application exception type for the empty-override case | D67 / Phase 8 Slice 6 | CLAUDE.md §17 adds one when a scenario needs a *distinct* status; this needs 400, which two existing types already produce |
| Loading every Invoice of a Project to evaluate the completion guard | Phase 8 Slice 6 | The handler needs one boolean, not five aggregates with their `Payments` graphs; CLAUDE.md §4 wants the repository to answer the business question, and it does so with two indexed existence probes |
| A second SQL `SUM` for `alreadyInvoiced` on the Project detail read | Phase 8 Slice 6 | The invoice rows are already fetched and carry the same `GrossAmount`; a third round trip would recompute what is in hand, and would hit the value-converted-`Money`-inside-an-aggregate constraint the balance read documents |
| Hiding `Void` Invoices from the Project detail list | Phase 8 Slice 6 | BR-9 keeps a voided Invoice as a numbered, visible record; a list that dropped one would make the gap in the numbering look like a deleted document. Excluded from the figures only |
| Leaving the Project detail invoice list unordered | Phase 8 Slice 6 | Two identical requests could present rows in different orders; `IssueDate` alone is not unique, so the primary key is the tiebreaker (the same reasoning CLAUDE.md §22 applies to paged reads) |
| Choosing a transactional email provider (SendGrid/Postmark) for v1 | D68 / Phase 9 design | Records a vendor decision on no evidence, would be re-made per deployment, and puts every token-link credential in a third party's retained message store; an SMTP relay gives most of the benefit as pure configuration |
| An arbitrary or personal email address as a production default | D68 / Phase 9 design | Invents a business fact and bakes one person's mailbox into a product built for a company; explicitly refused by the Product Owner |
| Outbox (notification row written inside the business transaction) | D69 / Phase 9 design | Changes the transaction shape of six handlers and needs a dispatcher; email here is a notification side effect, not business evidence, so the crash window is cheaper than the machinery |
| In-memory queue + `BackgroundService` for email | D69 / Phase 9 design | Would be the first hosted service in `src/`, and is *worse* than catch-and-log for durability — an in-memory queue loses everything on restart, invisibly |
| Recording delivery failures in `AuditLog` | D69 / Phase 9 design | D50 makes audit writes best-effort and swallowed, so Admin-visible data must never depend on them; CLAUDE.md §10 also reserves audit for business milestones |
| A Domain `Notification` aggregate, or delivery columns on existing aggregates | D69 / Phase 9 design | No Domain invariant references delivery state (D49's test); it would drag transport semantics into a deliberately transport-ignorant Domain |
| Deriving Admin notification recipients from the Identity Admin role | D71 / Phase 9 design | Invents a distribution policy from documentary silence, needs a new lookup, fans one notification into N, and fails open by silently sending nothing when no active Admin exists |
| Automatic retry, backoff, or an attempt cap for failed notifications | D70 / Phase 9 design | The Admin triggering the retry is the rate limiter; automatic retry needs a scheduler the architecture deliberately does not have |
| Message-ID deduplication to eliminate ambiguous-failure duplicates | D70 / Phase 9 design | Every notification is content-idempotent, so a duplicate is a second identical email, never a second business effect |
| `localStorage` for the refresh token | D73 | Leaves a week-long credential readable by any injected script and surviving browser restarts, and makes the client-side-only logout close to meaningless |
| Cookie-based auth for the Dashboard | D73 | Would change `AuthController`, add CSRF surface, and contradict D60's body-returned token — a backend change for a phase that made none |
| Retrying the refresh request itself after a failure | D73 | Presenting an already-revoked token *is* reuse, and reuse revokes the entire chain |
| A configured API base URL / per-environment host setting | D74 | Relative paths already work under §13's same-origin option, need no CORS, and remove the "which environment am I pointed at" class of defect |
| A chart library, icon package, component kit or i18n library | D75 | Each is a second UI dependency for a need the project met with a narrow, owned implementation; adopting one is a decision on the record, not an `npm install` |
| Angular's `$localize` for the bilingual UI | D79 | Compiles one bundle per locale and cannot switch at runtime, which is exactly what the header toggle needs |
| Translating route segments into English | D79 | A URL is an address, not prose; two URL vocabularies would make every link language-dependent |
| Rendering the backend's `ProblemDetails` `detail` to the user | D79 / CLAUDE.md §23 | Server messages are English and phrased for an API caller — correct for a developer, useless to a Handwerksbetrieb's office |
| Client-side bucketing of a fetched page to produce Cockpit counts | D78 | Silently under-counts past page one, on the one screen whose value is that its numbers can be trusted |
| Showing an empty decision queue as a zero | D78 | A cockpit lists work; the absence of work is not work |
| Summing line items in the browser to render Angebot totals | D78 / D81 | Produces a second answer to a question with an authoritative one, and BR-11's rounding is the Domain's, not JavaScript's |
| Two components for Wireframes D1 and D3 | D80 | D3 *is* D1's read view; two renderings of one commercial document are free to disagree about what a subtotal is |
| A disabled "Submit" button on a `ChangesRequested` quote | D80 | Editing is what reopens the draft (`EnsureEditable`), and there is no reopen endpoint — the state needs an explanation, not a dead control |
| Merging command responses into the Angebot screen's state | D81 | The four response shapes differ deliberately and none carries the tree plus the VAT breakdown; merging them makes the screen disagree with the server about money |
| Invoice actions on the Rechnungen list as well as the Project screen | D82 | Two implementations of one workflow, free to drift — and creating an invoice needs BR-3's remaining balance, which exists only on a Project |
| Offering the project-completion override before the server refuses | D83 | The API rejects `forceOverride` when nothing is blocking (D67), so a speculative offer is an offer of a 400 |
| Guessing a Lead's Inspection from the date-window schedule read | D84 | Attaches the wrong site visit as readily as the right one, on a field whose whole purpose is traceability |
| Adding `GET /api/v1/leads/{id}/inspections` to populate `inspectionId` | D84 | A new endpoint no document defines, in a phase that deliberately added no capability beyond serving a documented permission (D76) |
| Rendering Wireframe C1's Activity Timeline from the Lead's own fields | D85 | A fabricated audit trail on the one surface whose entire purpose is to be believed; the real read is Phase 15 |
| Serving manual Lead entry from the anonymous `POST /api/v1/leads` | D86 | One route cannot be both `[AllowAnonymous]` and Admin-only; the alternative is a controller branching on `IsAuthenticated` to decide whether to trust the one field that gates a notification |
| A validator rule forbidding `Source = Website` on manual entry | D86 | A rule can be forgotten; a type with no such member cannot. Model binding rejects it before any handler runs |
| Letting the Lead contact edit also write `Notes` | D87 | §1 grants "contact details" and FR-2.1 lists notes separately — widening a documented permission by assumption is the mistake CLAUDE.md §2 already records once |
| A `LeadStatus` guard on contact correction | D87 | Clerical correction is not a lifecycle transition; StateMachine defines no event and §1 no timing restriction, so a guard would invent a rule |
| Deriving the audit actor from the nullable scoping id | D88 | `null` means "Admin, unrestricted" — reusing it for identity attributes every Admin-made change to nobody |
| Guarding `Lead.AssignInspector` with a status check, for symmetry with `Inspection.Reassign` | D89 | A Lead stays administratively editable for life; only the Inspection is immutable evidence, and only BR-10 says so |
| Leaving the Lead's `AssignedInspectorId` behind when an Inspection is reassigned | D89 | §1's pipeline is filtered server-side, so the outgoing Inspector keeps seeing the Lead while the incoming one cannot — a scoping bug, not stale data |
| One `PATCH /projects/{id}` taking the target status | D90 | The free-standing status edit BR-7 forbids, and the one Architecture §5.2 already removed for Leads |
| Accepting a hold reason because StateMachine §4.3 mentions one | D90 | No ERD column stores it; the only home would be a best-effort audit row (D50), which is not storage a caller can rely on |
| A Customers workspace and a `GET /api/v1/customers` to feed it | D91 | No PermissionMatrix section, no SRS requirement, and zero commands on the aggregate — a list existing because an entity exists |
| Relaxing BR-10 so a completed Inspection stays editable | D92 | BR-10 was Product-Owner-requested and protects the evidence a quote rests on; the rule already named an explicit reopen as the remedy |
| Letting an Admin reopen a completed visit | D92 | §2 gives Admin `—` on photos, notes and completion, so the action that re-enables those edits belongs to the Inspector who was on site |
| Rewinding the Lead to `InspectionScheduled` on reopen | D92 | The visit did happen and an Angebot may already exist on it; reopening corrects evidence, it does not reverse the pipeline |
| Skipping the Lead transition whenever it is not `InspectionScheduled` | D93 | Too broad — it would also silently skip for a Lead that never reached the visit, masking a genuinely inconsistent Inspection/Lead pair |
| An ordinal `> InspectionScheduled` comparison instead of a status set | D93 | `Lost` sits last in the enum but is a terminal branch, not a later stage, so the comparison would be true for the wrong reason |
| A separate reopen event on Angebot to reach `Draft` from `ChangesRequested` | D94 | Adds a transition the documents do not define, to reach a state the Inspector is already in |
| Cascade delete on `CreatedFromAngebotItemId` | D95 | Would delete a shared Catalog entry as collateral damage of a draft edit, which BR-12 exists to prevent |
| Concurrency tokens on `Angebot` and `Lead` as well as `TokenLink` | D96 | Redundant — EF Core rolls back the loser's whole batch, so a token on the one row that gates the path already protects all three |
| Mapping `DbUpdateConcurrencyException` in `ProblemDetailsExceptionHandler` | D96 | Pushes a persistence mechanism into the presentation layer's mapping table; §22 records that shape as an accepted risk, not a pattern to extend |
| Catching `DbUpdateException` (the base) in `UnitOfWork` | D96 | A constraint violation is a defect, not a conflict — dressing it up as a retryable 409 would hide it |
| A browser-side (JS) customer page calling the API directly | D97 | Puts the token in a script context, needs a CORS surface, and discloses the API origin — on the one endpoint any holder of a forwarded email can reach |
| Trusting `X-Forwarded-For` unconditionally so the limiter partitions correctly | D97 | Exactly the attack D65 refused to enable: any caller mints a fresh partition per request |
| Defaulting the trusted-forwarder list to loopback (ASP.NET Core's own default) | D97 | A trust list that trusts something by default is worse than none — it looks configured |
| Skipping a malformed proxy entry instead of failing startup | D97 | Yields a limiter that appears to work and does not |
| A shared library for `TrustedForwardersOptions` across Api and Website | D97 | The Website references no backend project (§1); a shared library to hold two short lists would breach that to save a few lines |
| Rendering the API's ProblemDetails `detail` on the customer page | D97 | Authored for an API caller, in English, and may name an aggregate or an id (D59) |
| Reporting an API outage as an invalid link | D97 | Sends a customer away permanently over a transient fault |
| Refusing to remove a line that had been saved to the Catalog | D95 | Invents a rule no document states, and contradicts CLAUDE.md §2's "a draft line is unsent working material" |
| Adding `customerAddress` to `ProjectDetailDto` | D112 | That read is Inspector-readable and unscoped, so every Inspector would see every customer's address — personal data no document grants them |
| Correcting a customer's name, email and phone alongside the address | D112 | BR-5 is the only documented requirement; widening the permission by analogy with D87 is the mistake CLAUDE.md §2 records |
| Letting a correction clear the address | D112 | No use case is documented, and clearing it only makes invoices unrenderable again |
| Propagating a Lead's address edits to its Customer | D112 | Reverses Phase 7's copy-at-commit decision; a correction is made to the Customer deliberately, never inherited |
| `Customer.MaxAddressLength` as an alias of `Lead.MaxAddressLength` | D112 | Couples one aggregate to another's type; each owns its limit, and a test keeps the Lead's limit from exceeding the Customer's |
| A concurrency token on `Customers` for the address correction | D112 | The guard reads only its argument, never stored state, so there is no read-then-write race to protect (D96's test) |

---

## D98 — The FR-6.3 Rejection Reason Lives on `Angebote`, and an Approval That Carries One Is a 400

**Problem:** SRS FR-6.3 permits an optional reason with a rejection and Wireframe A3 shows the field, but `POST /api/v1/public/angebote/{token}/decision` has never accepted one. Phase 6 deferred the question to its own ADR rather than guessing, recorded the gap in `NEXT_STEPS.md` with a revisit trigger — "any requirement that reads a reason back" — and **pinned the gap with a test** so it could not drift into accept-and-discard. Phase 11 Slice 5 is that trigger firing: the customer-facing decision UI now exists and the Product Owner requires the reason captured and readable by staff.

**Alternatives considered:**

(a) `AuditLog.Details`. (b) Reuse `AngebotReviewComment`. (c) Accept it and discard it. (d) A new `AngebotDecisionReason` table. (e) **A nullable `DecisionReason` column on `Angebote`, owned by the `Angebot` aggregate.**

**Final decision:** (e), with the reason **rejection-only**, **immutable once recorded**, **never echoed to the customer**, and **never placed in an email**.

**Why chosen:**

- **(a) is ruled out by D50, not by taste.** Audit writes are best-effort and swallow their own failures; business data must never depend on them. A reason that vanishes when the audit write fails is worse than no reason.
- **(b) misattributes authorship through the schema itself.** `AngebotReviewComment.AdminUserId` is a *required* FK to `AspNetUsers` and the type is documented as the internal review loop. A customer has no account, so the row could not even be written honestly — and if it were, a customer's words would surface in the Inspector's staff-review history as though a colleague had written them.
- **(c) was already refused in Phase 6** and refused again for the Project completion override (K-4/D67): if the API accepts a value, a caller may reasonably expect it kept.
- **(d) is a table for one nullable string on a 1:1 relationship.** The reason has no independent lifecycle, no identity of its own, and is written in the same transaction as the decision it belongs to. It is an attribute of the decision, and the decision is an attribute of the Angebot.
- **(e) puts the fact where the aggregate that owns the decision already lives.** `DecisionAt` is already there; the reason is the same event's second attribute.

**Four boundaries, each decided rather than defaulted:**

1. **Rejection-only.** `RecordCustomerRejection(string? reason)` takes it; `RecordCustomerApproval()` deliberately does not. An approval has nothing to justify, and giving the method the parameter would invite a caller to store one.
2. **An approval carrying a reason is a 400, never a silent drop.** This is not a new judgement — it is K-4/D67's existing rule applied unchanged: `POST /projects/{id}/complete` already answers 400 to a reason without an override, explicitly because accepting a value and ignoring it is the accept-and-discard pattern this project has now refused three times.
3. **Never in the public DTO.** The customer submits it; only staff read it back. The anonymous token is already a credential, and echoing customer-authored free text back through that credential widens the one contract in this system that any holder of a forwarded email can reach — for no benefit, since the Dashboard is where the reason is acted on. `PublicAngebotDto` stays a separate hierarchy from `AngebotDetailDto` precisely so a field added for staff cannot appear there by accident.
4. **Never in the notification email.** FR-9.2's trigger is "a decision was received", and the notification stays exactly that. Copying customer-authored free text into mailbox storage moves it into the least-controlled channel in the system, outside the Dashboard's access model and outside any retention this project controls. `AngebotDecisionNotification` is unchanged, which also means D70's manual retry keeps working untouched.

**Immutability.** Once recorded, the reason cannot be changed or cleared: no edit endpoint, no clear endpoint, no Domain method. The decision itself is already terminal and single-use under BR-4, and the reason is part of it. This is BR-12's "retire, never delete" stance applied to a field rather than a row.

**Validation is layered, and the Domain is the backstop** (§5). `maxlength` on the textarea is convenience; FluentValidation produces a friendly 400; `Angebot.RecordCustomerRejection` trims, maps whitespace-only to `null`, and throws above 1000 characters. The guard lives in the method rather than the constructor because EF Core materialises persisted rows through the constructor — a length guard there would throw on every read of a legitimately stored value (the `TokenLink` lesson in `CLAUDE.md` §2).

**Concurrency needs nothing new.** D96's `TokenLinks.UsedAt` token already serialises this path; the reason is written in the same EF batch as `MarkUsed()`, the Angebot transition and the Lead transition, so a loser's batch rolls back and takes the reason with it. `Angebote` gets no token of its own, for the same reason D96 gave for `Angebot` and `Lead`.

**Consequences:**

- Migration **#12**, `AddAngebotDecisionReason`: `Angebote.DecisionReason nvarchar(1000) NULL`. **No backfill** — `NULL` means "not given", which is the truth for every historical rejection and for future ones without a reason. No sentinel.
- `PublicAngebotDecisionEndpointTests.A_rejection_reason_is_not_part_of_the_contract` is **replaced, not deleted.** The gap it guarded is closed, so the executable guarantee moves to the new contract: the reason is accepted, persisted, returned to staff, refused with an approval, refused over-length, and absent from the public DTO. Deleting it would remove the only thing keeping any of that from drifting.
- `NEXT_STEPS.md`'s gap entry is removed rather than amended — its revisit trigger fired and the question is answered here.
- This is the **second** untrusted-text surface on the customer site and the first written by the customer themselves. It is HTML-encoded wherever it renders, proven by a test with a hostile payload rather than by inspection.

---

## D99 — Re-issuing an Angebot Token Link: Expiry Supersedes, and `ExpiresAt` Is the Gate That Serialises It

**Problem:** A customer loses the email, the link lapses before they answer, or the address needed correcting. Phase 11's approved **Q3** requires an Admin-triggered re-issue: only while the Angebot is `Sent`, the old credential invalidated **in the same transaction** that creates the new one, and **never more than one live credential per Angebot**. No requirement document named this capability — SRS had no FR, `PermissionMatrix.md` §4 no row, `Architecture.md` §5.2 no endpoint. It exists because the Product Owner required it, which is the same footing `Angebot.UpdateItem` stood on in Phase 10, so the documents move first (`CLAUDE.md` §15). SRS **OQ-4** ("revise and resend" after a rejection, which would need `Lost → AngebotInProgress`) is a different question and stays open.

### Part 1 — How the old link is invalidated

**Alternatives considered:** (a) Set `UsedAt`. (b) Add a `RevokedAt`/`IsCurrent` column. (c) Delete the old row. (d) **Set `ExpiresAt` to now.**

**Final decision:** (d).

**Why chosen:**

- **(a) would destroy two meanings at once.** `UsedAt` means "a decision was recorded through this link" (BR-4) *and* is the optimistic-concurrency token D96 added. Writing it for a re-issue would make the audit trail lie and would corrupt the decision race.
- **(b) is schema and a third "why is this link dead?" state** for an outcome that already has a correct customer-facing page.
- **(c) contradicts this codebase's standing position** that historical records are retired, never deleted (BR-12's stance, applied to a row).
- **(d) makes the customer-facing wording literally true.** The public page already answers an expired link with *"Dieser Link ist abgelaufen … senden wir Ihnen gerne einen neuen Link zu."* A superseded link **is** expired, so the honest message and the accurate message are the same message, with no new state to map.

**Consequence:** multiple `TokenLinks` rows per Angebot are now expected, with **at most one usable** (`UsedAt IS NULL` and not expired). Old rows are kept.

### Part 2 — No state transition, and the `Sent`-only check lives in the handler

Re-issuing changes no aggregate state: the Angebot stays `Sent`, the Lead stays `AngebotSent`, and **`SentAt` is not updated** — it records the original send, and each re-issue is recorded in the audit trail instead.

That leaves "only while `Sent`" with nowhere Domain-shaped to live. `CLAUDE.md` §6 forbids a handler inspecting an aggregate's state field, on the grounds that it should call the Domain method and let it throw — **but there is no mutator to call**, because nothing about the Angebot changes. The alternative, a public `Angebot.EnsureResendable()` probe, is precisely the read-only precondition method D29 rejected for `Inspection.IsEditable`: Domain surface grown to answer a question no mutator asks.

**Decision: the check lives in the handler and throws `ConflictException`, recorded here as a deliberate, reasoned exception to §6 rather than an oversight.** The rule §6 protects — *don't duplicate a guard the Domain already enforces* — is not in play, because no Domain guard exists to duplicate.

### Part 3 — Serialising concurrent re-issues, and a flaw caught in review

**The first design was wrong, and the way it was wrong is the lesson.** It claimed that D96's `UsedAt` concurrency token already serialised two simultaneous re-issues. It does not. EF Core puts a token's *original* value in the `WHERE` clause, and a re-issue never writes `UsedAt` — so both concurrent operations issue `WHERE Id = @id AND UsedAt IS NULL`, both match, both commit, and **two usable credentials exist**. The invariant Q3 states would have been violated by the very mechanism claimed to protect it.

`UsedAt` does gate *decision-versus-re-issue*, because the decision writes it. It gates nothing between two writers that both leave it alone. **The guarantee comes from the column the operation actually changes, never from the presence of a token on the row** — the sharpened form of the rule `CLAUDE.md` §21 already states as "the question is not 'does a guard exist' but 'what happens when two callers pass it at the same time'".

**Alternatives considered:**

- **A pessimistic row lock** on `Angebote` (`UPDLOCK, HOLDLOCK`) inside the existing transaction API. Satisfies the letter of the invariant and produces the wrong behaviour: re-issues do not conflict, they **chain** — the second waits, then supersedes the first's brand-new link. Exactly one credential survives, but the customer receives two emails and the first link is dead on arrival. It also adds blocking and a deadlock surface for a case that should simply be refused.
- **A unique filtered index**, the only mechanism where the schema itself forbids two live credentials. It cannot be built on today's columns: filtering on `UsedAt IS NULL` alone would forbid the unused-but-expired rows that accumulate legitimately, and expiry is time-relative, so `ExpiresAt > GETUTCDATE()` is non-deterministic and illegal in a filtered-index predicate. A real constraint needs the `IsCurrent`/`RevokedAt` column Part 1 rejected. **Deliberately not adopted in this slice**; the schema model stays as it is.
- **Serializable isolation.** Escalates locking for the whole transaction, invites deadlocks, and still chains rather than refuses unless combined with an optimistic check — so it buys nothing the chosen mechanism does not, at a higher cost.
- **Make `ExpiresAt` an optimistic-concurrency token as well.**

**Final decision:** the last one.

`ExpiresAt` is the column a re-issue writes, so it is the column that can gate one re-issue against another:

```sql
UPDATE TokenLinks SET ExpiresAt = @now
WHERE Id = @id AND UsedAt IS NULL AND ExpiresAt = @originalExpiresAt
```

Both readers see the same original value; the first commits; the second matches **zero rows**; EF throws `DbUpdateConcurrencyException`; `UnitOfWork` translates it to `ConflictException` (D96) and the API answers **409**. Exactly one re-issue wins, and the loser is refused rather than chained.

**The loser's new link is never persisted.** EF wraps the `UPDATE` and the `INSERT` in one batch inside one transaction, so a failed concurrency check rolls the whole batch back — the same property D96 recorded ("EF Core wraps the batch in a transaction and rolls the loser's whole batch back"). The only correction is *which column gates the path*.

**It strengthens the customer path rather than merely preserving it.** With `ExpiresAt` also a token, a decision arriving through a link superseded mid-flight conflicts deterministically instead of committing against a credential that has been replaced. All three interleavings stay correct: the re-issue commits first, so the decision handler's own expiry check answers **410**; the decision commits first, so the re-issue misses on `UsedAt` and answers **409**; genuinely simultaneous, and whoever commits second loses.

**Cost:** migration **#13** with legitimately empty `Up`/`Down`. A non-`rowversion` token is client-side `WHERE`-clause behaviour and changes no schema, but it is recorded in the model snapshot — the identical situation to migration #11, and the same precedent covers it.

### Part 4 — A trap this analysis surfaced

Q2 approves re-issuing a link that has already lapsed naturally. **`TokenLink.Expire()` must therefore always write, even when the link is already expired.** An implementation that "helpfully" skips the write when `IsExpired` is already true would cause EF to issue **no `UPDATE` at all**, the concurrency predicate would not exist, and the serialisation would silently vanish for exactly the case Q2 added. The write is what carries the guard. This is pinned by a test, not by this paragraph.

### Consequences

- `TokenLink` gains `Expire()`; `UsedAt` keeps its single meaning and is never written by a re-issue.
- `TokenLinks.ExpiresAt` becomes an optimistic-concurrency token (migration #13, empty `Up`/`Down`).
- `POST /api/v1/angebote/{id}/resend`, Admin-only, returning `AngebotDto` and **no token** — the credential goes only to the customer's email, exactly as `send` does.
- `PermissionMatrix.md` §4 gains "Resend Angebot link — Admin **F**"; `Architecture.md` §5.2 gains the endpoint; `ERD.md` records that multiple rows per entity are expected with at most one usable; `StateMachine.md` records that re-issue causes **no** transition, because silence there would read as an omission.
- The invariant is guaranteed by application-issued predicates rather than by a schema constraint. A future writer bypassing the aggregate could still violate it; closing that needs the filtered index above, which is a deliberate non-goal here.
- **`NotificationRetryExecutor` needs no change, and that is not luck.** It already orders token links `CreatedAt DESC, Id DESC` and takes the first, with a comment stating that one link per entity is true "in practice" but unenforced, and it already refuses an expired or used link. This slice makes that foresight load-bearing, so a test pins it.

---

## D100 — Legal Pages and Company Identity: a Mechanism That Refuses to Invent Its Own Content

**Problem:** SRS **FR-1.4** requires the Website to include an Impressum and a Datenschutzerklärung, and Phase 11 **Q7** requires that no company name, address, contact detail, legal text or logo be invented. Those two pull in opposite directions: the requirement wants pages, the constraint forbids their content. Slice 7 resolves it by building the mechanism and treating the content as a deployment input — the same split `Email:FromAddress`, `Email:AdminRecipients` and `TokenLink:PublicBaseUrl` already use (SRS OQ-3b), and the split `CompanyIdentityOptions` was written for in Slice 2 but never completed.

**Verified before designing, not assumed.** Running the published Website confirms `/` and `/Privacy` still serve the untouched ASP.NET template, `/Error` renders the legacy `_Layout` (its title format `… - RenoTrack.Website` is that layout's, not the customer layout's), and `/impressum`, `/datenschutz` and three other spellings all return 404.

### Part 1 — Absence means 404, never an empty page

**Alternatives considered:** (a) Ship the routes always, empty until content arrives. (b) Ship them with placeholder text. (c) **Expose a route only when its content is configured; 404 otherwise, and render no link to it.** (d) Fail startup when content is missing.

**Final decision:** (c).

**Why chosen:**

- **(b) is exactly what Q7 forbids**, and `/Privacy` already demonstrates the failure: an English placeholder that *presents itself* as a privacy policy has been live on the customer-facing origin since the project was scaffolded. It is worse than a 404, because a 404 cannot be mistaken for a policy.
- **(a) fails the same way more quietly.** `_CustomerLayout` already records the reasoning — a link to an empty legal page is worse than no link — and an empty `<main>` is the failure mode that screenshots as correct. This is the shape of the Phase 10 appointment-column defect (`CLAUDE.md` §23): a feature that is dead but renders plausibly.
- **(d) would block development and QA on copy that has not been written**, and contradicts the wiring-versus-content distinction `CompanyIdentityOptions` already states: wiring absent must fail startup, content absent must not.
- **(c) makes the untruth unrepresentable.** There is no state in which the site offers a legal page that says nothing. Absence is reported once at startup as a warning naming the key, matching the existing `CompanyIdentity:DisplayName` warning.

**Consequence, stated rather than hidden:** **FR-1.4 is not closed by Slice 7.** The slice delivers the mechanism; the requirement is met when real content is supplied. The closure record must distinguish "Slice 7 implementation complete" from "FR-1.4 formally pending real content input" and must not mark the requirement green on the strength of the mechanism alone.

### Part 2 — Structured, encoded content; `Html.Raw` stays absent

Legal text needs headings, paragraphs and links, which is the usual argument for rendering stored markup raw. **Rejected.** `CLAUDE.md` §24 states `Html.Raw` appears nowhere on a customer page, and the rule survives intact: the content is modelled as a constrained structure (headings, paragraphs, links) whose every dynamic value is rendered through Razor's encoding `@`-expressions.

The tempting counter-argument — that a deployment-supplied file is trusted, unlike Inspector-typed free text — is true about *provenance* and irrelevant to *risk*: an operator pasting text from a lawyer's Word document is still a paste, and the first raw-rendering exception is what makes the second one arguable. The cost is real and accepted: the content format cannot express arbitrary markup. That is a constraint on copy, not a defect.

### Part 3 — The customer's quote page links the legal pages

`_CustomerLayout` deliberately carries no navigation: *"every link on it is a chance for the customer to lose the page they were sent to"*, and its own comment reads `PermissionMatrix.md` §7 as granting a token holder only view and decide. **The matrix says slightly more than that**, and the difference is what licenses this exception: its first row grants "Browse public website" to the Lead/Customer as well as to an anonymous visitor. A link to a public legal page therefore implies no permission the holder lacks, which was the layout comment's actual objection. The legal pages are the one exception to the no-navigation rule, on the Product Owner's decision, and three existing properties make it safe rather than merely acceptable:

- **The links carry no token**, so `TokenExposure`'s narrowed rule — the credential may appear only inside an `href` under `/angebot/` — holds unchanged and is what proves it.
- **`Referrer-Policy: no-referrer` is applied site-wide**, so clicking one hands the token URL to nobody. This is why that header is a boundary and not hygiene.
- **BR-4 makes the round trip safe.** A token link is single-use for *decisions* only; viewing stays open, so navigating away and back re-fetches a page that still works, decided or not.

A legal route has no `token` route parameter, so `CustomerSecurityHeaders` gives it the baseline headers and correctly withholds `Cache-Control: no-store` and `X-Robots-Tag` — a public legal page *should* be cacheable and indexable. That falls out of keying the strict rules on a route parameter rather than a path list; a test pins it rather than trusting it.

### Part 4 — The scaffold, and the error page a customer can actually reach

The ASP.NET template pages are removed: `/Index`, `/Privacy`, the legacy `_Layout` and the Bootstrap/jQuery assets no longer needed. This is **not** building Phase 13's marketing site (Q6 defers A1/A2, and that stands) — it is deleting something that should never have shipped on a customer-facing origin.

`/Error` is included because it is customer-reachable: an unhandled exception on `/angebot/{token}` re-executes into it, and today it renders the legacy layout with jQuery and Bootstrap `<script>` tags, English copy, links into the template site, and a Request ID. Every one of those contradicts a rule this project already holds — no script element on a customer page, German only (Q8), and nothing internal reaching the customer (§24's rule that the API's own `detail` never does). It becomes a customer-safe German page on the customer layout with no scripts and no internal identifiers, keeping the existing security baseline.

**Not in scope, deliberately:** the two names for the company. `Email:FromDisplayName` is required and signs every customer email; `CompanyIdentity:DisplayName` is optional and heads the quote page. Nothing makes them agree, and a deployment can sign mail as one company and head the page as another. They are not unified here — they serve different processes, and D71's precedent is that two audiences are two settings — but the deployment note must state that they name the same company, and Slice 8's end-to-end run is where that is checked.

---

## D101 — ASP.NET's Request Scope Carried the Customer Token Into the Windows Event Log: Suppress the Scope Per Provider, Restore the Activity Separately

**Problem:** Phase 11 Checkpoint 4 found a real credential disclosure in **both** applications, and it was found by reading a log, not by a test. For every request, ASP.NET Core's hosting layer opens a logging scope (`HostingLogScope`) that holds exactly two values, `RequestId` and `RequestPath`. On `/angebot/{token}` (Website) and `/api/v1/public/angebote/{token}` (API) that path **is** the customer's credential. Every entry logged while such a request runs carries it, from any category and at any level, in the scope rather than the message. The existing protections could not see this:

- `Microsoft.AspNetCore: Warning` hides the hosting *request lines*, not the scope, which rides on warnings and errors from other categories.
- `RouteDiagnostics` (D59 and `CLAUDE.md` §22) redacts the API's own messages and ProblemDetails `instance`, but the framework creates the scope **before routing runs**, so redaction never reaches it.
- Every log assertion in the test suites captured formatted messages only.

**Root cause of the disclosure, not just the exposure.** On Windows, `WebApplication.CreateBuilder` registers the **EventLog** provider by default. It writes scopes into the event text, and the host gives it its own provider-specific filter rule, Warning and above. With the shipped configuration and nothing misconfigured, every warning or error during a token request was written to the machine's **Application event log** as `RequestPath: /angebot/<token>`. Examples are the API client's 503/timeout paths on the Website, the API's mapped 404/410/409, and `LoggingNoOpEmailSender`'s delivery warning. On the development machine the log held **169** such entries from two weeks of test runs and the Checkpoint 3 manual E2E, including entries from `ProblemDetailsExceptionHandler`, whose *message* was already redacted.

**Alternatives considered:**

- (a) Document "no sink may include scopes" and change nothing. **Rejected**: the default Windows host already violates it.
- (b) Remove the EventLog provider. **Rejected**: it closes one sink and leaves every other scope-writing sink exposed (JSON console, OpenTelemetry, Application Insights).
- (c) A provider-less `AddFilter("Microsoft.AspNetCore.Hosting.Diagnostics", LogLevel.None)`. **Rejected, and proven insufficient** by mutation: a provider-specific rule always beats a provider-less one whatever its category, so EventLog's own rule keeps its hosting logger enabled and the scope alive.
- (d) Decorate every provider's scope provider to redact `RequestPath`. **Rejected** as far more machinery than the problem needs, and it would need to know which routes carry a token at a point where routing has not run.
- (e) **Chosen:** suppress the hosting logger for every provider, and restore the request Activity with a listener.

**Final decision:** (e), in two parts, duplicated in both applications because the Website references no backend project (`CLAUDE.md` §1).

1. **`HostingRequestScopeSuppression`** (`Security/`), an `IPostConfigureOptions<LoggerFilterOptions>`. It adds `Microsoft.AspNetCore.Hosting.Diagnostics` → `None` as a provider-less rule **and** one provider-specific rule per registered `ILoggerProvider`. ASP.NET creates the scope only inside `if (_logger.IsEnabled(LogLevel.Critical))` on that category, verified against `HostingApplicationDiagnostics.cs` on `release/10.0`, so once the logger is off for every provider the scope is never created. Because it is **post-configuration**, its rules come after every rule read from `appsettings.json` or the environment. Among rules of equal specificity the later one wins, so **no configuration value can re-enable it**, including one written for the same provider and category.
2. **`RequestActivityTracing`** (`Security/`). Turning the hosting logger off also removed one of ASP.NET's three reasons to create the per-request `Activity`, and nothing supplied the other two, so `TraceId`, `SpanId` and the W3C ProblemDetails `traceId` disappeared too. That was measured, not predicted. One `ActivityListener` restores it: it listens to the `Microsoft.AspNetCore` source only, uses `ActivitySamplingResult.PropagationData`, has no exporter, and is disposed on `ApplicationStopped`. It is registered right after `Build()`.

**Why the listener cannot bring the token back:**

- **Separate branches.** ASP.NET decides Activity creation (`loggingEnabled || diagnosticListener || _activitySource.HasListeners()`) separately from scope creation (`if (loggingEnabled)`). The listener affects only the first and changes no logging rule.
- **Only ids reach logs.** The logger's activity tracking copies `TraceId`, `SpanId` and `ParentId`, which are random hex.
- **Tags stay out of logs.** The Activity's creation tags would include `url.path` only if ASP.NET's OpenTelemetry activity data were opted in; `SuppressActivityOpenTelemetryData` defaults to true. Even then tags reach no log (activity tracking excludes them) and nothing exports them.
- **The sampler reads nothing.** It ignores its input, so it never touches request data.
- **Pinned by a test.** A test asserts the Activity's tags, baggage and names carry no token.

**Consequences, stated rather than hidden:**

- **`RequestId` is gone from log entries, deliberately.** It existed only inside the same framework object as `RequestPath`, and no framework option yields one without the other. **`TraceId` is the per-request correlation key.** The API's ProblemDetails `traceId` is W3C `00-<traceId>-<spanId>-00`, so its trace-id segment is the `TraceId` on that request's log entries, and a test asserts the match. No `RequestId` middleware was added, by Product Owner decision.
- **Hosting's own request start/finish lines are gone.** The shipped `Warning` already suppressed them.
- **Incoming `traceparent` is honoured, and it is caller-controlled.** An anonymous caller can choose the `TraceId` that appears in the API's logs and ProblemDetails. This was ASP.NET's behaviour before this decision and is unchanged by it. **`TraceId`, `SpanId`, `ParentId` and `traceId` are untrusted correlation metadata: never an identity, never an authorization input, and never a value a security decision, rate limit, audit attribution or deduplication depends on.** They are useful for joining log lines and useless as evidence of who sent a request.
- **Configuration is still load-bearing for everything else under `Microsoft.AspNetCore`** (the W4 mutation). Raised to `Information`, MVC's `RedirectResultExecutor` logs `Executing RedirectResult, redirecting to /angebot/<token>` after every customer decision. The suppression is structural for the hosting scope only. **`Microsoft.AspNetCore` must stay at `Warning` or quieter**, and a test fails if `appsettings.json` changes it.
- **The listener is process-wide.** Hosts in one process could create activities for each other, but only if some registered it and others did not. That never happens in normal runs, and it is why the test harnesses read each request's Activity from `IHttpActivityFeature` rather than registering a listener of their own, which would hide the listener's removal.

**Verification:**

- **Tests.** Website `TokenLoggingTests` (45) and API `PublicTokenLogScopeTests` (8) inspect message, exception, structured state **and scopes**. The customer-workflow E2E recorder now records scopes too. Both harnesses add a provider-specific rule re-enabling hosting diagnostics for the capture provider, the shape of EventLog's own rule, so a weaker fix fails on Linux CI and not only on Windows. Negative controls remove the suppression and show the leak, and remove all other providers first so a control never writes to a real sink.
- **Mutations**, each on source byte-restored with a hash check, followed by a clean rebuild:

| Mutation | Result |
|---|---|
| Suppression removed | 29/45 Website, 8/12 API fail |
| Provider-less filter instead | Same as removal |
| `RemoveAllLoggers()` removed | 28/45 fail |
| `Microsoft.AspNetCore` → Information | 3/45 fail |
| Listener removed | Only the 15 Website / 4 API tracing tests fail; every scope test passes |
| `AllData` sampling | Stays green |

- **Windows EventLog**, over a clean full-suite run plus a published Website in Production: **847** events, **565** request-path entries all carrying `TraceId` and `SpanId`. **Zero** entries contain `RequestPath:`, a token-route path, or any probe token. Full suite **2,125/2,125** from a clean Release rebuild.

**What this does not clean up:** entries already written. Event logs on machines that ran either application before this decision may hold tokens. Clearing them is an operator action, not something the application does.

---

## D102 — The Company Content Pack: Isolated Content, Never Configuration Authority

**Phase 13 Slice 1.** Design approved at the Slice 1 gate, including decisions S1-1 to S1-8.

**Problem:** the marketing site presents one company's facts — identity, address, opening hours, service area, services. D100 already rules that no company identity or legal text is committed to this repository, and Phase 13 **Q9** places that content in a separate private repository. The product still has to load it, validate it, and stay usable by another company without a fork.

### Part 1 — Where the content lives, and how it arrives

**Decision:** the content pack is a directory **outside the application and outside this repository**, named by one optional wiring key, `ContentPack:RootPath`. It holds `site.json` (required), `legal.json` (optional) and `brand/` (optional). The JSON files are ordinary configuration JSON, bound to typed options exactly as `LegalContentOptions` already is.

**Alternatives considered:**
- **A custom file reader with its own schema** — rejected. D100 already chose configuration as the content channel. It keeps environment variables and mounted secrets working, and binding, `"//"` comment keys in `.Get<T>()` sections, and fail-at-startup on malformed JSON are all existing, tested behaviour.
- **Committing company content under the repository** — rejected by Q9, and it would amend D100.

**Consequences:**
- Absent `RootPath`, the Website behaves exactly as before.
- A set `RootPath` that is relative, missing, or lacks `site.json` fails startup naming the key.
- Files are never reloaded; content changes take effect on restart.
- With a pack configured, the `/brand` mount serves the pack's `brand/`, and nothing else in the pack is reachable.

### Part 2 — Isolation: the pack contributes content and nothing else (S1-8)

**Problem found at the design gate.** The pack's files sit above `appsettings.json`.
- Loaded with `AddJsonFile`, a `Logging` section in `site.json` could re-enable the Information-level request and HttpClient logging that D101 and `CLAUDE.md` §24 treat as load-bearing token protections.
- A `PublicApi` or `TrustedForwarders` section could redirect a customer's token traffic or widen the forwarder trust list.

"The typed models ignore unknown keys" is no boundary: the application's own options would read those keys.

**Decision:** each file enters through `IsolatedContentPackProvider`, governed by a per-file allowed-root table in `ContentPackSectionPolicy`:

| File | Allowed top-level sections |
|---|---|
| `site.json` | `CompanyIdentity`, `Site` |
| `legal.json` | `Legal` |

1. **Parsed privately.** An inner `JsonConfigurationProvider` is never added to any builder, so the raw file never becomes application configuration.
2. **Validated before exposure.** Startup fails with one message naming the file and every offending section when the file contains:
   - any section outside its allowed roots — product sections (`ConnectionStrings`, `Jwt`, `Email`, `TokenLink`, `Logging`, `PublicApi`, `TrustedForwarders`, `ContentPack`, `AllowedHosts`, …), the other file's section, or a top-level `"//"` comment key;
   - an allowed root that is a scalar or an empty object;
   - no allowed section at all.

   An absent optional file contributes nothing; a present-but-empty one is refused.
3. **Filtered by construction.** Only keys under an allowed root are copied into the provider's data.
4. **Flattened keys are judged, not JSON shape.** A property literally named `"Logging:LogLevel:Default"` is caught at the root.
5. **Messages name files and sections, never values.** Section names are stripped of control characters and truncated.

Roots compare case-insensitively, because configuration keys do.

**Precedence (S1-4, amended by S1-8):** the pack's sources go directly after the last file source (`appsettings*.json`, user-secrets). The result is command line > environment variables > **pack** > user-secrets/appsettings. The position comes from the last *file* source, not the first environment source, because `WebApplication.CreateBuilder` registers `DOTNET_`/`ASPNETCORE_`-prefixed host environment sources *before* the JSON files. Given isolation, this precedence governs content sections only.

**Verified beyond the suite by mutation runs on the finished implementation:**

| Mutation | Tests that fail |
|---|---|
| Provider made equivalent to `AddJsonFile` (no validation, no filter) | 21 |
| Validation removed from the provider, filter kept | 21 |
| `Filter` passes every key through | 1 — the filter's own unit test |
| Single-source guard removed | 3 |
| Pack inserted at top precedence | 3 |

**One residual gap, stated rather than hidden — accepted as documented by the Tech Lead; no test-only seam is to be added:** removing *only the provider's call* to `Filter`, with validation kept, fails no test. That is inherent, not an oversight — while validation holds, filtering removes nothing, so the call's absence can't be observed from outside. The filter is proven at function level. Detecting the missing call would need a test-only seam in the provider, which was not added without a decision.

### Part 3 — One identity, extended in place (S1-1, S1-3)

`CompanyIdentityOptions` gains `OwnerName`, `Address`, `OpeningHours`, `OpeningHoursNote` and `ServiceArea` — not a second marketing identity. The token pages and the marketing site read one identity, or entity consistency breaks before a page exists.

Format rules now apply to **every** deployment:
- **`ContactPhone`:** international — `+`, country code, digit groups separated by single spaces, 8–15 digits — so `tel:` links and later structured data derive from one spelling.
- **`ContactEmail`:** exactly one plain address.
- **Text fields:** control characters refused, with length limits.
- **Address:** whole or absent, with an ISO 3166-1 alpha-2 country code.
- **Opening hours:** fixed `HH:mm` spans on English day names, no day in two blocks. "By appointment" belongs in `OpeningHoursNote`, which is never published as machine-readable hours.
- **Service-area places:** `City` or `Region`.

### Part 4 — The marketing site's switch (S1-2, S1-7)

`SiteOptions` carries `PublicBaseUrl` and `Services`.

**The site is enabled exactly when `PublicBaseUrl` is set.** It must then be an HTTPS origin with no path, query, fragment or user information. `DisplayName`, `ContactPhone`, `ContactEmail`, `Address` and at least one service become required, and every missing key is named in one message.

**Services are validated whenever supplied:**
- slug matches `^[a-z0-9]+(-[a-z0-9]+)*$` and is unique;
- name is unique ignoring case;
- summary is required;
- at least one non-blank offering.

Without `PublicBaseUrl` the site is disabled, one startup warning says so, and the token and legal pages are unaffected — D100's "absence means the route does not exist", applied to a whole site.

Only fields with a consumer in Slices 2–4 exist. Statements, media, FAQ, inquiry service types, map settings, robots rules, content version and gated legal facts arrive with the slices that render them.

### Part 5 — Lists come from exactly one source (S1-5)

.NET configuration merges arrays **by index** across sources, silently. `Site:Services`, `CompanyIdentity:OpeningHours` and `CompanyIdentity:ServiceArea:Places` must each come from exactly one provider, or startup fails naming the providers. Scalar overrides — an environment variable correcting one phone number — stay allowed.

### Part 6 — What stays out of this repository (S1-6)

- **Fixtures:** two fictional companies with reserved `.test` domains and `+49 000` numbers, enforced by a test.
- **Forbidden-name variants:** the addendum's check can't hold a real company's spellings here without breaking D100. The product repository ships the *mechanism* (Slice 10); the company's list lives in its content repository.
- **Cross-application consistency:** `Site:PublicBaseUrl` should match the API's `TokenLink:PublicBaseUrl` origin, as `CompanyIdentity:DisplayName` should match `Email:FromDisplayName`. The two applications can't check each other, so this is a documented deployment check.

---

## D103 — The Marketing Site Shell: Startup-Composed, Endpoint-Decided, Never on a Token Route

**Phase 13 Slice 2.** Approved at the Slice 2 gate, decisions S2-1 to S2-9.

**Problem:** the marketing site needs its own layout, security headers, canonical addresses, typography, theme and 404 page. It shares an application — and two pages, the Impressum and the Datenschutzerklärung — with the customer token pages, whose rules (`CLAUDE.md` §24, D97–D101) must not move by a byte. A token-only deployment must also behave exactly as before.

### Part 1 — Marketing metadata: a startup convention, never an attribute (S2-9)

**Decision:** `MarketingPageMetadata` is a sealed, non-attribute marker. The only code that adds it is `MarketingPageConvention`, a Razor Pages page convention over one list of page paths. `Program.cs` registers the convention **only when `Site:PublicBaseUrl` is set**. When the site is disabled, no endpoint in the application carries the marker (pinned by enumerating every endpoint).

**Every request-time marketing behaviour decides from the matched endpoint alone** — `HttpContext.IsMarketingPage()`:
- the marketing security headers;
- the canonical-path redirect;
- the layout choice of the two shared legal pages;
- the not-found page's own "render or bare 404".

No consumer reads configuration per request. Pipeline pieces that have no endpoint to consult (404 re-execution, host redirect) are registered or not at startup, with the canonical origin captured then.

A test swaps the registered `SiteOptions` for a disabled instance after composition and proves headers, layout and redirects still follow the metadata. A mutation that re-reads the options in the headers middleware fails that test.

**Alternatives considered:**
- **An attribute on page models.** Rejected: a page could declare itself a marketing page, and a stray attribute could land on a token page.
- **An attribute plus a request-time `IsEnabled` check.** Rejected at the design gate: behaviour would depend on configuration read per request.

**Never on a token route — two independent startup guards:**
1. the convention refuses any page path under `/Angebot`;
2. `MarketingPageGuard` scans the built endpoints before `app.Run()` and fails naming the route pattern when an endpoint carries the marker *and* a route parameter named `token` (case-insensitive).

The second guard keys on the same parameter rule as `CustomerSecurityHeaders`, so it also covers token routes nobody has written yet.

### Part 2 — Headers

Endpoints with the marker send:
- `Content-Security-Policy: default-src 'self'; script-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()`

`connect-src 'none'` goes beyond the originally proposed string, closing the fetch channel `default-src 'self'` would leave open. The site-wide baseline (`nosniff`, `X-Frame-Options`, `Referrer-Policy`, HSTS) is unchanged. **Token pages get no CSP change in this decision.** Proposing a CSP for them is separate hardening.

### Part 3 — Canonical host and path

**Host:** exactly one alias is redirected — the `www.` counterpart of the canonical host, derived rather than configured. There is no alias for an IP, `localhost` or a single-label host.
- GET/HEAD gets 301; other methods get 308.
- Path and query are preserved on **every route, token routes included**. The token is never re-cased, and the redirect keeps the token route's `no-store`/`noindex`. Nothing is logged.
- **Unknown hosts are not redirected** — refusing them is `AllowedHosts`' job, and redirecting everything non-canonical would bounce health checks.
- `X-Forwarded-Host` is not trusted; the proxy must pass the original `Host`.
- `http://www…` takes two hops (HTTPS redirect, then host).

**Path:** on endpoints with the marker only, GET/HEAD only.
- Upper-case ASCII or a trailing slash gets 301 to the lower-case path without the slash, query preserved.
- A path starting `//` or `/\` is never redirected.

The alias and path rules are unit-tested. Host-level, an escaped `%2F` path never reaches a marketing endpoint, so the protocol-relative guard is unit-proven only — a mutation removing it failed the unit test and no host test.

### Part 4 — The site 404

A custom `UseStatusCodePages` handler, registered only when the site is enabled, re-executes a bodyless 404 into `/nicht-gefunden`:
- **404 only, GET/HEAD only, never from a token route** — narrower than `UseStatusCodePagesWithReExecute`, which would turn a 405 or a bodyless 400 into "not found".
- The page always answers 404, is `noindex`, and never renders the requested path or query.
- Without the marker (site disabled) it returns a bare 404.

POST to an unknown address is untouched: routing answers 405 there, identically with the site disabled.

### Part 5 — Layout, theme, typography

- **Layout.** `_SiteLayout` and partials in `Pages/Shared/Site/`, referenced by full path. The header has the company name as text beside a decorative logo (`alt=""`, since the web logo carries no wordmark) and the phone. The footer has address and contact, opening hours as German ranges with `abbr`, service area, legal links and copyright. There is a fixed "Anrufen" call bar below 768 px. Every fact comes from the content pack; an unconfigured block is omitted, heading included.
- **Mobile phone CTA (accepted at implementation review).** On narrow screens, the fixed mobile call bar is the primary phone CTA; the duplicate header phone CTA is hidden below 768px. The header button is deliberately not shown alongside the bar.
- **Navigation.** `SiteNavigation` lists only pages that exist — none in Slice 2, so no `<nav>` renders, and every future entry must answer 200 (pinned). **The narrow-screen `<details>` navigation is introduced with the first real navigation entries** (accepted deferral at implementation review); no empty mobile menu is built.
- **Head.** Title `<page> | <DisplayName>`; absolute lower-case canonical without query; Open Graph without an image; `noindex` only on non-indexable pages. A marketing page's layout reads a startup snapshot (`MarketingSite`), never `SiteOptions`.
- **Theme (S2-2).** `Site:Theme:PrimaryColor`/`AccentColor` are `#RRGGBB` only. The primary must reach 4.5:1 against white; the accent 3:1 against the effective primary; failures fail startup naming the key. `/site/theme.css` is generated at startup as two custom properties, served with a content-hash URL and `max-age=3600`, and always available (product defaults when unset). No company-authored CSS and no inline style.
- **Typography (S2-3).** Figtree, SIL OFL 1.1, *"Copyright 2022 The Figtree Project Authors"*, taken from `@fontsource/figtree@5.3.0` — Latin 400/600/700 woff2 plus `OFL.txt`, served same-origin, `font-display: swap`, 400 preloaded. Chosen for a clean geometric form, body-size legibility, full German coverage in the Latin subset, and a licence with no Reserved Font Name.

| File | Bytes | SHA-256 |
|---|---|---|
| `figtree-latin-400-normal.woff2` | 11,384 | `8f98dd642986f1fa39c45b89665a57372897c235b36028e0e4a136e43dc5f8ab` |
| `figtree-latin-600-normal.woff2` | 11,544 | `367d713287918784702563518f59239989da815c80d3c7337686b9816635a08b` |
| `figtree-latin-700-normal.woff2` | 11,376 | `7ec4f08d09f91d349917dd6592f6aaae66d8fe1bbd58fa24707961e79236616e` |
| `OFL.txt` | 4,498 | `ee23e6c84000126692e112ff067b456470493349f993ceaa8b4d3766dd6fad5d` |

**Found while implementing:**
- `/css/site.css` is pinned as a removed scaffold asset by `ScaffoldRemovalTests`, so the stylesheet is `marketing.css`.
- `MapStaticAssets` fingerprints stylesheet file names (`/css/marketing.<hash>.css`), so tests match the pattern, not a `?v=` query.

**Found in accessibility QA, before closure.** Print, reduced motion, 200% text-only resize and true 400% page zoom were checked in a real Chromium browser (Edge) over the DevTools Protocol against the published build. The in-app pane can emulate none of them.
- **Print defect, fixed.** The printed PDF showed the footer's phone, email and legal links white on the background print removes. The print rule `.site-footer a` lost on specificity to the screen rule `.site-footer .site-footer-link`. The print rule now names the specific selector, pinned by a test; after the fix every footer link prints black.
- **Zoom has to be real zoom.** `--force-device-scale-factor=4` raised `devicePixelRatio` without shrinking the CSS viewport (1256 px), so it is not page zoom. The browser's page-zoom preference at 400% gave the genuine result: a 314 px CSS viewport at `devicePixelRatio` 4, reflowing without overflow. A narrow viewport is not a substitute for either.
- **Reduced motion:** no transition or animation exists in the shell; the rule is in force for future additions.
- **200% text:** no overflow or clipping at 1280 or 375 px.
- **Focus not obscured:** real Tab presses at 400% zoom and 200% text found no focus stop hidden behind the fixed call bar.

## D104 — The Homepage: Company-Authored Title and Copy, Every Section Earned, No Link Ahead of Its Page

**Phase 13 Slice 3.** Approved at the Slice 3 gate, decisions S3-1 to S3-11, with the Tech Lead's two corrections (C1, C2).

**Problem:** the homepage is the first page that is marketing rather than legal. It has to say what the company does, where it works and how to reach it, for people and for search/AI discovery alike. At this point:
- the content model holds identity, services and theme only;
- every page it would naturally link to (services, projects, about, FAQ, inquiry) is built in a later slice;
- no company photo has been approved.

Nothing may be invented, and nothing may link to a page that answers 404.

### Part 1 — Content: `Site:Home`, grown for what this slice renders

| Key | Rule | Renders as |
|---|---|---|
| `MetaTitle` | text ≤ 70; **required once the site is enabled** | the homepage `<title>` and `og:title`, verbatim |
| `Headline` | text ≤ 90; optional | the one `h1`; absent → `CompanyIdentity:DisplayName` |
| `Subheadline` | text ≤ 160; optional | hero lead, `meta description` and `og:description`; absent → none of them |
| `Advantages[]` | none, or 2–6 `{ Title ≤ 60, Text ≤ 200 }` | "Ihre Vorteile" section; absent → no section |
| `Process[]` | none, or 2–6 `{ Title ≤ 60, Text ≤ 200 }` | "So läuft es ab" ordered list; absent → no section |

- **Shape rules** are those of all pack text: single line, no control characters, bounded, and a supplied-but-blank value refused. Messages name the key, never the value. Malformed content is refused on a disabled site as well.
- **Both lists are single-source lists** (`ContentListSourceGuard`), for the same index-merge reason as `Site:Services`.
- **C1 — the title never falls back to the company name.** A homepage titled only with the company name tells a searcher, or an AI system summarising the page, nothing about what the company does or where. The title is therefore company-authored content, and an enabled site without it fails startup, named in the same single message as every other missing key. The real value lives in the company's private content pack. Fixtures use fictional values.
- **The `h1` may fall back to the name; the title may not.** A heading is read in the context of the page around it, while a title is read alone in a result list.
- **Headings and button labels are product copy** ("Leistungen", "Ihre Vorteile", "So läuft es ab", "Kontakt aufnehmen", "Anrufen", "E-Mail schreiben", "Inhaber"). They make no claim about any company.
- **Truth stays in the content repository.** `CONTENT_PACK.md` §6 lists what the title, headline and lists must not claim without verification: superlatives, prices, "kostenlos", response times, ratings, counts, certifications, keyword or city chains.

**Alternatives considered:**
- **A code-derived title** (services plus places). Rejected: keyword-shaped, and a generator is a second author of company copy.
- **Code-defined process steps.** Rejected (S3-5): wording such as "kostenlose Besichtigung" is a company claim, and neutral wording says nothing.

### Part 2 — The page

- **`Pages/Startseite` with `@page "/"`**, never `Index`: the explicit template replaces the page-name route, so `/Index` and `/startseite` do not exist and the homepage has one address. It becomes marketing only through `MarketingPageConvention`.
- **Its page model returns a bare `NotFound()` when the endpoint carries no marketing metadata**, so a token-only deployment keeps the bare 404 at `/` that `ScaffoldRemovalTests` pins.
- **Section order:** hero → services → advantages → *(projects teaser, Slice 5)* → process → *(about and FAQ teasers, Slice 6)* → contact.
- **Services (S3-3):** every entry in pack order, name and summary only. Offerings belong to the service page. **Not linked until `/leistungen/{slug}` exists (Slice 4).**
- **C2 — the owner line reads `Inhaber: {OwnerName}`.** It is rendered in the advantages section when both are present. "Ihr Ansprechpartner" was rejected: it asserts the person's role as the visitor's direct contact, which no field states. "Inhaber" restates the identity field exactly.
- **Conversion points in this slice are `tel:` and `mailto:` only:**
  - hero, with the phone button hidden below 768 px where the fixed call bar is the phone CTA (S3-2, D103);
  - the contact section, phone button at every width, because it sits in the page flow (S3-6);
  - the existing header, call bar and footer.

  "Angebot anfragen" arrives with its route in Slice 8.
- **Contact actions stay understandable on paper.** A link cannot be followed in print, so each prints as the information it stands for: "Anrufen: <phone>" (revealing its visually hidden prefix) and "E-Mail schreiben: <address>". The address travels in a `home-print-only` span that is `display: none` on screen, so the visible label and accessible name are unchanged. Only the fixed call bar is hidden on paper. A first implementation hid the buttons and relied on the footer; that was rejected at pre-commit review as a deviation from the approved design, and the correction is pinned by tests.
- **No reviews, ratings, testimonials, counters, badges, prices or images.** The hero is text on the primary colour (S3-1). The approved-photo requirements for Slice 5 are frozen in `PHASE13_PROGRESS.md` §5c.

### Part 3 — Shell changes

- **`SitePage.SetDocumentTitle`:** the head renders a page-set document title verbatim. Every other page keeps `"{Title} | {DisplayName}"`, pinned by a test.
- **`SitePage.SetFullWidth`:** the layout omits its content container for a page that draws full-width bands. Pages that do not ask are unchanged.
- **Navigation (S3-7):**
  - `SiteNavigation.Primary` is `[Startseite → /]`, a plain list at every width, with `aria-current="page"` on the current entry;
  - the brand links to `/`;
  - **the narrow-screen `<details>` menu is introduced when there are several real primary entries**, not for one.
- **`MarketingSite` carries the startup snapshot of `Home` and `Services`**, so the page never reads `SiteOptions` per request.

### Part 4 — What deliberately did not change

- `_CustomerLayout`, every token route, their headers, logging and tests.
- CSP, cookies (the homepage has no form and sets none) and fonts.
- No JavaScript, no third-party request, no new package, no migration, no project outside `RenoTrack.Website`.

**Found while implementing:**
- **Four Slice 2 tests pinned "no homepage yet"**, and the approved design necessarily changes each one:
  - the exact marketing page-path list;
  - the exact set of marked endpoints;
  - `/` as an unknown address answering the site 404, now `/index`;
  - the empty primary navigation, now "only pages that exist".

  Each was updated to the Slice 3 state with its intent kept. None was deleted.
- **`ContentListSourceGuard` holds an explicit list**, so the two new lists had to be added to it. The design had assumed they were covered automatically.

**Found in browser QA, before closure** (headless Edge over the DevTools Protocol, against the published build, D103's method). Both defects were invisible to the test suite and are now pinned by tests.
- **The first navigation entry squeezed the brand.** At 200% text and 375 px, flex shrinking narrowed the brand link until the company name wrapped almost character by character, about 1,100 px tall. The header now wraps (`flex-wrap: wrap`), and the brand claims a basis (`flex: 1 1 10rem`). After the fix the brand is 128 px tall there, and at normal text size the header stays one 73 px row from 320 to 1920 px.
- **Focus stopped behind the call bar.** At true 400% zoom, a real Tab press scrolled the contact section's "E-Mail schreiben" button to 155–202 px against a call bar starting at 177 px. `scroll-padding-bottom` below 768 px now reserves the bar's height, and every focus stop clears it. Slice 2's footer-only page never had a focusable element low enough to expose this.

## D105 — The Service Pages: One Real Page per Service, Matched Exactly, Titled by the Company

**Phase 13 Slice 4.** Approved at the Slice 4 gate, decisions S4-1 to S4-13, with the Tech Lead's three implementation guardrails (exact slug comparison; shared partials must keep semantic structure; no company-specific literal in production code).

**Problem:** the service pages are the site's main sales pages: what the company does in a trade, what that covers, where, and how to get in touch. They must:
- be reachable from the homepage without a dead link;
- serve any company's services from its content pack;
- give search and AI systems one clean, factual, self-canonical page per real service, with no doorway or town pages;
- stand as finished text-only pages, because approved photography arrives only in Slice 5 and may never exist for some services;
- leave every token-route protection untouched.

### Part 1 — Routes and lookup (S4-1, guardrail 1)

- **`Pages/Leistungen` with `@page "/leistungen"`, `Pages/Leistung` with `@page "/leistungen/{slug}"`.** Never `Index`, for `Startseite`'s reason: explicit templates replace page-name routes, so `/leistung` and `/leistungen/index` are not addresses of these pages. Both become marketing pages only through `MarketingPageConvention`, and both return a bare `NotFound()` without the metadata.
- **The slug is looked up through `MarketingSite.FindService`, a dictionary built once at startup with `StringComparer.Ordinal`.** There is no case folding, trimming, transliteration, closest match or fallback. An unknown slug is a bodyless 404, which the site's not-found page renders without echoing the address.
- **Upper-case and trailing-slash addresses never reach the lookup:** D103's canonical-path redirect answers them with a 301 first. That same redirect makes a case-insensitive lookup invisible to every host-level test, so the ordinal contract is pinned on `FindService` itself, including under the `tr-TR` culture. A mutation to `OrdinalIgnoreCase` fails exactly those unit tests.
- **`LeistungModel` resolves `MarketingSite` from request services after the marketing check.** The snapshot is registered only when the site is enabled, so it cannot be a constructor dependency of a page that also exists on a token-only deployment.
- **Slug stability is the company's responsibility and is documented, not engineered:** a changed slug's old address answers 404. Redirects from previous slugs are out of scope. Slice 8's inquiry flow will use the same key.

### Part 2 — Content (S4-2 to S4-5)

| Key | Rule | Renders as |
|---|---|---|
| `ServicesPage.MetaTitle` | ≤ 70; **required once enabled** | overview `<title>`/`og:title`, verbatim |
| `ServicesPage.Headline` | ≤ 90; optional | overview `h1`; absent → "Leistungen" |
| `ServicesPage.Intro` | ≤ 160; optional | overview lead and meta description |
| `Services[].MetaTitle` | ≤ 70; **required once enabled** | service `<title>`/`og:title`, verbatim |
| `Services[].Headline` | ≤ 90; optional | service `h1`; absent → `Name` |
| `Services[].MetaDescription` | ≤ 160; optional | service meta description; absent → none |
| `Services[].Sections[]` | none or 1–4 `{ Heading ≤ 80, Paragraphs[1–4 × ≤ 600] }` | descriptive blocks |
| `Services[].Offerings[]` | existing rules, **now at most 12** | "Leistungsumfang" |

- **S4-2 — no generated titles.** D104 C1's reasoning applies with more force here: a service page is where a "trade + region" search lands, and `"{Name} | {company}"` says neither. Every missing title is named in the existing single startup message.
- **`Summary` is not the meta description.** At up to 300 characters it is too long for one, and code never shortens company copy.
- **S4-5 — unique titles and descriptions.** Across the homepage, the overview and every service, `MetaTitle`s must differ, and so must every supplied description (`Home.Subheadline`, `ServicesPage.Intro`, `Services[].MetaDescription`). Values are trimmed and compared ignoring case. The refusal names both keys and never the text. This is checked whenever content is supplied, enabled or not, and prepares Slice 10's crawl rule.
- **Nested lists** (`Offerings`, `Sections`, `Paragraphs`) sit under `Site:Services` and are covered by the existing single-source guard. Slice 3 had assumed its lists were covered and was wrong, so this was verified with startup tests rather than assumed.

**Alternatives considered:**
- **Optional service titles falling back to `"{Name} | {DisplayName}"`.** Rejected at the gate: fewer required keys, but a title with no region, on exactly the pages whose purpose is regional discovery.
- **A per-service service area.** Rejected: it invites town pages. The company's `ServiceArea` is shown on every service page instead.

### Part 3 — The pages

- **Overview:** breadcrumb → hero (`h1`, intro, "Einsatzgebiet", phone and email actions) → one linked card per service (`h2`) → contact section.
- **Service page:** breadcrumb → hero (`h1`, `Summary`, "Einsatzgebiet", actions with the email subject "Anfrage: {Name}") → "Leistungsumfang" → `Sections` → *(Slice 5 photos)* → contact section → "Weitere Leistungen" (every other service, `h3` cards under its `h2`; omitted for a single-service site).
- **Homepage:** its service cards link to their pages, and "Alle Leistungen ansehen" links to the overview.
- **Navigation** gains "Leistungen". It stays a plain list, because two entries are not several (S4-7). `aria-current` stays exact-match, and on a service page the breadcrumb carries the location.
- **Footer** gains a "Leistungen" navigation block linking every service from every page (S4-8). From 1280 px the footer grid fits every configured block in one row.
- **Breadcrumb (S4-10):** a `nav` labelled "Pfadnavigation" with an ordered list. The current page is text marked `aria-current="page"`, never a link to itself. Separators are drawn by CSS. Slice 10's `BreadcrumbList` must agree with it.
- **Cards:** one link per card, on the heading, stretched over the card by a pseudo-element, with no repeated "Mehr erfahren". The link keeps its focus outline, and the card repeats it via `:has(:focus-visible)`.
- **Email subject (S4-9)** is percent-encoded whole with `Uri.EscapeDataString`, so a name containing `&`, `?`, `#` or `%` cannot add a `body`, `cc` or fragment.
- **No image, placeholder or empty frame.** The text-only page must read as finished.

### Part 4 — Shared markup without weakened structure (S4-6, guardrail 2)

- **Partials:** `_ServiceCards`, `_ContactSection`, `_Breadcrumb` and `_HeroActions`, under `Pages/Shared/Site/`, referenced through `SiteLayout` constants.
- **A partial never fixes a page-specific choice.** `_ServiceCards` takes its heading level (validated 2 or 3), `_ContactSection` takes its heading id, and `_HeroActions` and `_Breadcrumb` carry no id at all. Heading levels are written as two branches, not a computed tag name, which would need `Html.Raw`.
- **Shared classes were renamed from `home-*` to `page-*`.** Only the owner line and the process steps, which exist on the homepage alone, keep `home-*`. The 33 homepage test assertions on class names were updated with intent kept. Homepage ids (`home-title`, `home-services`, …) are unchanged.
- **`PageSemanticsTests` proves the guardrail on every marketing page,** with a full pack and a minimal one:
  - ids are unique, and every `aria-labelledby` resolves;
  - there is one `h1`, it comes first, and no heading level is skipped;
  - there is one `header`, `main` and `footer`, and every `nav` is named with no shared name;
  - each page's exact heading outline is pinned.

  A self-test proves the checker catches each defect it claims to.

### Part 5 — What deliberately did not change

- `_CustomerLayout`, every token route, their headers, logging and tests.
- CSP, cookies, fonts, `Program.cs`.
- No JavaScript, no third-party request, no package, no migration, no project outside `RenoTrack.Website`.
- **No company literal in production code (guardrail 3).** Every service word, title and description comes from the pack. The fixed labels are product copy.

**Found while implementing:**
- **A Slice 1 test's "not served" marker stopped being unique.** `Pack_files_outside_the_brand_directory_are_never_served` asserted the 404 body lacked "Testleistung". Once the footer linked every service, the site 404 legitimately contained it. The marker became text found only in the raw pack files (the fixture comment and the `"Offerings"` key), with the intent kept.
- **A test expectation was too broad, not the code.** The mailto-injection test first asserted the page contained no `?body=` anywhere. The service name is also visible text (h1, breadcrumb), correctly encoded. The assertion was narrowed to the `mailto:` attributes (CLAUDE.md §14).
- **`--list-tests` undercounts.** Theories whose data is not serializable are listed as one case but executed per row, so class counts were measured with filtered runs.

**Found in browser QA, before closure** (headless Edge over the DevTools Protocol, against the published build, D103's method). Both defects were invisible to the test suite and are now pinned by tests and by mutations that revert them:
- **A section heading widened the page.** At 200% text and 375 px, "Leistungsumfang" in the `inline-block` `.page-section-title` was wider than the viewport. `hyphens: auto` did not break it, because hyphenation depends on the browser having a dictionary. The heading now has `max-width: 100%` and `overflow-wrap: anywhere`.
- **A long service name widened the footer.** With the five-service fictional pack, 200% text at 375 px overflowed through the new footer services column: a bare `1fr` grid track cannot shrink below its longest word. The one-column track is now `minmax(0, 1fr)`, and footer links wrap.
- **Accepted, not changed:** a very long single-word service name can break mid-word in a narrow footer column at wide screens. Real service names are short, and the alternative is overflow.

## D106 — Photos: Verified Derivatives, Served by Allowlist, Prepared Offline

**Phase 13 Slice 5a (media foundation).** Approved at the Slice 5 gate, decisions S5-1 to S5-15, with the Tech Lead's two corrections: byte budgets frozen only after real-media validation (S5-11), and the alt-text wording. Slice 5b (projects) is designed but not part of this decision.

**Problem:** the site needs authentic company photography, which is what makes a renovation company's website credible. It must stay:
- **Truthful:** only owner-approved photos of the company's own work.
- **Private:** source photos carry GPS coordinates and may show people, house numbers or customers' homes.
- **Honest about coverage:** strong material exists for one service, little or none for the others.
- **Reusable:** no company's photo or approval record belongs in the product repository.

### Part 1 — The boundary: source, register, derivative (S5-4, S5-9)

- **Source photos never enter any repository and the application never reads them.** An offline tool, `tools/RenoTrack.MediaPrep`, turns each approved source into published derivatives. It runs on an operator's machine against the company's private content repository.
- **Approval, consent and the privacy checklist live in a private register.** The pack carries only `SourceRef`, an opaque reference into it, which is shape-checked, never rendered and never logged. The application cannot know whether an approval is real, and does not claim to.
- **The pack's `media/` holds derivatives only**, named `{Id}-{480|960|1600}.{webp|jpg}` and optionally `{Id}-og.jpg`. A replacement photo is a new id.

**Tool:**
- **Stack and output:** SkiaSharp 4.152.0 pinned exactly; the Linux native assets are for CI. Output is byte-reproducible per platform.
- **Pipeline:**
  1. decode to sRGB;
  2. **apply EXIF orientation first**;
  3. crop to the operator's explicit rectangle (3:2 content, 1200:630 social; one pixel of rounding tolerated);
  4. downscale only, by 2× box halvings then one Mitchell cubic resample;
  5. encode WebP lossy quality 80 and JPEG quality 82, 4:2:0 baseline, from pixels with no colour space, so no ICC profile or metadata is written;
  6. verify every file with the Website's own inspector.
- **Safeguards:** it refuses to overwrite a file and refuses to enlarge. **It never fits a byte budget by itself:** an over-budget file is written, reported, and the tool exits with code 3.

**Alternatives considered:**
- **Documented external commands** (libvips/ImageMagick plus exiftool): manual and not reproducible.
- **ImageSharp:** split licence.
- **Runtime resizing:** a request-time dependency and attack surface for no benefit.

### Part 2 — Nothing published unverified (S5-3, S5-5, S5-10, S5-11)

- **`MediaDerivatives.cs`** is the single derivative specification: 480 × 320, 960 × 640 and 1600 × 1067 (3:2) in WebP and JPEG, 1200 × 630 JPEG social, and per-derivative byte budgets. It is linked into the tool, not copied.
- **`ImageFileInspector.cs`** is a hand-written, allowlist-shaped parser, with no image library in the product:
  - **JPEG:** allows only JFIF APP0, ICC APP2, quantisation/Huffman tables, restart interval, frames SOF0–2 and scans. It refuses APP1 (EXIF, XMP), APP3–15 (IPTC, Photoshop), comments, other coding processes and **any byte after EOI**.
  - **WebP:** allows exactly one VP8/VP8L bitstream, with ALPH/ICCP only inside VP8X. It refuses EXIF/XMP chunks (declared or not), the EXIF/XMP/animation flags, unknown chunks and a RIFF size that does not match the file.
  - **GPS lives inside EXIF, so refusing EXIF entirely closes accidental location leaks without parsing it.**
- **`MediaCatalog.Load`**, at startup, for every derivative of every listed item checks that the file:
  - exists under the media directory;
  - is within its byte budget (checked before reading);
  - passes inspection;
  - matches its format and exact size.

  Any failure **stops startup** naming the key and file. It computes a 16-hex content hash per file.
- **Content rules** (`SiteOptions`):
  - ids are well-formed and unique;
  - alt text is required;
  - a caption may not repeat the alt text;
  - `SourceRef` is required and opaque;
  - every `Home:HeroImage` / `Services[]:Image` names a listed photo;
  - **every listed photo is referenced**, because listing publishes;
  - `Site:Media` comes from one configuration source.
- **Byte budgets are provisional** — 1600 ≤ 350 KB, 960 ≤ 160 KB, 480 ≤ 60 KB, social ≤ 250 KB (1 KB = 1,024 bytes). They are evidence-based performance budgets, **frozen only after validation against the real owner-approved media set**, per `MEDIA_PREPARATION.md` §6.3: measure, inspect visually, resolve globally, never by degrading one photo. The evidence and final values are recorded in this decision when that validation is done (see *Pending*).

### Part 3 — Serving: an allowlist, not a mount (S5-2, S5-12)

- `GET/HEAD /medien/{datei}` is mapped only when the site is enabled. The name is looked up in the catalog's ordinal dictionary, and **a request never builds a filesystem path**: unlisted files on disk, the pack's own files, case variants of a file name and every encoded traversal answer 404 (rendered by the site 404, which echoes nothing).
- The content type comes from the verified derivative, never the request.
- **Caching:** `Cache-Control: public, max-age=31536000, immutable` with an ETag. It is safe because every rendered URL carries `?v=` plus the content hash, so a silently overwritten file still gets a new URL. The query itself is not checked.
- **Logging:** nothing is logged per request. The startup summary reports counts only.
- **Rejected:** `UseStaticFiles` over `media/`, the `/brand/` pattern, which would publish anything placed in the directory.

### Part 4 — Pages (S5-6, S5-7, S5-8)

- **`_Picture`:** a WebP `<source>` and a JPEG `<img>`, three widths each, `sizes` from `PictureSizes`, `width="1600" height="1067"`, encoded alt text.
  - **Hero:** `fetchpriority="high"`, no `loading` attribute, no preload.
  - **Everything else:** `loading="lazy"`.
  - Both use `decoding="async"`.
- **Photos in CSS:** never a CSS background, never cropped by CSS — no `object-fit`, no `aspect-ratio`, no fixed height.
- **Split hero** (homepage `Home:HeroImage`, service page `Services[]:Image`):
  - the text column (`_PageHeroText`, shared with the text-only hero) comes first;
  - the photo sits beside it from 1024 px, in a 1.1fr : 1fr grid with a 3rem gap, and follows the actions below that;
  - **text never sits on the photo**;
  - **without a photo, the text-only hero is unchanged**: a finished layout with no placeholder.
- **Cards:** photos only when **every** service has one (`ServiceCardImagesEnabled`), identically on the homepage, the overview and "Weitere Leistungen". The photo sits above the heading, outside the link, and is not focusable.
- **`og:image`:** only the page's own photo with a social derivative, as an absolute canonical URL with type, width, height and alt. **No fallback.** The overview, legal pages, 404 and customer token pages declare none.
- **Print:** the hero photo is not printed; card photos print at most 8 cm tall and never split.

### Part 5 — What deliberately did not change

- CSP (`img-src 'self'` already allowed same-origin photos).
- Token pages and `_CustomerLayout`.
- Logging rules and navigation.
- No JavaScript, CDN, third-party request or migration; no project outside `RenoTrack.Website` except the tool and its tests.
- **No real photo in the repository:** fixture media are synthetic test graphics generated by the real tool.

### Pending before Slice 5a closes

- **Private real-media QA (S5-13):** owner-approved derivatives prepared with the pinned tool, browser QA against them, visual inspection, size measurement.
- **Freezing the budgets and encoding settings (S5-11)** from that evidence. The aggregates and final values are recorded here and in `MEDIA_PREPARATION.md` §6.

**Found while implementing:**
- **A single cubic resample over a large reduction aliases fine repeating detail**, such as tile joints. The approved "one fixed filter (Mitchell cubic)" is therefore preceded by deterministic 2× box halvings. This refines the design without replacing it: the final resample is still Mitchell, and the whole chain is still fixed.
- **ASP.NET route literals match case-insensitively and ignore a trailing slash.** `/Medien/x.jpg` and `/medien/x.jpg/` reach the endpoint. They still serve only the exact listed file, because the file name is an ordinal key, and a test pins exactly that.
- **The first synthetic fixture pattern (a 40 px grid) exceeded the 960 JPEG budget.** The test graphic was made less dense rather than the budget changed: synthetic images say nothing about real photos, and S5-11 reserves budget decisions for real-media evidence.
- **`<picture>` markup** was pinned exactly by regular-expression tests, including every URL's content hash, rather than by fragments.

**Found in browser QA, before closure** (published build, headless Edge over the DevTools Protocol, synthetic fixture derivatives):
- **The card chevron sat on the photo.** `.page-card-with-image::before` lost to the general `.page-card-linked::before`, which has the same specificity and comes later in the file, so the decoration was drawn on the photo. Every test was green; only a screenshot showed it. The rule now names both classes. It is pinned by a test and by a mutation that reverts it.
- **Verified clean** at 320–1920 px and 1× and 2× pixel density, on three packs (hero plus one service photo, every service photographed, no photos):
  - every `currentSrc` is sufficient for its rendered width and never more than one size larger;
  - the rendered aspect is exactly 3:2 and WebP is served;
  - the split hero places the photo beside the text from 1024 px and after the actions below that, never under the headline;
  - no CSS background images, no horizontal overflow, and layout shift before scrolling ≤ 0.0007 (with or without photos, so from font swap, not images).
- **Accessibility and print:** 200% text and true 400% zoom show no overflow or clipping, and no Tab stop is hidden behind the call bar. Reduced motion shows no transitions or animations. Print, read back from PDF, omits the hero photo and bounds card photos without splitting them.
- **Security and logging:** token pages are unchanged; unlisted and probe media names answer 404; the server logs contain no token, probe, `SourceRef` or alt text.
- **Lazy loading:** card photos inside the browser's lazy-load margin are fetched before scrolling. That is the browser honouring `loading="lazy"`, not eager loading.

---

## D107 — The Visual System: Two Configured Colours, Several Validated Surface Roles, and Bands That Must Alternate

**Phase 13 Slice 5v (visual system).** Approved as the *Visual Direction Re-Alignment Gate*, decisions V-1 to V-9, after a Tech Lead review found the site reading as "a technical Razor website with company content" rather than as a renovation company. A reference site was used as a benchmark for composition, confidence and section rhythm — never for branding, copy, assets or its inaccessible patterns (parallax, text on photography, JavaScript filters, unverifiable testimonials).

**Problem:** the pages built in Slices 2–5a were correct and accessible, and looked like an application. The causes were structural rather than cosmetic: one dark colour used on two bands, a near-invisible accent, pure white as the default surface, boxed everything, and a flat alternation of white and warm bands.

### Part 1 — Surface roles are derived in C#, not in CSS (V-2)

The company still configures exactly two colours (`Site:Theme:PrimaryColor`, `AccentColor`). `ThemeOptions` derives four more roles from them and `/site/theme.css` publishes all six:

| Role | Derivation | Used for |
|---|---|---|
| `--brand-night` | primary mixed 40 % towards black | header, hero, footer, one mid band |
| `--brand-navy` | the primary itself | the second dark band, so two never touch |
| `--brand-accent-bright` | accent lightened until ≥ 7:1 on night | accent **text** on a dark surface |
| `--brand-accent-strong` | accent darkened until ≥ 4.5:1 on **sand** | accent **text** on a light surface |

- **Derived in C#, deliberately not with CSS `color-mix()`.** A derived colour that carries text has to be contrast-checked at startup exactly like a configured one, and CSS cannot report a failure. The walk is in fixed 2 % steps, so the same two colours always generate the same stylesheet — which the content hash in the stylesheet's URL assumes.
- **The accent minimum rose from 3:1 to 4.5:1**, measured against the derived night surface. The accent was decoration when D103 set 3:1; it now fills the primary button and carries that button's night-coloured label. Contrast is symmetric, so one check covers both.
- **`--brand-accent-strong` is measured against the darker of the two light surfaces (sand `#EAE2D5`), not the lighter one.** Deriving against stone alone produced **4.11:1** on the breadcrumb bar — measured at the prototype checkpoint, not predicted. A colour that clears sand clears stone.
- **Stone and sand are product neutrals, not brand colours.** They have to sit under every company's palette.

### Part 2 — The composition (V-1)

- **Dark bands frame the page** — header, hero, one mid band, the contact band, the footer — and warm off-white carries the reading. Pure white is a card surface, no longer the page's default.
- **The layered hero:** text column first, photo beside it from 1024 px in a wider container, an accent offset frame behind the photo, and the photo crossing into the section below. **Text never sits on a photograph** (D106, unchanged). The no-photo hero remains a finished layout.
  - **The overlap is vertical by decision.** A horizontal bleed to the viewport edge needs `100vw`, which includes the scrollbar and overflows by its width wherever one is shown.
- **The fact panel** — phone, email, availability, service area — crosses the hero's lower edge from 1024 px and is an ordinary block below that. Its heading is visually hidden, because the contact band and the footer state the same facts in full and a second visible "Kontakt" heading would compete with the real one. Every cell is a pack fact, omitted whole when absent (D100).
- **Service cards** carry an index numeral, the accent rule, the name, the summary and **the first three offerings** — the pack's own words, which is what makes a card read as work offered rather than as a label. This supersedes Slice 4's decision to keep offerings off the card.
  - **The card's footer line is an element in flow**, after the photo, the heading and the text. Slice 5a fixed a chevron drawn on the photo by out-specifying a selector (D106, mutation 23); 5v removes the possibility instead, because document order cannot be lost to a CSS ordering accident.
- **Uppercase is reserved** for small labels — the hero's service-area eyebrow, fact labels, footer headings, navigation. German compounds set uppercase at display size hyphenate badly and read poorly, so headings stay sentence case.
- **No invented German copy.** The bronze rule that opens each section is a drawn decoration, not an eyebrow word: product chrome is neutral vocabulary, and marketing voice is the company's to write.

### Part 3 — Bands must alternate, and that is enforced

No two adjacent bands may paint the same surface; consecutive prose sections are one band, because they continue one reading surface. Where the rule would be broken — the process band and the contact band were both navy — the later band steps from navy to night.

**This was found by measuring painted colours in a browser, while the test that reads class names passed:** it classified `surface-dark surface-navy` as night. The test now checks the specific surface first, and the browser harness checks the painted colours as well. Two checks, because each missed what the other caught.

### Part 4 — `CompanyIdentity:LogoOnDarkPath` (V-4, V-5)

An optional second logo path with `LogoPath`'s rules, named by its own key in every failure message. **No dark-variant asset means the company name alone is the brand treatment** — a finished design, not a fallback. A mark drawn in the brand's own colours loses whichever parts match its surface; recolouring a raster file is impossible and redrawing a vector one would be inventing the company's mark. The product invents no brand asset, exactly as it invents no company name.

### Part 5 — What the prototype checkpoint found (V-8)

Three fictional packs — no photos, hero only, all photos — across seven widths, plus 200 % text, true 400 % zoom, keyboard focus, reduced motion and print, against the published build. It found **four defects in the slice's own work**, none of which any unit test could see:

1. The hero's eyebrow at **2.65:1** and the process steps' text at **1.18:1**: `.surface-dark X` rules did not cover `.page-hero` and `.page-contact`, which paint their own surfaces. Fixed by naming all three dark bands in one selector group, so the next dark band cannot miss a rule.
2. The breadcrumb link at **4.11:1** (Part 1).
3. Two adjacent navy bands (Part 3).
4. The surface-classification slip in the test that was supposed to prevent (3).

**And four defects in the QA harness itself**, each of which would have produced a green run that measured nothing: a viewport emulation that silently did not apply; an unstyled page passing QA because the published app was started from the wrong working directory, so `MapStaticAssets` served every static file as 200 with zero bytes; a print check that ran at a width where the element it checked was already hidden; and `focus()` reporting no focus ring on everything, because `:focus-visible` depends on the input modality.

**The rule that follows:** a QA harness states its own preconditions as assertions — the viewport it asked for, and that the stylesheet actually applied — and is mutation-tested before its green run is believed. Six mutations, all caught.

---

## D108 — The Header: Composed to an Approved Reference, With the Angle Drawn Behind the Link

**Phase 13 Slice 5h (header / top toolbar).** A component-by-component visual reproduction: a reference screenshot was the visual authority for this one component, with the company's own content, colours and routes.

**The composition:** a full-width near-black band; a brand zone painted in the accent, bleeding to the viewport's left edge and cut by an angled edge; the navigation and one prominent call to action on the right. The band is **92 px** at ≥ 1024 px, which is the reference's own height.

- **The band carries no container.** The brand zone has to reach the viewport's left edge, which a centred container cannot do; only the right-hand group is inset by the page gutter.
- **The angle is a band-coloured notch drawn over the zone, never a `clip-path` on the zone itself.** Two reasons, both measured rather than assumed:
  1. a `clip-path` on an element containing a link **cuts that link's focus ring off at the diagonal** — a WCAG 2.4.7 failure that reads as a styling detail;
  2. painting the accent on a pseudo-element leaves the brand name's real background the night band, which measures **1.00:1**. It looked right only because the pseudo-element happened to paint.
- **The notch overlaps the zone's edge by one pixel.** A `clip-path` is rasterised against the pseudo-element's own box, which left a one-pixel accent hairline down the band at 2× device pixel ratio. Found in the screenshots; invisible to every geometry check.
- **No mark is drawn in the brand zone**, and this is stricter than D107's rule: the zone is painted in the accent, so the positive mark loses its accent parts there exactly as the dark one loses its dark parts on a dark band. `LogoOnDarkPath` stays a dark-surface asset and renders in the footer.
- **The call to action is the phone number** — the strongest action this application actually has. No button is drawn for a feature that does not exist, and the navigation lists only pages that exist (D104, unchanged).
- **The header's button is inverted** — a light rectangle with `--brand-accent-strong` text — rather than the accent-filled button the page body uses (D107). Header-scoped by selector, and the derivation guarantees the pairing clears 4.5:1.
- **Narrow screens:** the row wraps and the brand zone keeps its own height, rather than the brand being squeezed into a one-word column (D104's rule, unchanged). The wrapped action row stays right-aligned and carries the page gutter — it sat against the viewport's left edge until the screenshots showed it; nothing overflowed, so no measurement caught it.

---

## D109 — The Anonymous Lead Intake: Its Own Throttle, Its Own Limits, and a Reply That Discloses Nothing

**Phase 13 Slice 7.** `POST /api/v1/leads` is the only endpoint in this API that is **anonymous and writes**. Every other anonymous route reads. It closes the three gaps `PHASE13_PROGRESS.md` §3.4 recorded, and it is a product boundary rather than website work: it is how a Lead reaches RenoTrack from *any* website, including one this project did not build.

### Part 1 — A separate rate-limit policy, not the public one

`LeadIntakeRateLimitOptions` adds a second named policy (`lead-intake`, **5 submissions per 10 minutes**, the same client partition as D65), applied with `[EnableRateLimiting]` to the contact-form action alone.

- **Why not reuse `public`:** that policy protects the token-link surface, which a real customer uses repeatedly in one sitting. This one protects a form a real customer submits once. One bucket would let form spam throttle a customer reading their own quote, and the reverse. A test pins that exhausting one leaves the other answering.
- **Why a tighter limit than D65's:** an unthrottled anonymous writer is how a public form becomes a way to fill a company's pipeline with rubbish and the Admin's inbox with notifications about it (FR-9.2).
- **`Retry-After` reports the rejected policy's window**, not the first policy's. The shared rejection handler previously read one window for every policy, which would have told a throttled form submitter to come back in one minute instead of ten.
- **The partition is the connection's address**, so the limit is per *client* only where the deployment names its proxies in `TrustedForwarders` (**D97**, already implemented in the API). Unconfigured behind a proxy, five submissions close the form for everyone. That is a deployment prerequisite, now listed as one.
  - **This is not theoretical:** adding the policy immediately broke eleven unrelated API tests, because `TestServer` supplies no address and the whole suite shares one bucket. The test factory raises the limit exactly as it already did for D65 — and that failure is the honest preview of a misconfigured deployment.

### Part 2 — Field limits are the entity's constants, read by three layers

`Lead` gains `MaxNameLength` (200), `MaxPhoneLength` (50), `MaxEmailLength` (320), `MaxAddressLength` (500) and `MaxNotesLength` (2000). The validator, `Lead.Create`'s own guards and the EF Core configuration all read them.

- **The defect:** the lengths existed only as literals in the schema, so an over-long value passed every guard and failed at the database — an ordinary bad request answered as a **500 with a stack trace** rather than a field-keyed 400.
- **Why constants rather than three copies:** two definitions drift. One cannot.
- **A maximum length is a lifetime invariant**, so the guards sit in `Create` with the rest and never in the constructor EF Core calls when materialising a row (CLAUDE.md §2). Length is measured **after trimming**, because trimming is what the stored value will be.
- **No migration:** the values are unchanged, so the model is unchanged.
- The limits bind on the Admin's manual-entry path too, because the 500 was the same defect there.

### Part 3 — The anonymous reply is 201 and nothing else (Q17, resolved)

It previously returned the whole `LeadDto` and a `Location` header.

- **The `Id` is sequential**, so returning it to an anonymous caller discloses how many enquiries the company has ever received — a business figure, handed to anyone who submits a form.
- `Status` and `AssignedInspectorId` are internal workflow state with no meaning to a submitter.
- The `Location` named `GET /api/v1/leads/{id}`, **a route that caller cannot open**, while disclosing that same id.
- The Website already discards the body (`PHASE13_PROGRESS.md` §3.3), so nothing is lost.
- **The Admin's manual-entry route is unchanged** and still returns the full DTO with a working `Location`: that caller is authenticated and goes on to work with the Lead it just created. The `Location` test moved there with its claim intact.

### What this slice deliberately does not add

Anti-spam measures (honeypot, minimum fill time) belong to the Website in Slice 8; no CAPTCHA; no de-duplication (two identical submissions still create two Leads, and a test pins it). **No per-site API key**: issuing, revoking and administering credentials for third-party sites is its own decision, and it will be needed before a company's existing website is connected directly.

---

## D110 — PDF Generation: a Document Model, an Embedded Font, and an Identity the System Refuses to Invent

**Phase 14 Slice 1 (foundation and the Angebot document).** The roadmap described this phase as "replace the PDF placeholders". Reading the code first showed it is more than that, and the first finding is recorded in Part 4 because it changes what the Invoice half of this phase has to build.

### Part 1 — The library: MigraDoc/PDFsharp, not HTML→PDF

`Architecture.md` §4 anticipated "server-side HTML→PDF". That is changed here, deliberately, and §4 is updated with it:

| Route | Why not |
|---|---|
| **Headless browser** (Puppeteer/Playwright) | Ships a browser into the deployment — hundreds of megabytes, system libraries on Linux, a sandbox to manage and a process to supervise, for two documents a day |
| **QuestPDF** | The friendliest API of the three, and its Community licence is free only below a revenue threshold. **RenoTrack is a product to be sold to companies**, so that threshold is an obligation inherited by whoever buys it |
| **iText** | AGPL or commercial — the same objection, more sharply |
| **MigraDoc/PDFsharp 6.2.4** | **MIT**, pure managed code, no native dependency, no browser, identical on the Linux and Windows CI jobs |

A document model also suits the content better than HTML would: an Angebot is a table of priced lines, not a web page, and the Website's own styling has no business deciding what a legal document looks like.

### Part 2 — PDFsharp resolves no font on its own, and that is load-bearing

Measured, not assumed: with no resolver, rendering fails with *"The font 'Courier New' cannot be resolved for predefined error font"* — **on Windows as readily as on Linux**. A generator that depends on fonts the host happens to have installed is one that renders differently, or not at all, per machine.

So `EmbeddedFontResolver` answers **every** family request with **Liberation Sans**, embedded in the Infrastructure assembly as `EmbeddedResource`:

- **SIL OFL 1.1**, the same licence as the Website's Figtree, with the text committed beside the files. Metric-compatible with Arial, which is what German business correspondence is usually set in.
- **Embedded, not deployed beside the application**: a missing file would otherwise surface as a failed invoice rather than a failed build.
- **Not the brand font.** Figtree ships as WOFF2, which PDFsharp cannot read, and its Google Fonts form is a variable font. A legal document in a neutral, metric-familiar face is no loss.
- Italic maps to the upright face: no template uses italics, and mapping beats embedding a third file.

**Byte-for-byte determinism was measured and is absent** — a PDF embeds its creation time, so two renders of the same document differ. Tests therefore assert on the **text read back out of the file** (PdfPig, test-only, Apache-2.0), which also proves the font resolved: unresolved text does not come back as text at all.

### Part 3 — The boundary: a document model, and bytes

- `IPdfGenerator` lives in `Application.Common.Interfaces` with **one named method per document type**, the same shape as `IEmailSender` and for the same reason.
- It takes an `AngebotDocument` — a dedicated document model in `Application.Common.Documents`, never the Domain entity and never a feature DTO (the rule §11 sets for notifications). A reader of that record knows exactly what the customer will see.
- **Every figure arrives already formatted.** BR-11's rounding is the Domain's, and a renderer that re-derives a total is a second opinion about what the company charges — D78's rule, applied to paper.
- **It returns bytes and stores nothing.** Where a document is kept, and whether it is kept at all, is the caller's decision — and for an invoice it is a legal one (an issued invoice is archived as sent, never re-derived from data that may since have changed).

### Part 4 — The company's legal identity, and what the Invoice still lacks

`CompanyLegalIdentityOptions` (`CompanyLegalIdentity`) carries the issuing company's legal name, address and **tax number or VAT identification number** — §14 UStG accepts either, so validation requires at least one.

- **No value is committed and none is invented** (D100). A fabricated tax identity on a legal document sent to a real customer is worse than any placeholder this project has refused so far.
- **Absence warns at startup and refuses at generation, naming every missing key.** Failing startup would take a healthy deployment offline over a document nobody has asked for; printing around the gap would publish a legally deficient invoice.
- **Bank details are deliberately absent:** §14 does not require them, and payment instructions nobody verified are worse than none.

**The finding that shapes the rest of this phase:** the Invoice aggregate **cannot produce a §14-compliant document today**. It stores net, VAT and gross amounts — and no description, no quantity and **no VAT rate** (Phase 8 computed the per-rate split to derive the totals and discarded it). `ERD.md` predicted exactly this trigger for `InvoiceLines`. The approved resolution is the narrower one: the Invoice gains **one description and one VAT rate**, not a line collection, because a partial invoice against a Project does not correspond to the Angebot's lines anyway. That is the next slice, and **whether the resulting document satisfies §14 is a legal reviewer's judgement, not this project's** (SRS §5, Q20).

> **Superseded in part by D111 (Phase 14 Slice 2).** "One VAT rate" was reviewed before any code was written and replaced: a single rate would have broken FR-8.2 and BR-6 for every mixed-rate Angebot. The Invoice instead keeps the **per-rate VAT lines** it calculates itself, plus one description. The rest of this entry stands.

## D111 — The Invoice Document: One Description, Per-Rate VAT Lines the Invoice Calculates Itself, No Quantity, and a Berlin Invoice Date

**Phase 14 Slice 2.** D110 Part 4 found that an Invoice could not produce a §14 UStG document: it stored net, VAT and gross amounts and nothing else. The approved resolution was "one description and one VAT rate". Design review before implementation found that the second half contradicted three things already in force, and the Product Owner approved a corrected design.

### Part 1 — Not one VAT rate: the per-rate lines the Invoice calculates (Option B)

| Option | What it meant | Why not |
|---|---|---|
| A. One rate, chosen by the Admin | The decision as first recorded | Breaks **FR-8.2** ("a VAT breakdown consistent with the originating Angebot's rates") and **BR-6** (one document may mix rates — observed in the company's real sample). A 7 % + 19 % Angebot would be invoiced at one rate, or split across invoices by hand |
| **B. Per-rate lines, calculated by the Invoice (chosen)** | One description on the Invoice, and `InvoiceVatLine(Rate, NetAmount, VatAmount)` — the split `VatAllocation` already computed and Phase 8 discarded | — |
| C. One rate, refusing mixed-rate Angebote | | Makes invoicing impossible in exactly the case BR-6 says is real |

- **An `InvoiceVatLine` is a calculated result, not an invoice line.** It has no description, quantity or price. ERD.md's `InvoiceLine` stays deferred (Phase 8); this decision does not build it under another name.
- **The Invoice aggregate is the source of truth for its VAT.** `Invoice.Create` now takes the Admin's **gross** and the originating Angebot's **rate mix** (`Angebot.VatBreakdown`, passed as values — Invoice still cannot load another aggregate, CLAUDE.md §2), and calls `VatAllocation.ProportionalTo` itself. The lines are its own; `NetAmount`/`VatAmount` are their sums; `Net + VAT == Gross` therefore holds by construction and is still checked as a backstop. **No caller can state a net amount, a VAT amount, a rate or a line** — pinned by reflection over `Create`'s parameters, over `CreateInvoiceCommand`'s properties, and by an API test that sends all four and proves none is stored or echoed.
- **`GrossAmount` stays the Admin's input.** FR-8.1 (splitting one agreed total into instalments), Wireframe E2 and Sequence Diagram §8 all have the Admin choose how much an invoice bills. The Admin decides *how much*; the Invoice decides *how it splits*.
- **This reverses one Phase 8 position, deliberately.** Phase 8 held that the split is "computed to derive the header totals and then discarded" because nothing read it. A document now reads it. Every other Phase 8 rule is unchanged: proportional per-rate allocation, never a blended rate, the deterministic residual cent, the zero-total-Angebot 409, and D66's order — the number is reserved only after every guard that can reject the request.
- **The residual-cent rule is now visible on paper**, because the lines are printed. It was always a fixed function of the input (largest-gross group, ties to the higher rate); a test now pins *which* line receives it.
- **One line per rate, enforced twice.** `Invoice.Create` refuses a rate mix naming a rate twice. The database has a unique `(InvoiceId, Rate)` index as the backstop for every path that does not go through the aggregate — raw SQL, a data repair, a future code change — because two lines at one rate would print a VAT summary counting that rate twice. A violation is an unmapped `DbUpdateException` (a 500): a defect, not a conflict (CLAUDE.md §21). Proved with raw SQL against LocalDB (error 2601), since the Domain cannot produce one.
- **Every Invoice command response grows with `InvoiceDto`.** Create, send, mark-paid and void all return `InvoiceDto`, so all four now carry `description`, `servicePeriodStart`, `servicePeriodEnd` and `vatLines` — additive, read-only fields. `PublicInvoiceDto` (the customer's token read) and `InvoiceListItemDto` (the Rechnungen list) are unchanged, and no request shape accepts any VAT figure.
- **The lines are an EF Core owned collection**, cascading from their Invoice (aggregate composition, as `Payments`), loaded with every read of an Invoice without an `Include` anyone could forget. Materialisation through the `internal` constructor with value-converted `Money` parameters was proved against LocalDB, not assumed.

### Part 2 — The description, the service period, and no quantity

- **`Description`: required, at most `Invoice.MaxDescriptionLength` (500) characters, measured after trimming**, read by the validator, the guard in `Invoice.Create` and the EF configuration alike (D109's pattern). No default and no suggested wording: what an invoice bills for is the Admin's statement.
- **The validator mirrors the Domain's shape rules on purpose.** `Invoice.Create` runs after the invoice number is reserved, so a description error caught only there would burn a number on an ordinary bad request. Five Application tests pin that every new shape error leaves the sequence untouched.
- **`ServicePeriodStart`/`ServicePeriodEnd`: optional calendar dates (`date`).** A start alone is a single service date; an end requires a start and cannot precede it. Printed only when given ("Leistungsdatum" for one day, "Leistungszeitraum" for a span) and never assumed. No rule relates them to the issue or due date — none is documented.
- **No quantity field.** An Invoice carries one description. **Nothing in this project claims the description satisfies §14 UStG's "Menge und Art"** — that is recorded for the legal reviewer under Q20, alongside every other legal question about the document.
- **No edit.** An issued invoice is corrected by voiding it and issuing another; the voided number is kept (BR-9). There is no `Invoice` mutator for any of the new fields.

### Part 3 — Historical rows and the document assembler

- **Migration #14** (`AddInvoiceDescriptionServicePeriodAndVatLines`) adds `Description nvarchar(500) NOT NULL`, `ServicePeriodStart`/`ServicePeriodEnd date NULL`, and the `InvoiceVatLines` table with its cascade FK and unique index. Reviewed by hand: exactly those operations.
- **A row created before it gets an empty description and no lines.** None is invented, and the split is **not** recomputed from today's Angebot, which may have changed (the immutability of an approved Angebot is what makes the live read safe at creation time, not years later). The row still loads — `Invoice`'s constructor carries no guard (CLAUDE.md §2) — and is refused as a document.
- **`InvoiceDocumentFactory.Create(Invoice, Customer)`** assembles the `InvoiceDocument` and refuses, naming every gap at once and never a value: an empty description, a positive gross with no VAT lines, or a customer without an address. It throws `InvalidOperationException`, the type the generator already throws for an incomplete company identity (D110).
- **`Customer.Address` is optional** (the website contact form does not collect one) **and nothing can correct it** (D91: the aggregate has no command). BR-5 requires it. The assembler refuses; correcting a customer's address is recorded as its own future slice, and BR-5 is the documented requirement D91's revisit trigger asked for. **Built in Phase 14 Slice 2b — see D112.** The refusal is unchanged; an Admin can now supply the address it asks for.
- **`DocumentFormatting`** is the one tested place document figures are formatted (`de-DE`, explicit). Slice 1's `AngebotDocument` described such a place, but no assembler or formatter existed yet; this slice creates it and does not touch the Angebot path.
- **The invoice date is the issue instant's calendar date in Europe/Berlin** — see Part 6. (This slice's first draft printed the UTC date; the final review found it, and Part 6 is the approved correction.)
- **`RenderInvoice` and the assembler have no production caller yet**, exactly as `RenderAngebot` has none. Slice 3 (archive at send, download, email attachment) is where they are wired; no artificial caller was added to satisfy a usage rule. **Wired in Phase 14 Slice 3a — see D113:** the send handler renders once and archives the bytes as the issued invoice.

### Part 4 — Findings recorded for later slices, not built here

Raised during this slice's review and **deliberately excluded from it** (details and open decisions in `NEXT_STEPS.md` §8):

- **Admin editing of an Inspector's Angebot.** Today an Admin cannot edit any Angebot — `PermissionMatrix.md` §3 gives the Admin `R` for "Edit Angebot while Draft or ChangesRequested", by documented decision, and the API role attributes, the handlers' `IOwnershipValidator` call and the Dashboard's capability module all enforce it. The Product Owner's requirement is that an Admin has the Inspector's full operational capability on Angebote. The editable states are not yet decided, and concurrent editing by two people would meet D96's revisit trigger. **Nothing changed in this slice.**
- **Revising an Angebot after it is sent.** A sent Angebot is immutable, there is no revision or version concept, no snapshot or archive of what was sent, and the public view reads the live aggregate. A customer asking for a lower price is today a dead end. This is SRS **OQ-4**. The requirement is a revision workflow in which every sent revision stays retrievable as it was sent. **Nothing changed in this slice** — no state, no number, no token or Lead behaviour.
- **These are three different workflows and must stay so:** editing an Angebot before it is sent, revising one after it is sent, and correcting an issued invoice (always void-and-reissue, and unaffected by either).
- **The approved Angebot must stay immutable** under whatever design those slices choose: invoice creation reads its rate mix live. Already-issued invoices are safe regardless, because their lines are now stored.

### Part 5 — What browser QA found

Driven against a fresh database migrated through the real startup path (never the shared development database), with a 7 % + 19 % Angebot taken through review, customer approval and conversion. The split, the stored lines across a reload and a send, the field errors and the English strings were all correct. QA found three layout defects, all fixed here:

1. **The invoice number wrapped** once the description column existed. Document numbers are now never broken.
2. **The description column was crushed into mid-word breaks.** `overflow-wrap: anywhere` lowers a table cell's minimum width to a single character; the cell now uses `break-word` with a minimum width, so a narrow screen scrolls the table instead.
3. **Every dialog sat partly off-screen on a phone — a pre-existing defect the new column made worse.** `.rt-table-wrap` was not a positioning context, so the absolutely positioned visually-hidden column labels escaped its scroll container and widened the page: 379 px at a 375 px viewport before this slice, 478 px with its column. One line (`position: relative` on the shared wrapper) fixes every table.

**Not verifiable locally:** the PDF tests. `RenoTrack.Documents.Tests` holds **23 tests (14 new) that compile, and 0 of them executed locally**: Windows Application Control blocks `PdfSharp.System.dll` on this machine, as D110 recorded. CI's Linux job must run them before this slice counts as verified.

### Part 6 — The invoice date and number year: read in Europe/Berlin, from one instant

**Found in the final review, before commit.** `Invoice.Create` set `IssueDate = DateTime.UtcNow`, the document printed that instant's **UTC** calendar date, and `CreateInvoiceCommandHandler` reserved the number with `DateTime.UtcNow.Year`. An invoice created at 00:30 on 1 January in Germany was therefore numbered in the old year **and** dated 31 December. Correcting only the printed date would have made it worse: for that hour an invoice would carry the new year's date and the old year's number. The two had to move together.

**Decision (approved by the Product Owner — Option 1, inside Slice 2):**

- **Scope: the Invoice's issue date and its number year — nothing else. This is not an application-wide time-zone policy.** Deliberately left unchanged and recorded as future work (`NEXT_STEPS.md` §8e): the **Angebot number year** (`CreateAngebotCommandHandler`, `DuplicateAngebotCommandHandler`, still `DateTime.UtcNow.Year`); the **overdue/receivables "today"** (`DateTime.UtcNow.Date`); the **serialisation** of instants (an Invoice's `issueDate` leaves the API with a `Z` when just created and without one after a reload, because `datetime2` returns `Unspecified`); and every other UTC date in the system, such as the Website's unrendered `decisionAt` (Phase 11 Q3).
- **The zone is fixed to `Europe/Berlin`, with no configuration.** An invoice is a German legal document (BR-5, §14 UStG); its date is the date in Germany. `InvoiceCalendar` (`Application.Common`, BCL only) holds it.
- **Resolved at startup, failing fast.** `AddApplication()` registers an already-built `InvoiceCalendar` instance, so a host without the zone's data refuses to start, naming the zone and `tzdata`, instead of failing on the first invoice. Time-zone data is therefore a deployment prerequisite (`DEPLOYMENT_CONFIGURATION.md`).
- **One instant for both values.** The handler reads the BCL's `TimeProvider` **once** — after every guard and immediately before the number reservation, so D66's order is unchanged and a rejected request reads no clock — derives the number year with `InvoiceCalendar.YearOf`, and passes the same instant to `Invoice.Create(…, issuedAt, …)`. Two reads could straddle New Year's midnight.
- **`issuedAt` is server-controlled.** It is a Domain parameter, never a request or API field and never a client's choice; `Invoice.Create` refuses any value that is not UTC.
- **The stored value is unchanged: the exact UTC instant**, in the same `datetime2` column. No migration. A row read back is `Unspecified` and is read as UTC; a `Local` value is refused.
- **The printed invoice date is `InvoiceCalendar.DateOf(IssueDate)`.** The due date and the service period are calendar dates already and are printed as entered.
- **Tests:** the calendar at 22:30 UTC on 1 October (→ 2 October), 23:30 UTC on 31 December (→ 1 January, next year) and 22:59 UTC (→ still 31 December), six instants around each daylight-saving change, a database-loaded `Unspecified` value both as a unit test and through real LocalDB, a refused local time, and a zone the host cannot resolve; the handler on both sides of New Year's midnight with a hand-written fake `TimeProvider`, a single clock read shared by number and date, and no clock read on a rejected request; the document date; the eager registration and the real container's system clock. **Eight mutations** — no zone conversion, a different zone, the UTC year, a second clock read, `Create` ignoring `issuedAt`, `Create` accepting a non-UTC instant, the document printing the UTC date, and a lazy registration — were each caught and restored byte-identical.
- **QA:** the real handler, repositories and number sequence, run against the QA database with a fixed clock: 23:30 UTC on 31 December produced `RE-2027-…` dated 01.01.2027; 22:59 UTC produced `RE-2026-…` dated 31.12.2026. The running API, with the system clock from the real composition, numbered an invoice `RE-2026-00004`.

---

## D112 — Customer Address Correction: One Admin Command, an Admin-Only Read, and a Constant the Customer Owns

**Phase 14 Slice 2b.** Approved before implementation, with one design correction (the length constant). The trigger was D111 Part 3: `InvoiceDocumentFactory` refuses an invoice whose customer has no address, BR-5 requires one, and nothing could supply it.

### Context

- **Every Customer converted from a website Lead has no address.** The anonymous contact form collects none, `Customer.Create` copies the Lead's `null`, and a Customer is a copy: Phase 7 deliberately never refreshes it from the Lead. So the Lead's own contact correction (D87) fixes the invoice address only if it happens *before* conversion.
- **The aggregate had no mutator at all**, pinned by `CustomerTests.ExposesNoPublicMutator`, whose comment read the copy-at-creation guarantee as "nothing may rewrite who it was agreed with".
- **`PermissionMatrix.md` had no Customer row anywhere.**

### Decision

1. **The address, and only the address, can be corrected.** `Customer.CorrectAddress(string address)` — required, trimmed, at most `Customer.MaxAddressLength` after trimming. It sets or corrects and never clears. Name, email and phone stay uncorrectable.
2. **Admin `F`, Inspector `—`, role-based only.** No `IOwnershipValidator` call (CLAUDE.md §16). Customers exist only in the Project/Invoice world, where every action is Admin-only.
3. **`PUT /api/v1/customers/{id}/address`** with `{ address }`, returning `CustomerDto`. The Customer comes from the route and the acting Admin from the JWT (D61).
4. **`GET /api/v1/customers/{id}`, Admin only**, for the panel that corrects it. The address is **not** added to `ProjectDetailDto`: that read is Inspector-readable and unscoped, so doing so would show every customer's address to every Inspector.
5. **`CustomerDto` is exactly `Id, LeadId, Name, Address`.** Email and phone exist on the Customer and are deliberately absent; an API test pins the property set.
6. **`Customer` owns `MaxAddressLength = 500`.** It is not an alias of `Lead.MaxAddressLength`: the 500-character rule is a Customer.Address constraint, and the aggregate references no other aggregate's type. The command validator and `CustomerConfiguration` read the same constant (D109's pattern). Because conversion copies a Lead's address into a Customer, a Domain test asserts `Lead.MaxAddressLength <= Customer.MaxAddressLength` — a guard against drift that lives in a test, not in a reference between the aggregates.
7. **Audited** as `CustomerAddressCorrected` against the Customer, after the save, by the acting Admin, with **no before/after values** — `LeadContactDetailsUpdated`'s precedent and reasoning, with the added weight that this value is printed on a legal document.
8. **SRS FR-7.5** records the requirement; `PermissionMatrix.md` §5 gains the two rows.
9. **Dashboard:** an Admin-only "Rechnungsanschrift" panel on the Project detail, with a multi-line textarea, because the PDF generator already prints the address's own line breaks. The flag lives in the tested `customer-capabilities.ts`; an Inspector never sees the panel, so the address is never requested on their behalf.

### What the copy-at-creation guarantee means

Phase 7's guarantee is about the *source*: later edits to a Lead never leak into a committed Customer. That still holds — nothing reads through to the Lead and nothing propagates. It never meant the Customer itself could not be deliberately corrected. The pinned test became `ExposesExactlyTheDocumentedMutators`, which allows `CorrectAddress` and nothing else.

### Invoices

`InvoiceDocumentFactory` reads the Customer it is given at render time; nothing about the customer is snapshotted on an Invoice. A corrected address therefore reaches every later render **with no change to any Invoice**. The factory's refusal is unchanged. **Consequence recorded for Slice 3:** once a PDF is archived at send, it freezes the address as sent, while a draft picks up later corrections. **Realised in Slice 3a (D113)** and proven end to end: a correction after send leaves the archived document byte-identical.

### What deliberately did not change

- No migration: the column's length is unchanged at 500, so the model is unchanged.
- No concurrency token: `CorrectAddress`'s guards read only its argument, never stored state, so two corrections cannot race past a guard — the later simply wins, exactly as a Lead contact correction does (D96's test applied).
- No notification (none is documented), no Customers workspace, list or search (D91 stands), no structured address, no normalisation or format validation, and no propagation in either direction between Lead and Customer.
- `StateMachine.md` and `Sequence Diagram.md` are unchanged: a Customer has no states, and the flow is a single correction that needs no diagram. Their silence is deliberate.

### Found while implementing

- **The API suite cannot catch a handler that skips its own `SaveChangesAsync`.** With the save removed, the address still reached the database, because `AuditService.LogAsync` saves on the request's shared `DbContext` and flushed the pending change — the hazard `NEXT_STEPS.md` §5a already records. The Application tests catch that mutation; the API tests cannot, by construction. Not changed here, because it alters no current behaviour, but it is the second time this hazard has hidden a defect from an end-to-end test.
- **A historical empty-string address loads and can be corrected.** An all-whitespace Lead address converted earlier is stored as `""`; the constructor stays guard-free, so the row materialises, and the factory treats it as missing.
- **Browser QA found one layout defect**, fixed: the new panel sat flush against the Rechnungen panel with no gap.

---

## D113 — The Issued Invoice Is an Archived PDF: Rendered Once at Send, Served and Attached Byte for Byte, Never Regenerated

**Phase 14 Slice 3a.** Approved by the Product Owner before implementation, with one design correction (decision 8 below) and the 3a/3b split. Slice 3 was split: **3a** archives the invoice at send, serves it to an Admin and attaches it to the customer's email; **3b**, in its own later slice, builds the customer's `/invoice/{token}` page and the public PDF download. D110 Part 3 ("an issued invoice is archived as sent, never re-derived") and D111 Part 3 (the prepared, unwired renderer) now have their caller.

### Decision

1. **The archived PDF is the canonical issued document (BR-15).** It is rendered exactly once, at `Draft → Sent`. Every later download and every email retry serves those bytes. It is never regenerated — not after `Paid`, not after `Void`, not to repair a missing file — and never deleted (BR-9).
2. **What it freezes is everything it prints:** the invoice's own data (already immutable), the customer's name and address as they stood at send (D112's recorded consequence: a later correction reaches the next invoice, never this one), the company's legal identity as configured at send, and the template and font. Status is not frozen — the document shows none, so a voided or paid invoice's archive is still exactly what the customer received.
3. **A Draft has no archive; invoices sent before this slice have none either.** No backfill, no on-demand generation: rendering now would print today's address and today's company identity under an old date — the re-derived document D110 forbids.
4. **The reference lives on the aggregate:** `Invoice.DocumentFileUrl` (`nvarchar(1000) NULL`, `Invoice.MaxDocumentFileUrlLength`), set only by **`Invoice.Send(string documentFileUrl)`**, which refuses a blank or over-long key. "Sent" and "archived" therefore cannot come apart for any invoice sent from now on. The constructor stays guard-free, so older rows with no key still load (CLAUDE.md §2). An archived invoice is business evidence, like an inspection photo — not operational state like a notification delivery — which is why it is the aggregate's and not an Infrastructure table's.
5. **Storage:** `IFileStorage` grows one method, `OpenReadAsync` (CLAUDE.md §13's "build it when the endpoint is agreed"). The key is `invoices/{invoiceId}/{guid}.pdf`, computed in Application before any I/O (CLAUDE.md §12); it never names the invoice number or the customer. Writes are create-only. **A missing file is a defect** — the read throws, and nothing regenerates around it. Physical storage, backup and retention stay deployment and legal questions (`DEPLOYMENT_CONFIGURATION.md`), with no value invented.
6. **The send order is the design:** load → compute key → `Invoice.Send(key)` (Domain guards) → assemble the document → render → write the file → stage the token link → **one** `SaveChangesAsync` (no explicit transaction) → audit → email. Writing a file and committing a row cannot be atomic, so the order is chosen: a committed row pointing at a file that was never written would be an issued invoice with no document, while a file with no row is inert. The commit runs with `CancellationToken.None`, so a client disconnect cannot cancel it in flight. **The file is removed best-effort only after a `ConflictException`** — a lost concurrency race, the one commit failure whose rollback is provable; **any other commit failure leaves the file in place**, because the row may have committed (a connection lost after SQL Server committed still throws), and deleting the file a committed row points at would destroy an issued invoice (BR-15). Either way the original exception is rethrown. Compensation, not atomicity: an orphaned file is the accepted cost of that uncertainty, as is one left by a crash between the write and the commit. The cleanup log names the Invoice id, never the key. "Email succeeded but archive failed" cannot happen: the email runs only after the commit, and the commit only after the write.
7. **A concurrency token on `Invoices.Status`** — the column every transition's guard reads (D96's rule). A losing concurrent send gets 409 and its freshly written PDF is removed, so a race can never leave two archived documents or two links. **Accepted consequence:** concurrent Send/MarkPaid/Void races are now refused with 409 too, instead of the last writer winning. Non-rowversion, so no schema change, but recorded in the model snapshot (migration #15).
8. **Refusals are separated by cause (the Product Owner's correction):**

   | Cause | Type | HTTP |
   |---|---|---|
   | Missing customer address, invoice description or VAT lines | `InvoiceDocumentFactory`'s `InvalidOperationException` (unchanged from D111) | 409 — business data an Admin can supply |
   | Invoice not `Draft`, gross zero, lost race | Domain guard / `ConflictException` | 409 |
   | Missing `CompanyLegalIdentity` | `DocumentConfigurationException` | **500** |
   | Any fault while composing or rendering | `DocumentRenderingException` (wrapping the original) | **500** |

   Both new types live in `RenoTrack.Infrastructure.Documents` and derive **directly from `Exception`**, never from `InvalidOperationException` or `ArgumentException`, so they fall through to D59's unmapped arm: a 500 whose body carries no detail, logged at `Error`. The generator wraps everything thrown during rendering because MigraDoc and the BCL may throw BCL types D59 would otherwise map to 409/400. The configuration message names keys, never values. A test pins both base types.
9. **The email attaches the exact bytes written to storage:** `InvoiceReadyNotification` gains `byte[]? InvoicePdf`, and the send handler passes the very array it archived. The notification **retry reads the archive back** (`NotificationRetryExecutor` holds `IFileStorage` and no PDF generator, so it cannot render). A key whose file cannot be read is a recorded `Failed` delivery, never a silent link-only fallback; an invoice sent before 3a has no key and keeps its link-only email. **The frozen email copy (S1-2) is unchanged** — the message becomes `multipart/mixed`, the text part identical; it never claimed or denied an attachment. The no-op sender logs the attachment's size, never its bytes.
10. **Admin download: `GET /api/v1/invoices/{id}/document`** (`GetInvoiceDocumentQuery`), Admin only via the class-level role gate — an Inspector gets the empty-body 403, because the document prints the customer's address (D112). No ownership check (`F`). 404 for an unknown invoice; 409 when there is no archived document; a missing file is a 500 with no detail. `application/pdf`, `Content-Disposition: attachment` named by `InvoiceDocumentFileName` (allowlist `[A-Za-z0-9-]`, shared with the attachment), `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`. Not audited: a read is not a milestone (§10). Status does not matter — a Paid or Void invoice's document stays downloadable.
11. **DTOs carry `hasDocument` and never the key** — `InvoiceDto` and the Inspector-readable `ProjectInvoiceDto`, both pinned by property-set tests.
12. **Audit is unchanged:** `InvoiceSent`, after the commit, by the Admin, naming no key. No new `AuditAction`.
13. **Dashboard:** an Admin-only "PDF" button per archived row (`canDownloadInvoiceDocument` in the tested capability module), fetched through `HttpClient` because the bearer token lives in memory (D73) and saved under the server's file name by a small `DocumentDownload` service; the send confirmation says the PDF is archived and attached; a refused send closes its confirmation and names the likely cause (a missing billing address) without pre-checking it (CLAUDE.md §23).

### The transitional state after 3a — documented, not scope leakage

After 3a, Admin archive/download and the email attachment work. **The customer's `/invoice/{token}` page and the public PDF path remain unfinished until 3b**: the emailed link still points at a Website page that does not exist. The attached PDF means the customer holds the issued document in the meantime. 3b's approved boundary: the read-only page (a Void invoice shown as cancelled, its archived PDF still downloadable), `/invoice/{token}/pdf` proxying a public token endpoint (404/410 as the read, never consuming the link), `PublicInvoiceDto.documentAvailable`, the token-exposure and logging rules extended to `/invoice/`.

### Recorded for the legal reviewer, not changed (SRS Q20)

The printed invoice date is the **creation** instant's Berlin date (D111 Part 6), while the document is now **issued at send**. A Draft created on 30 December and sent on 2 January prints the earlier date and the earlier year's number. Whether that is acceptable is the legal reviewer's question; Slice 3a changes neither the date nor the numbering.

### Found while implementing

- **Found in the pre-commit code review, and fixed before commit: the first version removed the file after *any* commit failure.** A cancelled or connection-lost commit is ambiguous — the row may have committed — and deleting then would have left a `Sent` invoice pointing at a missing archive, with no email sent and no way to resend. Cleanup is now limited to `ConflictException`, and the commit no longer takes the request's cancellation token. The pre-existing photo-upload compensation has the same shape and is deliberately unchanged by this slice.
- **`LocalDiskFileStorage.SaveAsync` now removes a file it created when the write fails part-way** (a full disk, a cancelled request). Only a file this call created with `CreateNew` is removed — an existing file is never touched, which a test pins. Without it, a failed write could leave a truncated file under a key that looked stored.
- **`OpenReadAsync` reports a missing file without its path**, and chains no inner exception: the BCL's `FileNotFoundException` names the absolute path, which carries the storage key into the error log and a notification's failure record.
- **Residual, accepted:** other operating-system I/O failures (a disk fault mid-write) still carry the OS's own message, which may name the path, into the server's error log. Response bodies never carry it (unmapped 500s have no detail).
- **Eighteen existing API tests created customers without an address**; sending now refuses them (409), so their fixtures gained one. The two API hosts gained a fictional `.test` company identity.
- **The PDF tests ran locally** — Windows Application Control's block on `PdfSharp.System.dll` is intermittent, not permanent (the documented `--no-incremental` rebuild clears it). CI's Linux job remains their verification.

### Verification

Tests measured locally from clean builds: Domain 442 → 455, Application 552 → 588, Infrastructure 424 → 453 (LocalDB), Api 517 → 535 (LocalDB), Documents 23 → 27, Website 1,136 and MediaPrep 20 unchanged — **3,214**. Dashboard 108 → 124 specs, lint clean, build succeeding. Migration #15 `AddInvoiceDocumentFileUrl` adds exactly the nullable column; no pending model changes. A staged concurrent-send race through the real handler, LocalDB, disk and renderer (both sends held after their write until both have written) passed across five consecutive runs of 15 races each. Seventeen mutations — writing after the commit, no cleanup after a lost race (caught by the Application tests and by the real race), cleanup after *any* commit failure, the commit taking the request's cancellation token, a fresh render as the attachment, no Status token, an anonymous download, `hasDocument` always true, the file name from the key, the configuration error as an `InvalidOperationException`, no rendering wrap, `Send` dropping the key, a path-leaking missing-file error, a link-only retry fallback, no partial-write cleanup, a Draft download not refused, and the Dashboard capability ignoring the role — were each caught and restored byte-identical. Browser QA against a separate database (`RenoTrack_Slice3aQA`) is recorded in `PROJECT_STATE.md`.

---

## D114 — The Customer's Invoice Page and Its PDF: a Read-Only Bearer Link That Serves the Archive and Nothing Else

**Phase 14 Slice 3b.** Approved by the Product Owner before implementation, as eleven numbered decisions plus the wording rules below. 3b is the customer half of Slice 3: the emailed `/invoice/{token}` link resolves to a page, and the PDF archived at send (D113, BR-15) can be downloaded through it. **Slice 3a's behaviour is unchanged**: send, archive, Admin download, email attachment, retry and storage are untouched.

### Decision

1. **A public document endpoint, `GET /api/v1/public/invoices/{token}/document`**, on `PublicController`. It is anonymous, inherits the class-level `public` rate-limit policy, and shares one bucket with the invoice read: 30 requests per 60 seconds per client by default (D65). It answers as follows:
   - `application/pdf`, `Content-Disposition: attachment` named by `InvoiceDocumentFileName`, `Cache-Control: no-store`, `nosniff`. These are the Admin download's headers.
   - Status is ignored: Open, Paid and Void all serve the same archived bytes.
   - **404** for an unknown token and a non-invoice token alike. It uses the read's own text, so the two endpoints answer an invalid link identically.
   - **410** for expiry.
   - **409** with fixed text for an invoice that has no archive (sent before 3a). The text names no number, id or key.
   - **500 with no detail** for a missing file. It is never regenerated.
2. **`GetPublicInvoiceDocumentByTokenQueryHandler` depends on `ITokenLinkRepository`, `IInvoiceRepository` and `IFileStorage` only.** It has no `IPdfGenerator`, so it cannot render, and no `IUnitOfWork`, so it cannot consume the link. A reflection test pins both absences. It repeats the read's token checks inline, because Sequence Diagram §12 says not to build a shared validator. Expiry uses `DateTime.UtcNow`, as the read does: the page and its download must never disagree about one link, and changing the clock belongs to the time-policy slice. It loads no Project or Customer.
3. **`PublicInvoiceDto.DocumentAvailable`**, a boolean set to `DocumentFileUrl is not null`. It is the only field added to the public contract. The storage key, the file path and the internal Invoice id never leave the server, and property-set tests on both the Application DTO and the raw JSON pin this.
4. **The existing public read no longer names an internal id.** Its Invoice lookup's `NotFoundException(entity, id)` became the fixed text `"This link is not valid."` (approved decision). That lookup is reachable, because TokenLinks has no foreign key (CLAUDE.md §21), and it put the Invoice id into an anonymous ProblemDetails `detail`.

   **Security-hardening addition, found during implementation and approved afterwards.** The same handler's Project and Customer lookups used the same `(entity, id)` overload, and they were changed to the same fixed text. Both are guarded by real foreign keys, so they are hard to reach, but the surface is anonymous. This is the only change of its kind in 3b. **It does not extend to any other public endpoint**, and no other public-endpoint hardening was made.
5. **The Website page `/invoice/{token}`** matches `EmailMessageFactory.InvoiceUrl` exactly, so the link emailed since Phase 8 now resolves. It is server-rendered and read-only, with four outcomes like the Angebot page:

   | State | HTTP | Content |
   |---|---|---|
   | Open | 200 | Number, "Für {name}", Netto / zzgl. MwSt / Gesamtbetrag, "Fällig am", PDF link |
   | Paid | 200 | "Diese Rechnung ist bezahlt.", amounts, **no due date**, PDF link |
   | Void | 200 | "Diese Rechnung wurde storniert und ist nicht mehr zu zahlen.", amounts, **no due date**, PDF link, "Das PDF zeigt die Rechnung so, wie sie ausgestellt wurde." |
   | No archive (any status) | 200 | No link; "Ein PDF dieser Rechnung ist hier nicht verfügbar." |
   | Not found | 404 | "Dieser Link ist nicht gültig" |
   | Expired | 410 | "Dieser Link ist abgelaufen" … "Bitte wenden Sie sich an uns, wenn Sie die Rechnung erneut benötigen." **No promise of a new link**: an invoice link cannot be re-issued (D99 covers Angebote only) |
   | Unavailable | 503 | "Ihre Rechnung ist gerade nicht abrufbar … Das liegt an uns, nicht an Ihrem Link." |

   The VAT is the total the API sends. The per-rate lines, the description and the service period are printed on the PDF and are **not** added to the page (approved decision 11).
6. **The Website PDF route `/invoice/{token}/pdf` is a Razor Page.** Its route carries the `token` parameter, and with it every protection keyed on that name. It is a server-side passthrough of the archive:
   - the response is **buffered first**, then checked: `application/pdf`, the `%PDF-` signature, and at most **10 MiB** (`CustomerInvoiceDocument.MaxBytes`), enforced on the bytes read as well as on a declared length;
   - only then is it served as an attachment;
   - the file name is **re-derived** by `CustomerDocumentFileName` through the API's own allowlist (`[A-Za-z0-9-]` plus `.pdf`, fallback `Rechnung.pdf`), so a real invoice keeps the email's name and nothing can break the header;
   - every failure renders the Website's own German page with its own status: 404 invalid, 410 expired, 404 "Kein PDF verfügbar" for the API's 409, and 503 for an outage, a wrong media type, a missing signature, an oversized body or a dropped connection.
7. **`IPublicInvoiceClient` / `PublicInvoiceClient` is a second typed client with its own mirrored types** (`CustomerInvoice`, `CustomerInvoiceStatus`, outcome enums). The Website still references no backend project.
   - A 200 missing any field, or carrying an undefined status (including an integer), is an outage. It is never a zero-euro invoice or an "Open" that was really "Void".
   - **Both typed clients are registered by `PublicApiClientRegistration.AddPublicApiClient`**, which adds the base address, the timeout, `ClientAddressForwardingHandler` and `RemoveAllLoggers()`. No client can now be registered without the logging removal, which is the line that keeps the token out of `System.Net.Http.HttpClient.*` logs.
   - The browser never calls the API.
8. **Token exposure.** The token appears in exactly one place a page renders: the same-origin `href` of the PDF link (and the "Zur Rechnung" link on the PDF route's failure pages).
   - `TokenExposure` now takes the allowed route prefix, `/invoice/` for invoice pages and `/angebot/` for Angebot pages. Each flow may link only within itself.
   - It is never in visible text, an input or a query string.
   - Every invoice route answers with `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`, `nosniff` and `X-Frame-Options: DENY`, from `CustomerSecurityHeaders`, unchanged.
9. **Marketing metadata stays off the invoice routes, through both guards.** `MarketingPageConvention` refused page names under `/Angebot`; it now also refuses those under `/Invoice`, so the first guard covers the new pages as it covers the Angebot ones. `MarketingPageGuard` already refused any endpoint with a `token` parameter. Neither guard is weakened because the other exists (CLAUDE.md §25).
10. **Logs.**
    - API: `RouteDiagnostics` and the hosting-scope suppression key on the route parameter name, so the new route was covered without edits. `PublicTokenLogScopeTests` now drives the invoice read and the document download as well.
    - Website: `TokenLoggingTests` drives six page scenarios and seven PDF scenarios through the real typed client with `System.Net.Http.HttpClient` at `Trace`, and asserts message, state, exception and scopes.

### Accepted properties of the bearer-link model, stated rather than implied

- **Whoever holds a valid link can download the archived PDF, including the customer's address printed on it.** The JSON read withholds the address; the document does not, because the document is the issued invoice. The person the email reached already holds the same bytes as its attachment. Someone who was forwarded only the link gains the address. That is the bearer-link model (Architecture.md §7.2), approved for this slice: no customer account or authentication is introduced, and the token lifetime and re-issue policy are unchanged.
- **The link stays in the browser's history and download list.** `no-store` keeps the page and the file out of shared caches and the back-forward cache. **It does not remove the URL, and with it the token, from browser history, and it does not remove the download list's record of the source URL.** That is an inherent property of a URL that is itself the credential, accepted for this design. The link's expiry limits how long such a record stays usable.
- **The PDF of a voided invoice looks payable**, because the archive is the issued document and prints no status (D113 decision 2). The page says it is cancelled, beside the link.

### Alternatives considered

- **The Website rendering or regenerating the PDF.** Rejected: it would be the re-derived document BR-15 forbids, and the Website has no PDF library.
- **Proxying the Admin endpoint.** Rejected: it would need staff credentials in the Website.
- **Streaming instead of buffering.** Rejected: once bytes flow, a failure can no longer become an honest status page, and the body cannot be checked first.
- **Growing `IPublicAngebotClient`.** Rejected: its name would be wrong, and renaming it would churn Angebot code.
- **A public 404 for "no archive".** Rejected: the Website could not then tell "invalid link" from "no PDF", and would tell a valid link holder their link is broken.
- **`inline` instead of `attachment`.** Rejected, to match the Admin download and the email's attachment name.
- **Adding VAT lines, description or service period to the public read.** Out of the approved boundary; the PDF carries them.

### What deliberately did not change

- No migration (still 15) and no Domain change.
- No Dashboard change.
- No change to Send, the archive, the Admin download, the email, retry or `IFileStorage`.
- No change to the token lifetime (`TokenLink:LifetimeDays`, 30), to re-issue (still Angebot-only), or to any clock.
- The remaining 30-day-versus-due-date gap is still recorded in `NEXT_STEPS.md` §8g. The expired page points the customer to the company and promises nothing.

### Verification

**Measured locally on 2026-10-12, after Windows Application Control's machine-wide block (`0x800711C7`) had cleared.** While it held, nothing could execute and nothing was counted. During the runs that followed it recurred intermittently; each blocked run was discarded and rerun after the documented non-deterministic rebuild.

- **Tests: 3,449, all passing.** The baselines are the Slice 3a figures.
  - Domain 455 (unchanged)
  - Application 588 → **611** (+23)
  - Infrastructure 453 (unchanged, LocalDB)
  - Api 535 → **562** (+27, LocalDB)
  - Website 1,136 → **1,321** (+185)
  - MediaPrep 20 (unchanged)
  - Documents 27 (unchanged)

  The full .NET matrix was run twice, before the mutations and again after a clean rebuild of the restored tree, with identical counts.
- **Dashboard:** 124 specs passing, lint clean, build succeeding (393.60 kB, unchanged; no Dashboard code changed).
- **Build:** 0 warnings, 0 errors, from a `--no-incremental` solution build.
- **Migrations:** still **15**. `dotnet ef migrations has-pending-model-changes` reports no changes since the last migration.

**Mutations: 19, each caught and restored byte-identical** (SHA-256 checked before and after):

1. an `IPdfGenerator` added to the public document handler;
2. the link marked used on download;
3. Void refused;
4. expiry unchecked;
5. the entity type unchecked;
6. `documentAvailable` always true;
7. the read's 404 naming the Invoice id again;
8. `RemoveAllLoggers()` dropped from the shared registration (59 token-logging failures, across the Angebot and invoice scenarios alike);
9. the PDF media-type check removed;
10. the `%PDF-` signature check removed;
11. the size bound removed;
12. the file name passed through verbatim;
13. "no document" answered as 503;
14. the due date shown for every status;
15. the token moved into a query string;
16. `/Invoice` dropped from the marketing convention's refused prefixes;
17. the Void banner removed;
18. the token-route headers keyed on another parameter name;
19. `no-store` removed from the API's public document response.

**Not counted:**
- Two first forms of mutation 1 and the first forms of 9–11 did not compile: `if (false)` is an unreachable-code error under warnings-as-errors. Each was rewritten with a condition the compiler cannot fold, and only the rewritten forms count.
- A twentieth mutation, an `[Authorize]` on the public document action, cannot be built at all: the ASP0026 analyzer refuses an `[Authorize]` that the class-level `[AllowAnonymous]` would override. It was dropped.

**Browser and HTTP QA** used a separate, freshly migrated database, `RenoTrack_Slice3bQA`, with its own storage root, `storage-slice3bqa`. The data was seeded through the real API:
- a phone Lead with an address, an Angebot at 7 % and 19 %, review, the customer's approval by token, and conversion to a Project;
- five invoices, all sent, so each was archived. One was then marked paid and one voided. One had its key cleared by SQL to stand for an invoice sent before archiving, and one had its link expired by SQL.

The API ran on its https profile. The Website ran from its `dotnet publish` output, started from the publish directory, in Production. The results:

- **Open, Paid and Void:** page 200, with the approved copy. Paid and Void show no due date. Void shows the cancelled banner and the as-issued note.
- **PDF downloads:** `/invoice/{token}/pdf` returned 200 for all three, `application/pdf`, `attachment; filename=Rechnung-RE-2026-0000n.pdf`, and **byte-identical to the archived file on disk** (`cmp`), Void included.
- **Headers:** `Cache-Control: no-store, no-cache, must-revalidate`, `X-Robots-Tag: noindex, nofollow, noarchive`, `Referrer-Policy: no-referrer`, `nosniff` and `X-Frame-Options: DENY` on every page and every PDF response.
- **No document:** the page is 200 with "Ein PDF dieser Rechnung ist hier nicht verfügbar." and no link. Its `/pdf` is the Website's own 404 page, "Kein PDF verfügbar", with a link back to the invoice.
- **Expired:** 410 on the page and the PDF, with no promise of a new link.
- **Unknown token:** 404 on both, and the unknown token is not echoed.
- **API stopped:** 503 on both, with the outage copy.
- **Links never consumed:** after every download, no invoice link had `UsedAt` set.
- **Raw HTML of every state (curl):** the token appears exactly once on each document page, in the same-origin PDF `href`. It appears once on the PDF failure pages, in "Zur Rechnung". There is no storage key, no `/api/v1` and no API origin in any page or header.
- **Logs:** the API log (2,404 lines) and the Website log (53 lines) were searched for 19 needles: every invoice token, the Angebot token, both unknown tokens, every storage key and file name, and the storage root. **0 hits.** The outage was logged at `fail` with no token.
- **Layout and keyboard:**
  - At 375 px in the light scheme, no horizontal overflow, with the stylesheet applied.
  - Keyboard: the first Tab lands on the PDF link with a visible 3 px `:focus-visible` outline.
  - At 200 % text (root font size raised in the page; the browser's own font setting was not available to the harness) the no-PDF page does not overflow.

**Two defects found by QA, both pre-existing and recorded rather than fixed (Product Owner decision).** Both come from Phase 11 styles in `customer.css` and reproduce identically on the existing Angebot page:
1. **200 % text on 375 px:** the summary's total row (`.customer-summary-total`) cannot wrap. A one-word label plus a `white-space: nowrap` amount needs 381 px in a 213 px column on the invoice page (392 px on the Angebot page), so the page scrolls sideways.
2. **Dark mode:** `.customer-button-primary` is white on `#7fb0e0`, which is **2.29:1** and fails WCAG AA. In the light scheme it is 8.95:1.

Both are recorded in `NEXT_STEPS.md` §8h.

---

## D115 — Admin Editing of an Inspector-Owned Angebot: Same Edit Lock, One Named Way Out of Review, and a Version on Every Write

**Approved by the Product Owner before implementation** (finding A, `NEXT_STEPS.md` §8b), as fourteen numbered decisions and six follow-up answers. It resolves the contradiction between SRS §3.4 ("Admin (reviews/edits)") and `PermissionMatrix.md` §3 (Admin `R`) **in favour of SRS §3.4**.

### Context

The Product Owner required an Admin to have the Inspector's full operational capability on an Angebot, so that a small fix does not need a round trip through Request Changes. Until now the Admin was `R` on a draft, "to keep authorship and accountability clean", enforced in three places: the `Inspector` role gate on every builder endpoint, `EnsureAngebotOwnership` in every builder handler, and `canEdit: isInspector && …` in the Dashboard.

A second human editor met D96's revisit trigger: *a second, independent path that can transition an Angebot … concurrently*. **Reading the code found two existing hazards, and real SQL Server then reproduced both against `main`'s model before anything was changed** (`AngebotConcurrencyTests`, 14 cases, every one failing there):

1. **Stored totals drifting from the lines.** Two editors changing two different lines both committed. Each stored the totals computed from its own view, so with lines adding up to €440.00 net the stored `NetTotal` ended at €370.00 or €190.00.
2. **The edit lock bypassed by a stale editor.** An edit staged while the Angebot was a Draft committed after it had been submitted or approved. The stale writer never writes `Status`, and an edit that moves no money writes no total either (`Money` is a record, so an unchanged total is not marked modified). Such an edit wrote nothing to the `Angebote` row, so no predicate could refuse it.

### Decision

1. **States.** An Admin edits only in `Draft` and `ChangesRequested`, under the same Domain edit lock as the Inspector. `EnsureEditable()` is unchanged. `ApprovedInternally` and every later state stay immutable, so `CustomerApproved` stays immutable and invoice creation's live read of the rate mix stays safe.
2. **No editing while `InReview`. Instead, one explicit Admin-only transition: `InReview → Draft`, "Zur Korrektur zurückholen"** (`Angebot.ReturnForCorrection()`, `POST /api/v1/angebote/{id}/return-for-correction`, SRS FR-5.5). It records no comment, sends no email and sets no `ReviewedByAdminId`. Considered and rejected:
   - **A1, Request Changes first.** It is exactly the round trip the requirement removes: a required comment and an email to the Inspector.
   - **A2, direct editing in `InReview`.** It makes the lock role-dependent, because an Inspector is `R` in review (§4). That rule has no home: a role parameter on Domain methods breaks CLAUDE.md §2 ("never 'who is calling'"), and a handler status check breaks §6.
3. **Re-approval is structural.** A corrected Angebot is a Draft again, so it must be submitted and approved again. The review gate (BR-1) still stands between the correction and the customer. **Self-approval is allowed**: the Admin who corrected may approve. There is no four-eyes rule.
4. **Authorship never moves.** No Admin action changes `CreatedByInspectorId`. **The audit trail replaces the old accountability reason:**
   - `AngebotEditedByAdmin` for every Admin builder mutation;
   - `AngebotReturnedForCorrection` for A3;
   - both logged against the Angebot, after the save.

   The details name the operation and the section/item association only (`operation=ItemUpdated; sectionId=12; itemId=40`): no amounts, no text, no customer data. **Inspector builder mutations stay unaudited.** This refines CLAUDE.md §10 rather than reversing it: the accountability question only arises when the editor is not the author. Audit remains best-effort (D50).
5. **Which actions.** An Admin may:
   - add and remove sections and items, and edit an item;
   - use the Catalog picker while editing;
   - submit **any** `Draft`/`ChangesRequested` Angebot. No "corrected draft" state or flag was invented, because the Domain cannot tell one draft from another;
   - return an Angebot for correction.

   **Non-goals:** Admin create, duplicate and save-as-Catalog; authorship on someone else's behalf.
6. **Concurrency, Level 1: `Angebot.Version`.**
   - An `int` with a private setter, configured with `.IsConcurrencyToken()`.
   - Every public state-changing method increments it exactly once, after its guards pass. There are twelve such methods, pinned by a reflection inventory.
   - Every Angebot write, a description-only edit included, therefore becomes `UPDATE Angebote … WHERE Version = @original`.
   - A stale writer matches no row. EF rolls its whole batch back, child rows included, and D96's `UnitOfWork` translation answers 409.

   **Why an explicit Domain counter and not a hidden `rowversion`:** a `rowversion` changes only when its own row is updated, and a child-only edit does not update the root. Making a `rowversion` work would need a `DbContext` hook that marks the root modified, which nobody can see by reading a handler. The counter carries no business meaning: it is opaque, and a duplicated Angebot starts above zero because `CopyTree` uses the ordinary mutators.
7. **Concurrency, Level 2: `expectedVersion`.**
   - **Which writes carry it:** every write that can change content or move the Angebot through review. That is the five builder writes, submit, return for correction, **approve** and request changes. Approve is included so that an Admin cannot approve a document someone else corrected and resubmitted in the meantime.
   - **How it travels:** in the body for `POST`/`PUT` (`[JsonRequired]`, so a missing value is a 400 and never a default of 0), and as a required query parameter on a `DELETE`.
   - **Not `If-Match`:** that convention answers 412, and the approved contract is 409.
   - **Send, resend and convert carry none:** the content is frozen by then.
8. **Handler order:** validate → load (404) → ownership, Inspector only (403) → `AngebotFreshness.EnsureExpectedVersion` (409) → Domain → save → audit → notification. Ownership comes before the version check, so a non-owner learns nothing about the version.

   **The freshness check is a recorded, narrow exception to CLAUDE.md §6**, on D99 Part 2's footing. It asks whether the *request* is fresh, which is not a business rule, and there is no Domain guard to defer to: the aggregate has no notion of what a caller last read. Business invariants stay in the Domain.
9. **One generic 409, sanitised at the API boundary.** A stale version and a lost race share `ConflictException.ConcurrentChangeMessage`, one constant used by both `UnitOfWork` and the freshness check. It names no id, table or version. **The third cause, "no longer editable", is the Domain's own `InvalidOperationException`, whose message names the Angebot id and its status** — and D59 publishes a mapped exception's message as `detail`. Found in the final design pass and closed before commit:
   - The nine versioned writes carry `[GenericConflictResponse]` (`RenoTrack.Api.ErrorHandling`).
   - The capture middleware that already records route facts before ASP.NET clears the endpoint (`RouteDiagnostics`) records the marker too.
   - `ProblemDetailsExceptionHandler` then publishes **one fixed detail** for every 409 on a marked endpoint, whatever caused it, and sets `instance` to the route template, so the body carries no id at all.

   **Why at the boundary:** the Domain keeps its precise message and the full exception is still logged at Warning, so no diagnostic value is lost. Rewrapping it in the Application layer would break CLAUDE.md §17. Unmarked endpoints (create, duplicate, send, resend, convert) keep their specific, caller-authored 409s.

   The Dashboard shows one message for every 409 on the Angebot screen, closes the dialog and re-reads (D81).
10. **Scope and identity follow D88.** Builder and submit commands carry `RequestingInspectorId` (`null` = Admin, unrestricted) and `PerformedByUserId` (the actor). Both come from the token, through the controller's existing fail-secure helper. The handler calls `EnsureAngebotOwnership` only when `RequestingInspectorId` is set.
11. **No review email when an Admin submits.** SRS FR-9.2 names "an Inspector submits" as the trigger, and an Admin is one of the people that email informs. The `if` only chooses whether a side effect fires, which §6 allows.
12. **Migration #16 `AddAngebotVersion`:** `Version int NOT NULL DEFAULT 0`, with non-empty `Up`/`Down`, reviewed by hand. No other schema change.

### Consequences

- **The two baseline hazards are closed.** The same 14 LocalDB cases now pass, on repeated runs:
  - concurrent edits of different lines leave exactly one winner and totals that match the lines;
  - an edit staged on a Draft cannot land after submission or approval;
  - description-only edits participate in the token;
  - a stale `PUT` cannot overwrite newer content (Application and API tests).
- **Every Angebot write now contends**, including `Send` and the customer's decision. That is correct: two writers on one Angebot never both commit. D96's and D99's race suites still pass.
- **The Angebot write contract changed for every client.** The Dashboard is the only client. API tests reach the endpoints through one helper that reads the version first. The tests that pinned the old "Admin is refused" rule were inverted, not deleted.
- **Mutation-tested.** Each of these was caught and restored byte-identical:
  - removing the token;
  - skipping one increment;
  - dropping the ownership guard;
  - inverting the audit condition;
  - dropping the approval's freshness check;
  - sending the review email on an Admin submit;
  - opening A3 to an Inspector;
  - making the scope helper fail open;
  - narrowing a builder role gate back to Inspector;
  - on the Dashboard: offering A3 to an Inspector, sending a fixed version on approve, and removing the 409 handling;
  - removing the boundary's 409 rewrite, and removing the marker from the line-correction endpoint.
- **Not changed:** Lead (no token, no transition), the public token pages and DTOs, invoices, revisions (finding B / OQ-4), the audit UI (Phase 15), and BusinessRules.md (BR-1 still holds).

---

## D116 — `System.Security.Cryptography.Pkcs` Pinned to 10.0.15 (Security Fix, Not Suppression)

**Repository health, independent of any phase.** It is its own branch from `main` at `97cff8d`, and shares no commit with the open Finding A pull request (#39). D115 is the number #39 uses, so this entry takes the next one and the two never collide.

**Problem:** On 2026-10-13 GitHub published two advisories against `System.Security.Cryptography.Pkcs`. For the 10.x line, both affect `>= 10.0.0, <= 10.0.12`, and both are patched in **10.0.13**:
- **GHSA-2fmv-rv2c-59x7** (CVE-2026-70162, moderate) — .NET denial of service;
- **GHSA-846f-f764-76mx** (CVE-2026-84008, high) — .NET denial of service.

No project references the package directly. For `net10.0`, `RenoTrack.Infrastructure` resolved it transitively at **10.0.0**, the highest of the minimums its dependencies declare:
- `MailKit` 4.17.0 → `MimeKit` 4.17.0 requires `>= 10.0.0` — the floor that wins;
- `Microsoft.EntityFrameworkCore.SqlServer` 10.0.10 → `Microsoft.Data.SqlClient` 6.1.1 requires `>= 9.0.4`;
- `PDFsharp-MigraDoc` 6.2.4, directly and through `PDFsharp` 6.2.4, requires `>= 8.0.1`.

Through project references the same version reached `RenoTrack.Api`, `RenoTrack.Api.Tests`, `RenoTrack.Infrastructure.Tests` and `RenoTrack.Documents.Tests`. NuGet audit then broke restore there: NU1902 (moderate) is an error under D3's `TreatWarningsAsErrors`. NU1903 (high) stays a warning, because D3 lists it in `WarningsNotAsErrors`. The defect predates its discovery: `main` at `97cff8d` resolved the same version and passed CI only because its last run preceded the advisories. It surfaced when PR #39's CI run failed in `build-and-test`.

**Alternatives considered:**
- (a) Suppress NU1902 (`NoWarn` or `WarningsNotAsErrors`) and move on.
- (b) Upgrade `MailKit`, `Microsoft.EntityFrameworkCore.SqlServer` and `PDFsharp-MigraDoc` until each pulls a patched version.
- (c) Central package management with transitive pinning.
- (d) Pin the transitive package directly, in the one project that introduces it.

**Final decision:** (d). One explicit `<PackageReference Include="System.Security.Cryptography.Pkcs" Version="10.0.15" />` in `RenoTrack.Infrastructure.csproj`, with a comment naming both advisories. A direct reference outranks the transitive minimums, and it flows through project references to every project that resolved the vulnerable version. No other package, warning setting or project changes.

**Why 10.0.15:** 10.0.13 is the advisories' minimum patched version. 10.0.15 is the current stable 10.x release: published on nuget.org on 2026-11-10, listed, with no listed vulnerability and no dependencies declared for `net10.0`, so it adds nothing else to the graph. Every declared minimum above (10.0.0, 9.0.4, 8.0.1) is below it, so no downgrade arises. No prerelease and no 11.x version was considered.

**Why chosen:**
- (a) hides a confirmed vulnerability rather than closing it. That is D4's rule: suppressing a real advisory is never the default, and D3's escape hatch exists for triage time, not for this.
- (b) is three unrelated dependency upgrades, each with its own behaviour to verify, to fix one package that one line fixes.
- (c) is a repository-wide restructure the problem does not need.
- (d) is one line, exactly the shape D4 established for `Microsoft.OpenApi`, and it removes the vulnerable version.

**Consequences:**
- Restore no longer reports NU1902 or NU1903 for this package, and every affected project resolves 10.0.15.
- The pin is a floor the three upstream packages do not know about. When one of them later requires a newer `Pkcs`, NuGet raises a downgrade error (NU1605) rather than silently resolving lower, so the pin cannot go stale in the unsafe direction. It is raised or removed then.
- D3's `NU1903` exemption is unchanged. It let the **high**-severity advisory through as a warning, and only the moderate one stopped the build. Revisiting that exemption is a separate decision, not made here.

---

## D117 — Production User Management: a Provisioning Tool for Admins, Dashboard Management of Inspectors, and a Forced Password Change

**Slice 1 of the go-live sequence.** Branch `feature/slice-1-user-management` from `main` at `ffc12fc`. Resolves **SRS OQ-1**, and amends D63/D64's "no code path creates a user in Production".

**Problem:** A Production database had schema and roles and nobody able to sign in. No code path created a user there (D63, D64), and `PermissionMatrix.md` §8's "Create/deactivate Inspector accounts" and "Change own password" rows had no endpoint. The system could not be operated by a real company.

**Final decision — seven parts, approved one by one:**

1. **The first Admin comes from a console tool, `tools/RenoTrack.AccountProvisioning`.** Not from startup, not from an anonymous endpoint, not from SQL. The API binary keeps no path that creates an Admin. The tool is D64's recorded escalation path.
   - Verbs: `provision-admin --email --name [--additional-admin]` and `reset-admin-password --email`.
   - It **verifies** the database exactly as Production startup does (`DatabaseInitializer`, `Verify`), and never migrates. An unprepared database exits 2 and is left untouched.
   - **A password is never an argument.** Any argument after the verb containing `password`/`passwd`, or equal to `-p`, is refused. The password is prompted for twice with hidden input, or read from the first line of redirected standard input. The connection string comes from `ConnectionStrings__RenoTrackDb`, never from an argument.
   - Exit codes: 0 success, 1 usage, 2 database not ready, 3 refused, 4 password rejected by the policy.
2. **Inspector passwords are temporary, and changing them at first sign-in is forced.** Migration #17 (`AddUserMustChangePassword`) adds `AspNetUsers.MustChangePassword` (`bit NOT NULL`, existing rows `false`). The access token carries `pwd_change_required` while it is set.
   - `ForcedPasswordChangeMiddleware` refuses, with a 403 ProblemDetails, every endpoint that requires authorization (`IAuthorizeData`) for such a token.
   - Exempt: endpoints marked `[AllowedDuringPasswordChange]` (`PUT /api/v1/account/password`) and anonymous endpoints, `POST /api/v1/auth/refresh` and login among them. `POST /api/v1/leads` is unaffected.
   - Refresh re-reads the flag from the account, so a refreshed token keeps the claim until the change succeeds.
3. **An Admin resets an Inspector's password.** It sets a new temporary password, forces a change, clears the lockout, and revokes every refresh token of the account, all in one transaction.
4. **Additional Admins come only from the tool**, with `--additional-admin`. The Dashboard never creates, deactivates, reactivates or resets an Admin.
5. **Reactivation is included**, beside deactivation. Deactivation revokes every refresh token in the same transaction.
6. **The password policy is 12 characters minimum, plus upper, lower, digit and non-alphanumeric.** It is configured once, in `IdentityRegistration.AddRenoTrackIdentityStore`, which the API and the tool share, so the two cannot drift. `RequireUniqueEmail = true`. Identity's lockout defaults (5 attempts, 5 minutes) are unchanged by decision.
7. **The access-token tail is accepted.** Reset, own change and deactivation revoke refresh tokens immediately. **Access tokens already issued are not revoked** and stay valid until they expire: `Jwt:AccessTokenMinutes`, 15 by default, with `ClockSkew = 0`. Revoking them would need per-request state the JWT design (D60) deliberately avoids. API tests prove both halves: the old access token still works after the event, and the old refresh token is refused.

**The refusal contract for Admin account actions** is checked in this order, each step before the next:
1. validation → 400;
2. load → 404, with the fixed detail "The user account was not found." (it names no id);
3. target role → 409 "Only Inspector accounts can be managed here." This includes the calling Admin's own account;
4. state → 409. "The account is already inactive." / "The account is already active." / "Reactivate the account first." (a reset on an inactive account).

A duplicate email is 409 "An account with this email already exists.", compared case-insensitively. An Inspector caller gets an empty-body 403 (the role attribute), and an anonymous caller 401.

**Five paths stay distinct**, and only two of them create users:
- A. The tool creates an Admin.
- B. An authenticated Admin creates an Inspector (`POST /api/v1/users/inspectors`). The role is fixed by the endpoint; the body has no role field, and a reflection test pins the command's parameters.
- C. An Admin resets an Inspector's password.
- D. A user changes their own password (`PUT /api/v1/account/password`). This requires the current password: a wrong one counts towards lockout and returns 400 keyed `CurrentPassword` with `PasswordMismatch`.
- E. Normal startup **never creates a user**, in any environment except D64's guarded Development bootstrap. `StartupCreatesNoUsersTests` pins this for both a Development and a Production host.

**User and role are created in one transaction.** `CreateAsync` and `AddToRoleAsync` are not transactional on their own, so `StaffAccountService` wraps both, with a unique-index violation mapped to the duplicate refusal. Any other failure rolls back and surfaces as `StaffAccountProvisioningException`. It derives from `Exception` directly, so D59 maps it to 500, never 409. An Infrastructure test, and a tool test, inject a role store whose `AddToRoleAsync` throws and prove that no user row remains.

**Where it lives:**
- `IStaffAccountService` (Application) is implemented by `StaffAccountService` (Infrastructure). `ApplicationUser` stays Infrastructure-only (D53), so Application sees `StaffAccountDto`, never the entity.
- Handlers follow CLAUDE.md §6. Audit actions are `AccountProvisioned`, `InspectorAccountCreated`, `UserAccountDeactivated`, `UserAccountReactivated`, `UserPasswordResetByAdmin` and `UserPasswordChanged`, all against entity type `User`. Their details name a role or nothing, **never a password**.
- `ProvisionAdminAccountAsync` is public on the concrete class and absent from the interface, so no Application handler can reach it.

**Endpoints** (all Admin-only except the last):
- `GET /api/v1/users/accounts`
- `GET /api/v1/users/{id}/open-work`
- `POST /api/v1/users/inspectors` (201, no `Location`)
- `POST /api/v1/users/{id}/deactivate`
- `POST /api/v1/users/{id}/reactivate`
- `POST /api/v1/users/{id}/password-reset`
- `PUT /api/v1/account/password` (both roles) — returns a fresh `AuthResponse`, because the caller's own refresh tokens were revoked with the rest.

`AuthResponse` gains `mustChangePassword`.

**Dashboard:**
- `/benutzer` (Admin, `roleGuard('admin')`) lists every account. It offers controls only on Inspector rows, decided by the tested `user-capabilities.ts`.
- Deactivation is confirmed with the Inspector's open work (D83). Every write re-reads (D81).
- Temporary passwords are generated in the browser from the Web Crypto API, shown once, and cleared when the dialog closes.
- `/konto/passwort` serves both a voluntary change and the forced one. While the session carries `mustChangePassword`, every other guard redirects there and the navigation is empty.
- Errors are mapped by status code and field key, never by `detail` (CLAUDE.md §23).

**Alternatives considered:**
- (a) An anonymous "first-run" setup endpoint. Rejected: an unauthenticated route that creates an Admin is a standing race on every fresh deployment.
- (b) Seeding an Admin from configuration at startup. Rejected: it is D64's guard problem in Production, where a guard failing open mints a privileged account.
- (c) Admins creating Admins in the Dashboard. Rejected for v1: a compromised Admin session could mint persistent Admin access. The tool needs database access, which is a different, operator-level credential.
- (d) Revoking access tokens immediately, through a per-request security-stamp or denylist check. Rejected: it adds a database read to every request to shorten a window that is already at most 15 minutes.

**Consequences:**
- **CLAUDE.md §22's "no code path creates a user account in Production" is replaced** by: *startup never creates a user; only the provisioning tool (Admins) or an authenticated Admin action (Inspectors) does.* `DatabaseInitializerTests` still pins the initializer, and `StartupCreatesNoUsersTests` pins the host.
- DevelopmentBootstrap passwords now meet the 12-character policy too, or creation fails at startup naming the account.
- The tool's tests run in CI's Windows job (`RenoTrack.AccountProvisioning.Tests`, LocalDB), beside `Infrastructure.Tests` and `Api.Tests` (D56).
- **CI covers the Dashboard from this slice on, by Product Owner decision.** `ci.yml`'s `dashboard` job runs install, lint, unit tests and the production build on Linux, independently of the .NET jobs. It installs with `--legacy-peer-deps` because a plain `npm ci` fails on an existing Angular peer-dependency conflict.
- A deactivated Inspector keeps their assigned work. Reassignment stays a separate, explicit action (D89).

**Found during verification — refresh-token reuse narrowed to rotated tokens.** CI ran `After_an_own_change_other_sessions_keep_access_until_expiry_but_cannot_refresh` against real LocalDB, and it failed. D60's reuse detection treated *any* revoked token as theft. So a second session presenting a refresh token that the password change had revoked revoked every token the user held. That included the new pair issued to the person who had just changed the password, who was logged out at their next refresh. This contradicts point 4 ("the caller's new pair works").
- **The fix:** `TokenService.RotateAsync` revokes the chain only when the presented token was *rotated* (`ReplacedByTokenHash` set). A token revoked without a successor — a password change, an Admin's reset, a deactivation, or an earlier chain revocation — gets the same indistinguishable 401 and revokes nothing further. No schema change.
- **Why it does not weaken D60:** reuse detection exists to end an attacker's access when a stolen token and its legitimate twin both rotate. A token revoked without a successor has no live descendants, so there is no access to end. The only live tokens left were issued afterwards to someone who proved the current password.
- **Pinned by:** the own-change test above, an added step in the Admin-reset test (the revoked token presented again *after* the new pair exists), and two mutations — one restoring the old rule and one disabling detection for rotated tokens. `Reusing_a_revoked_refresh_token_revokes_the_whole_chain` and the concurrent-rotation test still pin the theft case.

**Found during verification — `RequireUniqueEmail` had no test of its own.** Mutation M12 switched the option off, and every suite stayed green. `UserName` is always the email, so Identity's own duplicate-UserName check refused the same address first. Point 1's guarantee was therefore resting on a naming convention, not on the option it names. A test now creates two accounts through the shared registration with *different* user names and the same address in different case. Only `RequireUniqueEmail` can refuse the second (`DuplicateEmail`), and the test asserts that refusal.

**Found during browser QA — the header overflowed a 375 px screen by 37 px.** The cause was the new "Passwort ändern" link. Below 600 px the wordmark is now hidden visually, so screen readers still read it and the mark still shows. The bar keeps the language switch, the password link and logout. Hiding the password link instead would have left a phone user no way to change their own password.

**Found during browser QA — a pre-existing Dashboard defect that D117 makes common.** `Auth.restore()` (Phase 10, `1eed2e2`) is documented to answer "no session" with `false` when the stored refresh token is refused. In fact it rethrew the error, so the route guard's observable failed and the initial navigation died: a reload showed a blank page at `/` instead of the sign-in screen. Before D117, a refused stored token after a reload was rare. Now every Admin reset, deactivation, or password change made in another session produces one. The fix is a `catchError` returning `false`. A new spec reproduced the defect before the fix and passes after it, and Dashboard mutation D06 pins it.

**Found during browser QA — the account 404 named the requested id.** The refusal contract's fixed `detail` was correct, but ProblemDetails `instance` defaults to the request path, so the body still carried the id. The API test read only `detail` and could not see it. The Product Owner ruled it a product defect: the whole body names no id. The four `/api/v1/users/{id}/…` actions now carry `[IdFreeNotFoundResponse]`, and their 404 publishes the route template as `instance`. `detail`, the status codes and the 409 messages are unchanged, and no other endpoint is affected. The API test now checks every member except the random `traceId`. Mutation M16 pins `detail` and M23 pins `instance`. The route-restore defect above is also pinned through the real router, once per guard.

---

## D118 — Website → Lead Intake: Server-to-Server, One Shared Key per Deployment, and a Visitor Address Only the Key Can Vouch For

**Slice 2 (Website → Lead Intake Contract & Hardening). Completes D109**, which recorded that a credential "will be needed before a company's existing website is connected directly".

**Context.** The company's existing website is external to this repository and will send its contact form to `POST /api/v1/leads`. The call is server-to-server: the visitor's browser talks to the website, and the website's backend talks to RenoTrack. That leaves two problems D109 did not solve:
- The API sees one client, the website's server, so every visitor would share one allowance of five submissions per ten minutes.
- `TrustedForwarders` (D97) is the wrong tool for it. It reads one hop, so behind RenoTrack's own reverse proxy it yields the website's address and not the visitor's. It trusts an *IP address*, which on shared hosting belongs to strangers too. And it applies to every route, the customer token links included.

**Decision.**
1. **The integration is server-to-server. No CORS.** Nothing requires a browser to call this API directly.
2. **One optional shared secret per deployment, `LeadIntake:WebsiteKey`,** sent by the website's backend in `X-RenoTrack-Intake-Key`. At least 32 printable ASCII characters without spaces, checked at startup. An empty value fails startup too: a secret that was wired up but arrived empty must not silently open the endpoint. The message names the setting and never the value.
3. **Not configured: the endpoint behaves exactly as under D109.** Existing environments are not broken by upgrading. **That is compatibility, not an acceptable production state for a connected website:** the key must be configured before a company website is connected.
4. **Configured: a missing or wrong key is 401,** whatever the body contains. The check runs before model binding, so an uncredentialed caller learns nothing about validation. Missing and wrong are indistinguishable.
5. **The visitor's address arrives in `X-RenoTrack-Visitor-IP` and is believed only when the key is valid.** It then chooses the rate-limit partition of this endpoint and nothing else. Without a valid key the header is ignored and the connection's address counts, as before. A missing or unparseable value falls back to the connection's address; a list of addresses does not parse.
6. **Submissions with a valid key are counted separately from those without one.** Otherwise a caller without the key could use up the website's allowance wherever both resolve to the same address: shared hosting, or a proxy `TrustedForwarders` does not name.
7. **The limiter is otherwise unchanged:** same policy, five per ten minutes, and it still runs first, so key guessing is throttled (401 becomes 429). The token-link policy is untouched and never reads either header.

**Comparison.** Both sides are hashed with SHA-256 and compared with `CryptographicOperations.FixedTimeEquals`, so neither content nor length shows in the timing. The options type keeps the hash, not the key.

**Secrecy.** The key is in no response, log entry, scope, audit row or exception message. Nothing in this API logs request headers. Enabling ASP.NET's HTTP logging with this header allowlisted would break that, and so would a reverse proxy that logs request headers.

**Alternatives considered:**
- (a) Naming the website's address in `TrustedForwarders`. Rejected for the three reasons under Context.
- (b) `Authorization: Bearer`. Rejected: that header belongs to staff JWTs, and the JWT handler would try to parse the key on every submission.
- (c) An ASP.NET authentication scheme. Rejected: it would create a principal for something that is not a user, on an API whose role checks assume every principal is one.
- (d) A key table with a management screen, or several keys. Rejected for this slice: one website per deployment needs one key.

**Consequences:**
- Changing the key is a configuration change and restart on both sides. Between the two, submissions get 401, so the website needs a fallback for failed submissions.
- Anyone holding the key can choose the visitor address and so avoid the per-visitor limit. The key is the trust boundary; if it leaks, replace it.
- `LEAD_INTAKE_INTEGRATION.md` is the guide for the website's developer.

**Also in this slice: D109's length limits now bind on contact corrections.** `PUT /api/v1/leads/{id}` had none, so an over-long value failed at the database as a 500. The validator and `Lead.UpdateContactDetails` now read the same constants as creation; the Domain measures after trimming, and its guards run before any assignment. No migration.

---

## D119 — Production Runtime Package: One Artifact, the Dashboard Served by the API, Explicit Role Provisioning, and a Read-Only Startup

**Slice 3 (Production Runtime Package). Completes D63 and amends D117:** the provisioning tool gains a third operation.

**Context.** RenoTrack had no defined way to be installed. Three gaps stood out:
- The Dashboard had no host. Its relative `/api/v1/...` paths (D74) need the API's own origin.
- D63 named a migration bundle that nothing built.
- `Architecture.md` §13.1 told an operator to create the roles by running a *non-Production* instance against the production database. That switches off the very guards Production depends on.

**Decision.**
1. **One package per commit, built by CI from a clean checkout:** `renotrack-<commit>/` with `api/`, `website/`, `provisioning/`, `migrations/` and `RUNBOOK.md`. Portable builds, no hosting provider. Secrets, content packs, file storage and Data Protection keys stay outside it.
2. **The API serves the Dashboard,** added at publish time and optional at build time. Assets go through `MapStaticAssets`. Deep links answer with `index.html` only for GET/HEAD requests that matched no endpoint, are not under `/api` and name no file. A packaged Dashboard adds `X-Frame-Options: DENY` and `X-Content-Type-Options: nosniff`.
3. **The migration bundle is an explicit deployment artifact,** one per operating system, self-contained, with `dotnet-ef` pinned in the tool manifest. It reads `ConnectionStrings__RenoTrackDb`; LocalDB stays the developer default.
4. **Roles are created by `initialize-roles`,** an operation of the provisioning tool. It checks the migration history (the check startup uses), then creates both roles or neither. It creates no user and changes no schema.
5. **Production startup stays read-only.** `DatabaseInitializer` gained no write path. The new `RoleProvisioningService` is registered only in the tool's container.
6. **Database readiness, role provisioning and user provisioning are three separate steps.** None of them performs another.
7. **The API sends HSTS outside Development:** 30 days, no subdomains, no preload, after the trusted forwarded headers and before HTTPS redirection.
8. **Schema rollback is restoring the backup and starting the previous package.** Down-migrations destroy data and are not a rollback mechanism.

**How both roles are all-or-nothing.** `IdentityRoleSeeder` commits each role in its own scope on purpose (D55), and is unchanged. An ambient transaction joins its commits. That alone would add a hazard the seeder does not have: two runs, each holding the row it inserted, can wait on each other and deadlock. So the transaction first takes an exclusive application lock, and concurrent runs queue. The hazard appears when `READ_COMMITTED_SNAPSHOT` is off, which is the default for a database created before the bundle runs; EF turns it on for databases it creates itself. The race test therefore runs under both settings. The transaction stays on one pooled connection; with pooling off it would need to become distributed, and fails before committing anything.

**Verification in CI.** `runtime-package` builds and inspects the package. `production-rehearsal` has no checkout: it installs the package on Windows with LocalDB, checks each startup refusal, creates the roles and the first Admin, starts both applications in Production, and drives the Dashboard in Chrome. The business workflow is deliberately not part of it.

**Alternatives considered:**
- (a) A write-capable mode or method on `DatabaseInitializer`. Rejected by the Product Owner: startup's own class would be one setting away from writing in Production.
- (b) Roles as migration seed data. Rejected: it would merge reference data into the schema step, and collide with databases where the seeder already created them.
- (c) `MapFallbackToFile`, with or without an `/api` exclusion pattern or catch-all. Rejected after trying them: `/` became 404, or API 405s changed.
- (d) A separate static host for the Dashboard. Rejected: a second origin would need CORS or another proxy rule, for nothing in return.
- (e) A full Content Security Policy now. Deferred: Angular's build uses an inline `onload` handler for its style sheet, which a strict policy blocks.

**Consequences:**
- The API accepts only an exactly matching database, so an update needs a short downtime.
- An update that breaks after customers have used it cannot simply be undone: a restored backup also restores the number sequences (`RUNBOOK.md` §5).
- A bundle started without the environment variable targets the machine's LocalDB, not the server. The runbook says so.

**An equivalent mutation, recorded so nobody hunts for a missing test.** Removing the GET/HEAD condition from the deep-link check survives every test. The responses to seven other methods on `/` and `/leads/5` were compared byte for byte with and without it, and are identical. The branch contains only a path rewrite and the static-file middleware, which passes on anything but GET and HEAD. Routing has already run and matched nothing, so the answer is the same empty 404. The condition stays: it states the contract in the place that decides it, instead of relying on a property of the next component. A test pins that contract: another method on a Dashboard address answers exactly as it does without a Dashboard.

**Finding recorded, not fixed here — the Website's HSTS.** `RenoTrack.Website` calls `UseHsts` *before* `UseForwardedHeaders`, so behind a TLS-terminating proxy it sends no HSTS header. Confirmed on the published Website. It needs its own small slice; this one changes no Website code.

---

## D120 — A Lead Can Be Disqualified Before an Angebot Exists, and `Lead.Status` Becomes a Concurrency Token

**Date:** 2026-12-08 (Slice 4). **Status:** Accepted. **Migration #18 `AddLeadDisqualification`.** Supersedes D96's statement that `Lead` needs no concurrency token. Adds a third recorded exception to CLAUDE.md §6.

**Context.** `Lost` is reachable only from `AngebotSent`, and Leads are never deleted. A spam, duplicate, unreachable or cancelled enquiry therefore stayed open forever. Connecting a company website would multiply them.

**Decision.**
1. **A new terminal status, `Disqualified`** ("Nicht weiterverfolgt"), reached only through `Lead.Disqualify(reason, at)` from `New`, `InspectionScheduled` or `InspectionDone` (BR-16). No reopening.
2. **Five fixed reasons, stored as text:** `SpamOrInvalid`, `Duplicate`, `Unreachable`, `CustomerWithdrew`, `DeclinedByCompany`. No "Other", which would become the default and say nothing. No free-text note, which would collect personal data for no documented need.
3. **`Lead.Status` is an EF optimistic-concurrency token.** Every Lead transition reads it and writes it, so the token sits on the guarded column (D96's rule, `Invoices.Status`' shape). It needs no counter: a Lead never returns to an earlier status.
4. **The request carries `expectedStatus`.** Three source states are allowed, so without it an Admin looking at a `New` Lead could silently discard a visit scheduled a minute earlier. Like D115's `expectedVersion`, it asks whether the *request* is fresh, not whether the transition is legal. It closes the gap between two requests; the token closes the gap inside one. Neither replaces the other.
5. **Every 409 is the same one.** The endpoint carries `[GenericConflictResponse]`. The body names no Lead id, status, reason or database detail. The marker's fixed text now says "this record" instead of "this Angebot". The 404 follows D117's id-free convention.
6. **An open Inspection of a disqualified Lead is not actionable.** The state is derived from the Lead, not copied to the Inspection: the handlers for notes, photos, reopening and reassigning load the Lead and call `Lead.EnsureInspectionWorkAllowed()`. For photos this runs before any file is written. Completing is refused by the same guard.
7. **Default reads leave disqualified Leads out:** `GET /leads` without a status, open visits in the schedule, and an Inspector's open-work count. Completed visits stay as history.
8. **Audit:** `LeadDisqualified` against the Lead, details `From=<status>; Reason=<reason>`. No email.

**The Inspection guard holds until the commit (Product Owner decision, before the slice was committed).** The first version left this race open, arguing that a note saved in the same instant looks like "note first, then disqualified". That was overruled: BR-16 says no work continues, so work that commits after the disqualification must be refused.
- A token is compared only when its row is written, and work on a visit usually writes no Lead column. Notes, photos and reopening never do. Completing a reopened visit, and reassigning to the Inspector the Lead already has, do not either. All five handlers therefore call `ILeadRepository.RefuseCommitIfStatusChanged(lead)` right after the guard.
- It writes the status back unchanged, so the commit carries `WHERE Status = <the status that was checked>`. It reuses the one token and `UnitOfWork`'s one translation: no counter, no schema, no second conflict mechanism.
- **If the disqualification commits first, the work is refused with 409 and rolls back.** If the work commits first, both stand: it was done on an open Lead, and a saved note must not make an Admin's disqualification fail.
- A photo that loses this race has already been written to storage, and the existing compensation removes it, best effort (CLAUDE.md §22). On a Lead that is already disqualified when the upload starts, nothing is written at all.

**Alternatives considered:**
- (a) Reusing `Lost`. Rejected: the Cockpit's success rate is `Won / (Won + Lost)`.
- (b) The name `Closed`. Rejected: `Won` and `Lost` are closed too.
- (c) A version counter, as on `Angebot`. Rejected: an Admin's contact edit could then make a customer's simultaneous decision fail. With the status token only the contact edit can lose.
- (d) Cancelling the Inspection itself. Rejected: it would add an appointment-cancelling concept that was explicitly out of scope, and a second copy of the same fact.
- (e) Allowing `AngebotInProgress`. Rejected for this slice: a live Angebot would have to be withdrawn.

**Consequences:**
- **An existing race is closed as a side effect.** Two simultaneous requests could each create an Angebot for one Lead; now one gets 409. The same holds for two Inspections. No separate Angebot mechanism was added.
- A contact edit, an assignment or work on the visit that races a status transition can now get 409 instead of both landing. For the visit that includes transitions other than disqualifying, such as an Angebot being created in the same instant.
- A losing Angebot creation has already taken its number, so the sequence can show a gap, as any failed creation already could (D52).
- A customer who cancels while the Angebot is being drafted still cannot be closed. That belongs to the Angebot dead-ends work (`NEXT_STEPS.md` §8c, §8j).

---

## D121 — An Inspection Appointment Is Moved on Its Own Row, Only Until the Visit Is Completed

**Date:** 2026-12-08 (Slice 5). **Status:** Accepted. **Migration #19 `AddInspectionScheduledAtConcurrencyToken`, deliberately empty.** Adds a fourth recorded exception to CLAUDE.md §6.

**Context.** `Inspection.ScheduledAt` was set once and nothing could change it. A postponed or missed visit could only be corrected by talking to each other.

**Decision.**
1. **The existing Inspection is updated.** It is the same visit, so its id, Inspector, notes and photos stay. The previous time goes into the audit entry.
2. **Only while the Lead is `InspectionScheduled`.** `Lead.EnsureAppointmentCanBeMoved()` says so, and `Inspection.Reschedule` refuses a completed visit itself (BR-10). Together they also refuse a *reopened* visit: "reopen, then move" would rewrite when a visit took place, possibly after its Angebot was sent.
3. **The request carries `expectedScheduledAt`**, like D120's `expectedStatus`. It asks whether the Admin was looking at the current appointment.
4. **`Inspections.ScheduledAt` is an EF optimistic-concurrency token.** `expectedScheduledAt` closes the gap between two requests, the token the gap inside one. Neither replaces the other.
5. **The Lead check holds until the commit**, through D120's existing `RefuseCommitIfStatusChanged`.
6. **Admin only, one generic 409, an id-free 404.** Moving to the same time is 400: nothing would be written, and the audit trail would claim a move.
7. **Times stay local wall-clock values**, exactly as in scheduling. No UTC conversion, so a 09:00 visit moved across a clock change is still at 09:00. Past dates stay allowed, as in scheduling.
8. **Audit:** `InspectionRescheduled` against the Lead, details `From=<old>; To=<new>`, after the commit and best effort (D50). No email; the dialog says that nobody is notified.

**What "protected" means, precisely.** Not "exactly one of two operations succeeds":
- Two moves that started from the same appointment: exactly one succeeds, the other gets 409.
- A completion or disqualification that commits first: the move gets 409.
- A move that commits first: a disqualification still succeeds, and so does a completion that reads the visit afterwards. A completion that had already loaded the old appointment gets 409 and works on retry.

**Why the migration is empty.** A token that is not a `rowversion` only adds a `WHERE` condition to EF's updates, so there is no column to change. It is still part of the EF model, and the model snapshot changes only through a migration. **It is not an accidental no-op: do not delete it.** It must be applied like any other, because startup compares the migration history in both directions (D63).

**Alternatives considered:**
- (a) A new Inspection row per appointment. Rejected: it needs the cancelled-appointment concept D120 ruled out.
- (b) `CompletedAt` as a second token. Not needed: while the Lead is `InspectionScheduled`, completing the visit always changes `Leads.Status`.
- (c) Allowing the second visit in the same slice. Deferred: it needs business decisions (`NEXT_STEPS.md` §8k).

**Consequences:**
- Every update of an Inspection row now compares the appointment. Saving notes, reassigning, completing or reopening in the same instant as a move can get 409 and works on retry. Adding a photo does not update the row and is unaffected.
- The Leads list links each appointment to its visit. Besichtigungen starts at the current week, so a visit missed earlier was otherwise unreachable. The list looks back 90 days.

---

## Dashboard Review, December 2026 — D122 to D149

**What this block is.** An independent review of the Dashboard found 3 critical, 16 high, 24 medium and 21 low issues (C1–C3, H1–H16, M1–M24, L1–L21). The Product Owner ordered all of them fixed. The decisions taken on the way are recorded here, one entry each. **None of them needs a migration.**

**What this block is not.** Between D121 and this work, several features were merged without a decision entry: revising a sent Angebot (`Superseded`), marking an Angebot as sent by hand and entering the customer's answer, the Angebot PDF, the photo gallery, database backups, deleting an Inspector, and the receivables panel. They are listed so that nobody mistakes the gap for a missing file. Their reasons are in their pull requests and doc comments.

---

## D122 — The Open Tabs of One Browser Share One Session

**Date:** 2026-12-25. **Status:** Accepted. Extends D73, which stands: the refresh token stays in `sessionStorage` and is never written to disk.

**Context (H3).** `sessionStorage` is per tab. A second tab asked for the password again. A *duplicated* tab carried a copy of the token, so the second of the two to refresh presented a spent one, which D60 treats as theft: every session of the user was revoked.

**Decision.** A tab asks its siblings for the session over a `BroadcastChannel` before it spends a token, and a refresh runs under a browser-wide lock (`navigator.locks`). Signing out in one tab signs out all of them. Where either API is missing, tabs behave as they did before.

**Rejected:** `localStorage` (D73's reasons still hold); a cookie (CSRF surface, a different contract).

---

## D123 — Signing Out Ends the Session on the Server; Photos Are Never Cached

**Date:** 2026-12-25. **Status:** Accepted by the Product Owner's order to fix the review's findings. **Revises D60's "deliberately no logout endpoint".**

**Context.** D60 left logout to the client because no requirement asked for it. The review showed the cost: on a shared office PC, a copied refresh token stayed valid for seven days after "Abmelden", and photos of customers' homes stayed in the browser cache for a day.

**Decision.**
1. `POST /api/v1/auth/logout` revokes the presented refresh token, without a successor, so D117's rule applies: it is not reuse and ends no other session.
2. It is anonymous and always answers 204. The access token has often expired by then, and whether a token was known is nobody's business.
3. The access token already issued stays valid until it expires. D117's accepted tail is unchanged.
4. Photos are served with `Cache-Control: no-store`. The gallery keeps what it has loaded in memory.

---

## D124 — Stored Instants Are Marked as UTC, and "Today" for Money Is the Server's Day in Germany

**Date:** 2026-12-25. **Status:** Accepted. Extends D111 Part 6 to the overdue date. **The Angebot number year is still UTC.**

**Context.** `datetime2` keeps no kind, so instants were serialised without `Z` and shown one or two hours early. "Overdue" was judged against a date the browser sent, so two people could be told different sums.

**Decision.**
1. `UtcDateTimeConvention` marks every `DateTime` read from the database as UTC. **It is opt-out:** calendar and wall-clock values (`ScheduledAt`, due dates, payment dates, service periods) are listed as exceptions, because a forgotten entry then shows a visibly wrong date instead of a silently wrong hour. Only the .NET value changes: no migration.
2. `IsOverdue` is derived when read: `Sent` and `DueDate` before today in Europe/Berlin. Nothing ever set `InvoiceStatus.Overdue`, and no scheduled job exists to do so. The value stays in the enum and is not offered as a filter.

---

## D125 — A Draft Is Not a Claim

**Date:** 2026-12-25. **Status:** Accepted. **Context (C3).** The receivables panel counted drafts as open money and mixed years. **Decision.** Open and overdue cover sent, unpaid invoices of any year. Issued and paid cover one calendar year, paid by the date of the payment. Drafts are a separate figure. All of it is summed in SQL from the stored gross amounts.

---

## D126 — The Content of a File Decides Whether It Is a Picture

**Date:** 2026-12-25. **Status:** Accepted. **Replaces the "no document restricts formats" reading of CLAUDE.md §22.**

**Context (H10).** Any file with any extension was stored as a photo and served to the browser under a type guessed from its name.

**Decision.** JPEG, PNG and WebP, up to 15 MB, recognised by their first bytes. The storage extension comes from the recognised format and never from the file name. The Dashboard scales large pictures down and converts what the browser can decode before uploading. Photos stored earlier stay readable.

**Not built:** server-side thumbnails. They need an image library in the API, and scaling before the upload removes most of the weight.

---

## D127 — Missed Visits Have Their Own View

**Date:** 2026-12-25. **Status:** Accepted. The schedule only looked forward, so a visit whose day passed without being completed disappeared from every screen. `GET /api/v1/inspections/overdue` returns them, oldest first, scoped like the schedule. The day is judged in Europe/Berlin and a visit of today is never overdue. Closes the "missed more than 90 days ago" item of `NEXT_STEPS.md` §8k.

---

## D128 — Signing In Is Rate-Limited per Address, and an Unknown Address Takes as Long as a Known One

**Date:** 2026-12-25. **Status:** Accepted. **Context (H12).** Account lockout does nothing against one password tried on many accounts. And the identical 401 (D60) was undone by the clock: an unknown address was answered without a password hash, so visibly faster.

**Decision.** `RateLimiting:Login`, 20 attempts in five minutes per address, a bucket of its own (D109's rule). A refusal that never reached a password check spends the time of one. `refresh` has no such limit: its credential is 256 random bits.

**Consequence.** Behind a proxy the limit is per person only where `TrustedForwarders` names that proxy. Otherwise the whole company shares twenty attempts.

---

## D129 — The Cockpit Is One Read

**Date:** 2026-12-25. **Status:** Accepted. **Context (M3, M4).** The Cockpit made up to a dozen requests, added up one page of rows and called it a total, and one failure blanked the page. **Decision.** `GET /api/v1/dashboard/summary` counts and sums whole tables in SQL. An Inspector gets their own work; money and conversions are `null` for them, so the permission stays the server's. D78 stands: every figure is still the server's.

---

## D130 — A Sent Quote Without an Answer Is Due for a Follow-Up After Seven Days

**Date:** 2026-12-25. **Status:** Accepted. `AngebotFollowUp.WaitingDays` is the one place for the number. The list filters by it (`followUpDue=true`), the Cockpit counts by it and each row says so. **Nobody is emailed**, neither staff nor customer: SRS FR-9.2 names no such notification.

---

## D131 — A Section Can Be Renamed and Moved, and Every Text Has a Limit Before It Reaches the Database

**Date:** 2026-12-25. **Status:** Accepted. Renaming a section meant deleting it with all its lines and typing them again (M21). `Angebot.UpdateSection` renames and moves it, under the same edit lock, version and Admin audit as every other builder write (D115). D109's rule now covers the remaining texts: section titles, descriptions, specifications, notes, captions, comments, reasons and unit codes answered an over-long value with 500. Quantities take two decimals, as the column does; a third used to be rounded away in silence. The limits equal the existing column widths, so there is no migration.

---

## D132 — A Conflict the Person Can Resolve Says Which One It Is

**Date:** 2026-12-25. **Status:** Accepted. The Dashboard may not show `detail` (CLAUDE.md §23), so every 409 read "not possible at the moment". `ConflictException` may carry a `ConflictReason`, published as the ProblemDetails member `code`, and the Dashboard has a sentence for each. A code names a rule, never an id or a state. **An endpoint marked `[GenericConflictResponse]` publishes no code** (D115): there the causes must stay indistinguishable. Missing invoice data an Admin can supply is therefore a `ConflictException` now, still 409.

---

## D133 — The Lead's Activity Timeline (FR-2.5)

**Date:** 2026-12-25. **Status:** Accepted. `GET /api/v1/leads/{id}/timeline` reads the audit rows of the Lead and of everything that grew out of it. An audit row names only its own entity (CLAUDE.md §10), so the related ids are resolved first and the rows found through the existing `(EntityType, EntityId)` index. Scoped like the Lead. An Inspector gets no invoice or address events and nothing about a colleague's Angebot. It returns the action, never the raw `Details`. Audit writes are best effort (D50), so it is a history for people and not evidence.

---

## D134 — One Search Over Leads, Angebote, Projects and Invoices

**Date:** 2026-12-25. **Status:** Accepted. `GET /api/v1/search` returns the first hits of each kind and how many there are. **It has no query of its own:** it asks each list's existing query with that list's scope, so it can never show a record its list would hide. Invoices are `null` for an Inspector. It searches with `LIKE` over whole tables, which is right for a company with thousands of records and not for one with millions.

---

## D135 — The Invoice List as CSV

**Date:** 2026-12-25. **Status:** Accepted. Admin only. One period by invoice date, at most two years, issued invoices only. Voided ones are included because their numbers must be accounted for. Written for German Excel. Cells that would be read as a formula are defused. **It is not a DATEV export.** That needs account numbers and tax keys only the company's tax adviser can name.

---

## D136 — A Backup Is Read Back Before It Is Called a Backup

**Date:** 2026-12-25. **Status:** Accepted. **Context (M24).** A backup was reported as done although nobody had read it, a broken-off copy was listed like a finished one, and nothing said that the last one was months old.

**Decision.** The file gets its final name only when it is complete. SQL Server reads it back (`RESTORE VERIFYONLY` with checksums). That needs a permission the runtime login deliberately lacks (D63), so a refusal is reported as "not checked" and not as a failure. The Dashboard warns after `Backup:WarnAfterDays` (8). The files are archived after the database, so every file the database names is in it.

**Restoring stays a manual step** (`RUNBOOK.md` §4). A restore button would put replacing the whole database one click away from every Admin session. **There is no timer in the application** (D69's rule); the operating system's scheduler does it.

---

## D137 — A Content Security Policy for the Dashboard

**Date:** 2026-12-25. **Status:** Accepted. Closes the item in `NEXT_STEPS.md` §8i. The page may load and run its own files only, and may not be framed. `'unsafe-inline'` applies to styles only, because Angular adds component styles as elements. Critical-CSS inlining is off in `angular.json`: it was the inline `onload` handler that blocked a policy. The headers are set on the Dashboard's own responses; no API answer changes.

---

## D138 — A Failed Notification Says Whom It Concerns

**Date:** 2026-12-25. **Status:** Accepted. The list showed a type and an id. The read now looks up the customer's name and the document's number. Both are `null` when the record does not resolve, and never an error. Nothing is stored twice.

---

## D139 — The Enquiry Page Is the Customer's File

**Date:** 2026-12-25. **Status:** Accepted. **D91 stands: there is no Customers workspace.** A customer exists only after a conversion and has exactly one Lead, so a second page would show the same person twice. The Lead's page shows visits, quotes, the project and the history, each loaded on its own. `GET /api/v1/projects?leadId=` narrows the existing list and widens nothing.

---

## D140 — On a Phone the Navigation Is at the Bottom, and Tables Are Cards

**Date:** 2026-12-25. **Status:** Accepted. Closes the "MUST before going live" item in `NEXT_STEPS.md` §8j. Below 900 px a fixed bar holds four workspaces and "Mehr", which opens the rest. Below 600 px a table row is a card with its column names. Colours are tokens that meet WCAG AA against the surfaces they are used on. Fields and buttons are at least 44 px high on touch screens. One word per thing in the interface: *Anfragen*, *Bauleitung*, *Besichtigungen*. The domain keeps its own names (`Lead`, `Inspector`).

---

## D141 — The Dashboard's Dependencies: Two Fewer, and a Plain `npm ci`

**Date:** 2026-12-25. **Status:** Accepted. `--legacy-peer-deps` hid two real mismatches: `@angular/animations`, which nothing used, and an `@eslint/js` one major ahead of `eslint`. The first is removed, the second aligned. CI runs `npm audit --omit=dev`; it found 8 advisories before and none now. **What remains is in build tools only**, reaches no browser, and is fixed only in Angular's next major versions. Angular Material stays for its theme (D75); replacing it would be a redesign and not a fix.

---

## D142 — End-to-End Tests in a Real Browser, Against the Package That Is Deployed

**Date:** 2026-12-25. **Status:** Accepted. `tests/RenoTrack.Dashboard.E2E` (Playwright) drives the packaged API with the Dashboard inside it and a real SQL Server, in its own Linux CI job. It holds only what a component test cannot prove: the way from enquiry to paid invoice, what each role reaches, lost connections, and whether every page fits five screen sizes. **Its first run justified it:** saving a new enquiry asked whether to discard it, and a long customer name widened four pages on a phone. 346 component tests were green at the time.

D40's rule holds: a real SQL Server, not a substitute. The LocalDB suites stay on Windows (D56). Playwright is a development dependency of that folder alone.

---

## D143 — An Admin Can Change a Lead's Notes

**Date:** 2026-12-25. **Status:** Accepted. Decided by the Product Owner; closes review finding L21 and the revisit trigger of D87.

What a customer says in a second phone call had no place to go before the visit. `Lead.UpdateNotes` and `PUT /api/v1/leads/{id}/notes` replace the text at any status, for Admins only. It is a separate permission and not a fifth contact field, because an Inspector may edit those (§1) and may not edit the notes.

**The previous text is not kept, and this was accepted with the decision.** The customer's own words from the website form can be replaced. The audit entry `LeadNotesUpdated` names who and when, and holds neither text, for D87's reason about personal data in the log. The dialog says so before anything is saved. Two Admins editing the same notes at once: the last one wins, as for the contact details.

---

## D144 — The Server Makes the Photo Previews

**Date:** 2026-12-25. **Status:** Accepted. Closes "Server-side thumbnails" in `NEXT_STEPS.md` §8l. `GET /api/v1/inspections/{id}/photos/{photoId}/thumbnail` answers with a JPEG of at most 480 px, under the same ownership rule as the photo itself. It is made on first request, stored under `thumbnails/`, and made again when it is missing. **A thumbnail is a cache, never evidence:** if it cannot be made or stored, the original is served, and deleting the folder loses nothing. The size in the picture's header is checked before anything is decoded (64 megapixels), and two are made at a time, so one upload cannot take the server's memory. SkiaSharp was already in the solution for the media tool.

The Dashboard loads the full size only for the photo being looked at.

---

## D145 — The Dashboard Carries the Company's Name and Logo

**Date:** 2026-12-25. **Status:** Accepted. `Branding:CompanyName` and `Branding:LogoPath` are optional deployment configuration, served by the anonymous `GET /api/v1/branding` and `/branding/logo`, because the sign-in page needs them. Not `CompanyLegalIdentity`: that is what an invoice must print, and it is not public. **SVG is refused** because it can carry script. The file is recognised by its content, like a photo (D126). A broken logo costs the logo and logs a warning; it never costs the start or the sign-in. Colours stay the product's: they are contrast-checked as a set (D140).

---

## D146 — Security Settings Reviewed Before Launch

**Date:** 2026-12-25. **Status:** Accepted. The review of `TrustedForwarders`, CSP and sessions changed this:

- **The Website sends HSTS behind a proxy.** `UseHsts` ran before `UseForwardedHeaders`, so it never did (`NEXT_STEPS.md` §8i). Same order as the API now, with the same kind of test.
- **A `/0` in `TrustedForwarders:KnownNetworks` stops the start** in both applications. It trusts every caller's own word about its address, which switches off every rate limit. This answers the revisit trigger recorded in Phase 11.
- **A customer token page has a content policy of its own**, stricter than the marketing pages' (D103): no script, nothing from another origin.
- **Every API answer is `no-store`** unless its endpoint says otherwise. They carry access tokens and customer data.
- **A signing key with fewer than ten different characters is refused.** `changeme` repeated passed the length check.
- The packaged Dashboard also sends `Permissions-Policy`.

**Looked at and left as it is:** `refresh` and `logout` have no rate limit, because their credential is 256 random bits (D128). The refresh token stays in the tab's `sessionStorage`, which a script on the page could read; the content policy is what keeps such a script out. An issued access token lives until it expires (D117). `AllowedHosts` ships as `*` and belongs in the deployment's configuration.

---

## D147 — The Backup Scripts Are Part of the Package, and Tested

**Date:** 2026-12-25. **Status:** Accepted. The runbook held a script to copy by hand. **It named its files differently from what the Dashboard looks for, so a schedule that worked would still have shown "overdue".** `tools/operations` replaces it with three Windows PowerShell 5.1 scripts that need no extra tool:

- `Backup-RenoTrack.ps1` does what the Dashboard's button does (D136), with the same names and the same retention.
- `Test-RenoTrackRestore.ps1` restores a backup **as a new database** and checks that every photo and invoice it names is in the archive. It never uses `REPLACE`, and refuses an existing database and the original's own name. It deletes the copy afterwards, because it holds personal data.
- `Register-RenoTrackBackup.ps1` adds the daily task.

They run in CI against LocalDB under Windows PowerShell, and again from the finished package. D136 stands: the application itself has no timer.

---

## D148 — An Email Check That Can Only Write to the Company

**Date:** 2026-12-25. **Status:** Accepted. `email-check/` in the package reads the API's own `Email` settings and sends one fixed message through the application's own transport (`SmtpTransport`). Without an argument it sends nothing. **The recipient must be one of `Email:AdminRecipients` or the sender itself**, checked before a connection is opened. It opens no database, so it knows no customer.

**Known limit: the transport signs in with a user name and password.** Microsoft begins switching that off for Exchange Online at the end of January 2027, with an exemption on request until 31 March 2027. With a Microsoft 365 mailbox the company needs a relay or another provider, or OAuth has to be built first. Revisit when the mailbox is known (SRS OQ-3b).

---

## D149 — No Search Index: Measured, Not Needed

**Date:** 2026-12-25. **Status:** Accepted. Measured on the published build and SQL Server 2022, on data made up for the purpose. Median of six requests:

| | 10,000 enquiries, 12,000 invoices | 100,000 enquiries, 120,000 invoices |
|---|---|---|
| Search across everything (Admin) | 0.26–0.47 s | 1.9–2.5 s |
| Search in the enquiries list | 0.12–0.22 s | 0.55–0.72 s |
| Lists without a search | under 0.03 s | under 0.09 s |
| One record and its history | under 0.01 s | under 0.01 s |

**An ordinary index would not help.** The search finds a word anywhere in a name, so SQL Server reads every row, and the time goes into comparing text, not into reading. No list lacks an index either.

**The fast alternative was tried and rejected.** Comparing in a binary collation is ten times faster, but then "Strasse" no longer finds "Straße", and a German address search needs that. **Revisit** at about 30,000 enquiries, or when a search takes more than a second: then a stored, normalised search column that keeps ß = ss, or full-text search.

---

## D150 — An Inspector Reads Only the Projects of Their Own Leads

**Date:** 2026-12-25. **Status:** Accepted, decided by the Product Owner. Changes `PermissionMatrix.md` §5, which had let every Inspector read every Project with its order value and invoices.

- **"Own" means that the Project's Lead is assigned to the Inspector.** Not the Angebot's author: an Admin hands work over by reassigning the Lead, and the Project must follow. Nothing is stored on the Project, where a copy would go stale.
- The rule covers the list, the detail, the invoice balance, the search, the Cockpit's count, and the Project link on an Angebot. A single read of a colleague's Project answers 403, as for a Lead.
- **Cost, accepted:** whoever covers for a colleague needs the Lead reassigned to them first. A Project whose Lead has no Inspector is visible to Admins only.
- Still read-only, and no Invoice permission. No migration.

Rejected: showing every Project but hiding the amounts. It is a second rule beside the one for Leads and Angebote, and customer names would stay visible.

---

## D151 — What the First Release Added and Removed

**Date:** 2026-12-25. **Status:** Accepted. The Product Owner asked for the smallest safe first release and for the removal of what has no purpose any more.

- **An invoice without a bank account was issued silently.** `CompanyLegalIdentity:Iban` existed and was printed, but no deployment document named it, so a careful operator would have sent invoices that ask for a transfer and name no account. D110 also promised a startup warning for an incomplete identity, and none was ever written. The API now warns at startup about an incomplete identity, a missing IBAN and a logo file that does not exist. **It still starts, and an invoice without an IBAN is still issued**: § 14 UStG does not ask for one, and refusing would be a new business rule. This replaces D110's "bank details are deliberately absent".
- **The package carries settings templates** (`configuration/`), and the settings live in one `appsettings.Production.json` per application, readable only by administrators and the application's account. An empty value counts as not set, so a template nobody filled in refuses to start.
- **IIS is the documented way to run it on Windows**, with in-process hosting and without a separate reverse proxy. Nothing in the code depends on it. `RUNBOOK.md` §2.7 has the commands. They were run word for word on a clean Windows machine with IIS and SQL Server Express on 2026-12-25: first installation, sign-in, PUT and DELETE, an 8 MB photo, an email, the backup button and the update to a second package folder. IIS's request log is off for both sites, because it would record the paths of customers' links.
- **Removed:** the work logs named at the top of this file, a package reference no build step used (`Microsoft.EntityFrameworkCore.Design` in the API; migrations use Infrastructure's), `coverlet.collector` in nine test projects that never collected coverage, and unused styles in the Dashboard. No production code was found that nothing calls.

**Rejected:** a Windows service of our own, a container image, a health endpoint and an installer. None is needed to run one copy on one server.

---

## D152 — Ubuntu Is a Documented Way to Run It, With Scripts

**Date:** 2026-12-25. **Status:** Accepted. The Product Owner chose a rented Linux server for the first installation, because it costs a fraction of a Windows one. **Revises D151's rejection of an installer**: that was right for a Windows operator with IIS. Here one person without server experience installs and updates, and an update by hand has seven steps in a fixed order.

- **`operations/linux/`** holds four Bash scripts: `setup-server.sh`, `deploy-release.sh`, `backup.sh`, `test-restore.sh`. They install SQL Server Express, nginx, certbot and systemd services, and add nothing to the applications. Windows and IIS stay supported and unchanged.
- **An update restores the previous version by itself only while the database is unchanged.** After a migration it stops: whether to give up what was entered since the backup is a person's decision (`RUNBOOK.md` §5).
- **The migration and backup login never reaches the applications.** They get a login that reads, writes and backs up (D63).
- **The Website reaches the API through a second nginx address on the loopback interface.** It passes on the visitor's address the Website sends; the public address replaces it. With one address for both, either every customer would share one rate limit, or anyone could choose their own.
- **nginx logs no requests and no errors that quote one**, for the reason IIS's log is off.
- **The copy outside the server is optional in code and loud when missing.** It uses `rclone copy`, never `sync`, so an emptied folder cannot empty the other side.
- **CI's `linux-rehearsal` job runs all of it from the package on a clean Ubuntu**: installation, sign-in, both kinds of backup, the restore test, an update, a failed update and starting empty again. It cannot prove the order of a Let's Encrypt certificate, which needs a real domain. Since 2026-12-26 that Ubuntu is a container with systemd and a network of its own (`rehearsal-linux.Dockerfile`), because GitHub's runner began to occupy port 443. It is for the rehearsal only; nothing is deployed from it.

**Rejected:** a container image (a second way to run and update everything, for one server), and a second server for the database.

---

## D153 — A Website Enquiry Needs a Phone Number, Not an Email Address

**Date:** 2026-12-26. **Status:** Accepted. Found while preparing the first company website for the connection of D118: its form requires the phone number only, and visitors leave the email address out. The API refused such an enquiry with 400, so it would never have reached the Dashboard.

- **`POST /api/v1/leads` requires a name and a phone number.** An email address that is given must still be valid. The Dashboard already shows a Lead without one and asks for it before an Angebot is sent.
- **The Admin's notification says "nicht angegeben"** in place of the address.
- **The Ubuntu installation creates the website key itself**, so the endpoint is never open to everyone on a new server. The company's website gets the same key when it is connected.

**Rejected:** inventing an address on the website's side, which would later receive a customer's Angebot, and making the field compulsory on the website, which costs enquiries.

---

## D154 — Quote and Invoice Look Like the Trade's Own Documents, and an Invoice Carries a Payment Code

**Date:** 2026-12-26. **Status:** Accepted. The Product Owner tested the customer's way through the system and asked for the layout of a sample Angebot from the trade, "in everything", font sizes included. **Revises D110's font.**

- **One letter, two contents.** `LetterLayout` draws what both documents share (logo, sender line, address, data block, footer with the company's details); `AngebotLayout` and `InvoiceLayout` draw their own tables. Sizes and distances were measured in the sample.
- **Open Sans (Apache 2.0) replaces Liberation Sans**, because the sample uses it. Still embedded, still the only family the resolver answers with, for the reason D110 gives.
- **A sign the font does not have is left out.** Customers paste addresses with emoji such as a map pin, which printed as an empty box in front of the address.
- **An invoice carries the banks' own QR code** (EPC069-12, "GiroCode"): account holder, IBAN, amount and the invoice number as the reference. The customer scans it in the banking app and types nothing, so the number arrives on the bank statement as it was written. It is left out when no IBAN is configured. It adds one MIT package, QRCoder.
- **Two optional settings**: `CompanyLegalIdentity:Owner` (printed for a sole trader) and `:AccountHolder` (when the account is not in the company's name).

**Rejected:** reading payments from the bank. It needs a licensed service and a contract; the code and D158 remove most of the work without either.

---

## D155 — The Customer Gets the Angebot as a PDF, by Email and on the Page

**Date:** 2026-12-26. **Status:** Accepted, asked for by the Product Owner. Extends FR-6.1 and FR-6.2.

- `GET /api/v1/public/angebote/{token}/document` and the Website's `/angebot/{token}/pdf` follow the invoice's download (D114) in everything: the same answers for an unknown and an expired link, buffered and checked, `no-store`, and it consumes nothing. It stays readable after the decision.
- **The email carries the same PDF.** A retry renders it again.
- **It is rendered, never archived**, unlike an issued invoice (BR-15). A sent Angebot cannot change, and it is no accounting document. `AngebotPdfRenderer` is the only class that renders one; readers take that class and not `IPdfGenerator`, so an invoice's readers still cannot render an invoice (D113).
- **Consequence for the deployment: sending an Angebot now needs a complete `CompanyLegalIdentity`**, as sending an invoice does. Rendering happens before anything is committed, so a missing setting sends nothing and burns nothing.

---

## D156 — Accepting an Angebot Is One Click

**Date:** 2026-12-26. **Status:** Accepted, decided by the Product Owner. **Replaces Phase 11 Slice 4's confirmation page for "Annehmen".**

- The Angebot page posts the acceptance directly. **It is a form with an antiforgery token, never a link**: mail programs and virus scanners open links, and none of them may accept an Angebot.
- Because nothing asks again, **the button itself says so**: "Angebot verbindlich annehmen", with a line on what to do after a mistake.
- **"Ablehnen" keeps its page**, because it asks for the optional reason (FR-6.3, D98).
- The token now also stands in a form's `action`. It is in no field, no text and no request body. Everything the API checks is unchanged (BR-4, D96).

---

## D157 — A Notebook for Every Lead

**Date:** 2026-12-26. **Status:** Accepted, asked for by the Product Owner. New requirement FR-3.6.

On site nobody fills in a form. The Inspector writes and photographs as it comes, and writes the visit and the Angebot from it later, often at home.

- **`LeadNotebook` is an aggregate of its own**, one per Lead, created by the first write. It is working material, not evidence: text can be rewritten and photos removed. The Inspection stays what BR-10 says it is.
- **Taking over copies.** `POST /api/v1/inspections/{id}/photos/from-notebook` copies the chosen files under the visit's own keys, so removing one from the notebook never touches the evidence. Text goes into the visit's form, where a person reads it before saving. For that, `Inspection.MaxNotesLength` rose from 2,000 to 10,000, the notebook's own limit.
- **It saves itself, one request at a time.** `Version` counts text writes only and is sent back as `expectedVersion`: a photo taken while a text is on its way must not turn that text into a conflict. When two devices wrote, the person sees both texts and chooses. Text that has not reached the server is kept in the browser tab's storage and sent again. **Photos are not**: they need a connection.
- **Scope as for the Lead:** Admin `F`, Inspector `S`. Taking photos over into a visit stays with the assigned Inspector, as uploading does. Refused on a disqualified Lead (BR-16). Nothing is audited: these are working notes (`CLAUDE.md` §10).
- Storing and reading a photo exists once, in `PhotoWriter` and `StoredPhotoReader`, for visits and notebooks alike.

**Rejected:** using the visit's own notes and photos. They belong to an appointment, they are evidence, and the Product Owner wants a place where nothing has to be in order.

---

## D158 — A Payment Is Recorded in the List of Invoices Too

**Date:** 2026-12-26. **Status:** Accepted. **Revises D82** for this one action. Whoever records payments has a bank statement in hand, with an invoice number and an amount on it. The list is searched by exactly that number; the way through the Project was a search for a name and two pages.

- "Als bezahlt buchen" stands on every sent, unpaid invoice in the list. The dialog names the invoice, the customer and the amount, to be compared with the statement.
- **D82's reason still holds: one implementation.** `PaymentDialog` is used by both screens. Creating, sending and voiding stay on the Project screen, where the remaining balance is.

---

## D159 — A Letter Breaks Where a Person Would Break It

**Date:** 2026-12-26. **Status:** Accepted, asked for by the Product Owner after reading a real Angebot. **Revises D154's table, header and footer**; its measures otherwise stand.

- **One table for both documents.** `LetterTable` holds items, totals and what follows. An item of up to eight lines is kept whole and moves to the next page as one; a longer one continues there in portions of four lines, so no page ends or begins with a single line. A section's title stays with its first item, and **the totals are never alone on a page**: the last item goes with them.
- **The table's heading repeats on every page**, and from the second page on a small header names the document and its number.
- **The footer has four columns that cannot run into each other.** Each line is measured and set smaller until it fits, down to 6 pt; below that it wraps. Pages count "Seite x von y".
- **The payment part of an invoice is a table of its own**, because tying it to the totals pushed the whole invoice to page two.
- **PDFs are rendered one at a time.** PDFsharp measures text with shared state: rendered in parallel, 55 of 200 documents had words in the wrong size or place; with a lock, none of 200. Rendering takes a fraction of a second. **Do not remove the lock.**

---

## D160 — A Red Number for What Came In by Itself

**Date:** 2026-12-26. **Status:** Accepted, asked for by the Product Owner: like the number on an app's icon, for exactly two events.

- **What counts:** an enquiry from the website, and an Angebot a customer accepted. Not a Lead somebody typed in, not a disqualified one, not a rejection. **Do not add a third event without the Product Owner**: a number that is always there says nothing.
- `GET /api/v1/news` and `POST /api/v1/news/seen`, Admin only. The number stands on *Benachrichtigungen*, on a bell in the phone's top bar and in a banner on the Cockpit.
- **Seen is kept on the account**, `AspNetUsers.NewsSeenAt`, so reading on the phone clears the computer. The browser sends back the `asOf` of what it was shown, so whatever came in meanwhile stays new. It never moves back and never into the future. A new account starts 30 days back.
- **Derived, not stored.** There is no table of notifications to fall out of step with the Leads and Angebote.
- `INewsFeed` is Infrastructure-owned and used by its controller directly, by D60's test: no aggregate, no rule, no audit milestone.
- The Dashboard asks once a minute while it is in view.

**Rejected:** push messages to a closed browser. They need a service worker and a subscription per device; the emails of FR-9.2 already reach a phone.

---

## D161 — Whether the Email Left Is Shown Where the Document Is

**Date:** 2026-12-26. **Status:** Accepted. The Product Owner could not tell whether a customer had received an invoice.

- An Angebot and each sent invoice show their last customer email: sent, when and to whom, or not sent with "Erneut senden". `GET /api/v1/notification-deliveries` takes `entityType` and `entityId` for it. The Cockpit lists failed emails first.
- **It says "Gesendet", never "Zugestellt".** What RenoTrack knows is that the mail server accepted the email. Delivery to the mailbox happens afterwards and is reported to nobody, so the former wording promised too much.
- D70 is unchanged: resending is manual and offered only for an email that did not go out.

---

## D162 — The Dashboard Is a Station Board

**Date:** 2026-12-26. **Status:** Accepted, asked for by the Product Owner, who found the former design tiring to look at and handed over a new one with leave to improve it. **Replaces the look and layout of D72's Cockpit, D140's bottom bar and the Lead columns.** **Reads D83 more widely** for confirmations. No permission, business rule or state changes, and there is no migration.

### What it is

- **`/cockpit` is a road with six stations:** *Neu, Besuch, Angebot, Kunde überlegt, Baustelle, Rechnung*. Every customer whose work is open stands at one. "Als Nächstes" offers one step at a time, the most urgent first.
- **A colour is a turn:** yellow yours, green the team's, white with a dashed edge the customer's, red late. Size, edge, icon and a text for screen readers say the same.
- **Pressing a customer opens a sheet with the one step that is due**: book the visit, complete it, send the Angebot, record the answer, create the Project, invoice, record the payment. The pages behind it stay for everything else.
- **The quote builder** has Catalog tiles beside the lines, quantities and prices typed into the line, and a queue that saves by itself, one write at a time, each with the latest `version` (D115). What was typed while the connection was down is sent when it returns.
- **Navigation** is a slim header: tabs, the search and a menu. The board itself has no tabs, because the board is the way in.

### What the server does

- `GET /dashboard/board` and `/dashboard/board/{station}`. **`BoardRules` is the only place that decides station, turn and step.** The browser derives none of it from a status, and the server's own refusals are untouched (D78, §23).
- `GET /catalog-items?sort=MostUsed`, for the tiles. The tile's picture is chosen in the browser from words in the title; it is decoration and needs no column.
- `GET /dashboard/summary` (D129) stays, and no screen of the Dashboard reads it any more. Removing it is a separate decision.

### Where it differs from the design that was handed over

| Handed over | Built | Why |
|---|---|---|
| A red number in the menu for failed emails and an overdue backup | They are steps in "Als Nächstes", for the Admin; a red number counts only new website enquiries and accepted Angebote | D160 |
| Large red surfaces for late work | Red circles and figures, the surface behind them is tinted lightly | The former design was tiring to look at |
| `IconKey` on Catalog items, with a migration and a picker | The picture follows from words in the title | Decoration needs no column and no work from the staff |
| "Yes" larger than "No" when recording an answer | Both the same | The office records the customer's answer and must not be nudged |
| A fixed name and logo | `<app-brand>` | D145 |
| A directive sets `zoom` on every resize | One CSS unit with a lower and an upper bound | No script |

**In-place confirmation.** `ConfirmButton` asks where it was pressed and names what will happen; the second press on the same button does it. A second press within 400 ms is ignored, so a double click confirms nothing, and any change to what it is about asks again. Actions on the full pages keep their dialogs.

**Rejected:** a new UI library (D75), drag and drop between stations (a station follows from what was done, it is not something to set), and keeping the old design as an option.

---

## D163 — An Angebot or Invoice Can Go Out by WhatsApp, and Today's Visits Stand Out

**Date:** 2026-12-26. **Status:** Accepted, asked for by the Product Owner while testing: some customers only phone and use no email; and on the board a visit on the 31st looked like one of today. **Extends** FR-6.1, FR-6.1a, FR-8.3 and FR-9.1. **Narrows** D4.1's and D99's "the link reaches the customer only by email". Contains migration `MakeCustomerEmailOptional`.

### Sending

- **`POST /angebote/{id}/send`, `/angebote/{id}/resend` and `/invoices/{id}/send` take `?channel=Email|WhatsApp`**, `Email` when it is left out. Everything else is the same for both: the guards, the transitions, the token link, the archived invoice PDF (BR-15) and the audit entry, whose details name the channel. By WhatsApp no email leaves the system, so no `NotificationDeliveries` row exists.
- **The Admin sends the message, not RenoTrack.** The Dashboard opens `https://wa.me/<number>?text=…` with the finished text; pressing "send" stays with the person. RenoTrack therefore never says that a WhatsApp message was sent, only that it is ready.
- **`GET /angebote/{id}/whatsapp-message` and `GET /invoices/{id}/whatsapp-message` return the phone number and the text, Admin only.** They change nothing and make no link. The message can be opened again for as long as the link is of use; otherwise 409 with `CustomerLinkUnavailable`.
- **These two answers are the only ones that carry a customer's credential.** That is unavoidable when a person passes it on. The send and resend answers still carry none (D99), the endpoints are `no-store` (D146), and the token is never logged.
- **A WhatsApp link carries text only.** The page behind the link offers the PDF, and the text does not promise an attachment. *(Since **D164** the Dashboard hands the PDF over beside the message.)*
- **A number that is not certain is left out** (`whatsAppNumber`), and WhatsApp asks for the contact. A guess could hand an Angebot to a stranger.
- **`TokenLink:PublicBaseUrl` is checked before anything is committed.** A missing value is a deployment defect, so it is a 500 and not a 409 (D113).

### A customer without an email address

- **`Customer.Email` is optional.** Otherwise a customer who only phones could accept an Angebot and never become a Project or receive an invoice. Conversion needs the phone number only (`LeadContactMissing`).
- Emailing an invoice to such a customer is refused with `CustomerHasNoEmail` before anything is rendered or archived. Emailing an Angebot still needs the Lead's address.
- The migration only allows `NULL` in `Customers.Email`. No row changes.

### The board

- **`BoardItemDto.IsVisitToday` is decided on the server** (`BoardRules.IsToday`, the day in Germany, D124). Today's open visit is drawn in the full green with a house and "heute 17:00"; every later one names its day. It is the same turn as before, so the colour keeps its meaning (D162): the tone, the icon and the words set it apart. For the Inspector today's visit was already a large yellow circle; its line now says "heute" too.
- **The date on the five day cards stands on a surface of its own**, today's in green, so it no longer reads like one of the names. A day with one or two visits gives each name its own line.

**Rejected:** the WhatsApp Business API (a contract with Meta, approved templates, a price per message, and a company number that then stops working in the ordinary app), attaching the PDF by the browser's share dialog (not available on a computer; **D164** uses it on phones and saves the file on a computer), and marking today's visits yellow for the Admin, whose move they are not.

---

## D164 — One Page per Quote, a Colour for Dates, and the PDF Beside the WhatsApp Message

**Date:** 2026-12-26. **Status:** Accepted, asked for by the Product Owner: criticise the Dashboard's colours, type, dates, inner pages and the two-part quote builder, fix what is found, and send the PDF along by WhatsApp if possible. **Replaces** D162's "tiles beside the lines". **Refines** D162's tokens and D163's "the PDF is not attached". Dashboard only: no permission, business rule, endpoint or migration changes.

### What was wrong, and what it is now

| Found | Now |
|---|---|
| Text, links, dates and surfaces were all shades of one green | Text is nearly black (`--rt-ink`), the ground is a quieter grey-green. Green is left for links, the road and the team's turn |
| Dates looked like names | **`--rt-when`, a blue used for dates and times and for nothing else** (`.rt-when`). On a coloured pill the date stands on white |
| Almost everything was bold, so nothing was | Figtree 400 is added and is the default; 600 and up is for what is looked for |
| The quote was split in two: tiles left, one section at a time right, 130 px for a description | **One page, 1120 px wide.** All sections under each other, the Catalog opens inside the section being written, the totals at the foot, and a bar with total, state and *Zur Prüfung geben* that stays in view (not on a phone, where the keyboard needs the height) |
| The columns of a sent quote moved from section to section | Fixed columns; the workflow runs from left to right above the document |
| An enquiry, a visit, a project and a quote each had a width and a way back of their own | One width (`--rt-record-max`), one back button, one list of facts (`.rt-facts`) |
| Two yellow buttons on the Project page | One. Completing a project is a plain button and is still confirmed |
| Finished visits in the week strip were struck through and cut to three letters | Two visits a day, each name on its own line, finished ones light with a tick |

The date colour is deliberately outside the turn colours (D162): it says *when*, never *whose move*. Every text colour is checked for contrast in `_tokens.scss`.

### The PDF with WhatsApp

`wa.me` takes a phone number and a text and cannot take a file. So the Dashboard hands the file over beside it, and the person still presses "send" (D163):

- **On a phone or tablet** that can share files, the message and the PDF are fetched, then a dialog asks for one more press, *PDF und Nachricht teilen*, and the system's share menu passes both to WhatsApp. The extra press is needed: a browser opens the share menu only while it handles one. The contact is picked in WhatsApp, so the dialog shows the number. Whether WhatsApp keeps the text beside a file is up to WhatsApp, so the message has a button of its own there.
- **On a computer** the chat opens as before, and the PDF is saved to the downloads with a note to drag it into the chat.
- **A PDF that cannot be read never holds the message back**: it is said, and the link in the message still leads to the document.
- It is the same PDF as everywhere: the rendered Angebot (D155) and the archived invoice (D113), through the endpoints that already exist.

**Rejected:** the WhatsApp Business API (as in D163), which alone could attach the file without a person; promising the attachment in the message text, because RenoTrack cannot know whether it was sent along; and collapsible sections in the builder, which would bring back the hidden half.

---

## D167 — The Invoice Names the Date of the Work and the Two-Year Rule

**Date:** 2026-12-27. **Status:** Accepted. The company's tax adviser is away for four months, and the Product Owner asked us to decide the open invoice questions from published sources. **This does not replace the adviser**, and `INVOICING_OPEN_QUESTIONS.md` keeps what only they can confirm. **Amends** D111, whose service date was optional. No migration.

- **Every invoice tells a private customer to keep it for two years.** § 14 (4) No. 9 UStG requires it for work on a property and prescribes no wording. The sentence names whom it concerns, because RenoTrack records no customer type.
- **A new invoice names when the work was done, or says that it is an advance payment.** § 14 (4) No. 6 UStG requires the date even when it equals the invoice date; without one the invoice must show that the work is not done yet. The two forms ask for one or the other.
- **No column for "advance payment".** An invoice without a service date *is* one, on the PDF as in the form. The API still accepts a missing date, with that meaning.
- **A last invoice for the rest needs no list of the earlier ones.** VAT Application Decree 14.8 (11) allows an invoice for the remaining amount instead of a final invoice, which is how BR-3 already works.
- **Rejected Angebote are erased after a month** (BR-17, D165): offers without an order are no commercial letters.
- **No E-Rechnung.** The Product Owner stated on 2026-12-27 that the company works for private customers only, and the duty covers invoices between businesses. **Reopen this with the first business customer.**

**Rejected:** a customer type (only the sentence would use it, and a wrong one would drop a required notice); taking the invoice date as the service date (an invented fact on a legal document).

---

## D165 — RenoTrack Erases Closed Enquiries After One Month

**Date:** 2026-12-27. **Status:** Accepted. The Product Owner decided that the GDPR sets the limit: customers, projects and invoices stay, an enquiry that did not become a job is kept for one month at most. Counting from the closing, and not from the arrival, is our reading. **Adds** BR-17 and FR-2.8. **Narrows** the standing rule that historical records are never deleted. No migration.

### What it does

- **`Lead.ErasureDueAt` is the only place that knows the rule.** `Disqualified`: one month after `DisqualifiedAt`. `Lost`: one month after the rejection recorded on the Angebot. Every other status has no date. The month is a constant, because a typing mistake in a settings file must not delete enquiries early.
- **`LeadErasureService` deletes everything that names the enquiry**, including rows without a foreign key: customer links, email records (they hold the address) and the activity trail. One `LeadErased` audit entry stays, without details. A Catalog entry saved from an erased Angebot stays and loses its origin.
- **Rows, then files, then commit, in one serializable transaction.** An Admin who revises the Angebot at the same moment either wins, and nothing is touched, or is refused. A file that cannot be deleted rolls the rows back, and the next run repeats both.
- **`LeadRetentionWorker` runs it at start and every hour**, so a month does not become a month and a day. It is the only hosted service. D69's reasons against background work concern notifications and still hold.
- **Off by default (`LeadRetention:Enabled`).** Installing a version must not be what starts deleting real data. Outside Development, a start without it logs a warning, because the privacy notice promises the erasure.

### What it costs

- **Figures over past enquiries change.** Rejected Angebote disappear from lists and counts, so a success rate over more than a month cannot be read from RenoTrack.
- **Gaps in Angebot numbers.** Harmless: only invoice numbers must be complete (BR-9), and no invoice is ever erased.
- **Backups keep erased enquiries for up to about three months** (`RUNBOOK.md` §12).

**Rejected:** blanking the personal fields and keeping the rows (names also stand in notes, Angebot texts and photos, so nothing guarantees that nothing is left); a timer on the server with a script of its own (the rule would exist twice, once in SQL); a button for the Admin (it depends on somebody remembering); and closing old open enquiries automatically (only a person knows whether one is still alive).

---

## D168 — The Icon Where a Phone Looks for It

**Date:** 2026-12-27. **Status:** Accepted, from the Product Owner's test: the shortcut on the phone showed a black "A" instead of the company's symbol. **Revises** D166's rejection of a web manifest. No migration.

- **The "A" was the phone's own letter tile**, the first letter of the sign-in page's title ("Anmelden"), which it draws when it has no icon for the page. This is the reading that fits the evidence; it was not reproduced on the phone.
- **The icon answers at the addresses phones and browsers ask for without being told**: `/apple-touch-icon.png`, `/apple-touch-icon-precomposed.png` and `/favicon.ico`, beside `/api/v1/branding/icon`. A new address also gets past an icon the phone remembered as missing.
- **`GET /api/v1/branding/manifest`** names the company, the icon and `/` as the page to open, so a shortcut made on the sign-in page is not called "Anmelden". `display` is `browser`: it stays a shortcut, not an installed app, which is what D166 did not want.
- **The product's own icon is `renotrack-icon.png`.** `favicon.ico` was still the picture the Angular template came with, another "A", and is gone.
- **Customer pages, found while looking at them:** `/brand/` files are `no-cache`, because a changed logo keeps its name and browsers went on showing the old one; in the dark palette the logo stands on a white plate and a legal link has the accent colour.

## D166 — A Square Symbol Beside the Logo

**Date:** 2026-12-27. **Status:** Accepted, asked for by the Product Owner: the company's own logo everywhere, including the browser tab and the home screen. **Extends** D145 and the customer pages' `/brand/` rules. No migration.

- **The symbol is a file of its own, never the logo made small.** A logo with a name in it is unreadable at 16 pixels, which is what the company's website showed.
- **Dashboard:** `Branding:IconPath`, served anonymously at `/api/v1/branding/icon`. `index.html` names that address, so the browser needs no script to find it; without a configured icon it redirects to the product's own icon.
- **Customer pages:** `CompanyIdentity:IconPath`, with the same rules as `LogoPath`. Without it no icon is named.
- **One opaque picture serves both uses.** iOS fills transparency with black. An unusable file costs the icon and logs one warning naming its key; it never stops the start.

**Rejected:** a web manifest (revised by D168), and deriving the symbol from the logo in code, which cannot know which part of a logo stands for the company.
