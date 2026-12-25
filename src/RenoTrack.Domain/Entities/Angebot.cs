using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Domain.Entities;

/// <summary>
/// Aggregate root for a quote (Architecture.md §6) → AngebotSection (child) → AngebotItem
/// (grandchild). References <see cref="LeadId"/>/<see cref="InspectionId"/>/
/// <see cref="CreatedByInspectorId"/>/<see cref="ReviewedByAdminId"/> by id only, with no
/// navigation properties — same pattern as every other aggregate root in this Domain.
///
/// <see cref="AngebotNumber"/> is generated externally (Architecture §8's
/// <c>INumberGeneratorService</c>, an atomic DB operation) and passed in already-formed; this
/// aggregate never generates its own number.
///
/// <see cref="AngebotReviewComment"/> is deliberately not modeled here — Architecture §6's
/// aggregate diagram lists only AngebotSection as Angebot's child, so review comments are a
/// separate, Application-coordinated concern (like ContactMessage is for Lead), not part of
/// this aggregate's consistency boundary. <see cref="RequestChanges"/> therefore takes no
/// comment parameter.
/// </summary>
public sealed class Angebot
{
    private readonly List<AngebotSection> _sections = [];

    public int Id { get; private set; }
    public int LeadId { get; private set; }
    public int? InspectionId { get; private set; }
    public string AngebotNumber { get; private set; }
    public AngebotStatus Status { get; private set; }
    public int CreatedByInspectorId { get; private set; }
    public int? ReviewedByAdminId { get; private set; }
    public DateTime? SentAt { get; private set; }
    public DateTime? DecisionAt { get; private set; }
    public DateTime CreatedAt { get; private set; }

    /// <summary>
    /// The optional reason a customer may give when rejecting (SRS FR-6.3, Wireframe A3, D98).
    /// </summary>
    /// <remarks>
    /// <para>
    /// <b>Rejection-only, and immutable once recorded.</b> Only
    /// <see cref="RecordCustomerRejection"/> ever writes it — <see cref="RecordCustomerApproval"/>
    /// deliberately takes no such parameter, because an approval has nothing to justify and a
    /// parameter would invite a caller to store one anyway. There is no method to change or clear
    /// it: the decision it belongs to is terminal and single-use under BR-4, so the reason is part
    /// of a finished record (BR-12's stance applied to a field rather than a row).
    /// </para>
    /// <para>
    /// <c>null</c> means "not given" and is the honest value for every rejection without one and
    /// every historical row — there is no sentinel.
    /// </para>
    /// </remarks>
    public string? DecisionReason { get; private set; }

    /// <summary>Set on a revision: the Angebot it replaces. Numbers never change, so the copy is safe.</summary>
    public int? RevisesAngebotId { get; private set; }

    /// <summary>The number of <see cref="RevisesAngebotId"/>, printed as "ersetzt …" on the document.</summary>
    public string? RevisesAngebotNumber { get; private set; }

    /// <summary>Set by <see cref="Supersede"/>: the revision that replaced this Angebot.</summary>
    public int? SupersededByAngebotId { get; private set; }

    /// <summary>The number of <see cref="SupersededByAngebotId"/>.</summary>
    public string? SupersededByAngebotNumber { get; private set; }

    /// <summary>
    /// The stored maximum for <see cref="DecisionReason"/>, matching `Angebote.DecisionReason`'s
    /// <c>nvarchar(1000)</c> (migration #12). Public so the Application layer's shape validator
    /// states the same number rather than repeating a literal that could drift from this one.
    /// </summary>
    public const int MaxDecisionReasonLength = 1000;

    public IReadOnlyList<AngebotSection> Sections => _sections;

    /// <summary>
    /// A counter that every public state-changing method of this aggregate increments exactly once,
    /// after its guards pass (<b>D115</b>). It carries no business meaning: it is opaque, its only
    /// legal comparison is equality, and a freshly duplicated Angebot starts above zero because
    /// <c>DuplicateAngebotCommand</c> rebuilds the tree through the ordinary mutators.
    /// </summary>
    /// <remarks>
    /// <para>
    /// <b>It exists so that two writers can never both commit against the same original state.</b>
    /// It is the Angebot's optimistic-concurrency token, and it has to be a column that <i>every</i>
    /// mutation writes: an edit that moves no money writes no total (<see cref="Money"/> is a
    /// record, so an unchanged total is not marked modified), and an edit of a line writes no
    /// <c>Status</c>. Without it, two concurrent line edits each stored totals computed from their
    /// own view, and an edit staged on a Draft could land after the Angebot was approved — both
    /// reproduced against real SQL Server before this property existed
    /// (<c>AngebotConcurrencyTests</c>).
    /// </para>
    /// <para>
    /// It is also what the Dashboard echoes back as <c>expectedVersion</c>, so a write prepared
    /// against an older view of the document is refused rather than silently overwriting newer
    /// content. Assigned only by <see cref="IncrementVersion"/>, never by the constructor, which
    /// EF Core calls on every read (CLAUDE.md §2).
    /// </para>
    /// </remarks>
    public int Version { get; private set; }

    /// <summary>
    /// Stored and kept current by <see cref="RecalculateTotals"/>, deliberately not a computed
    /// property — see that method's remarks for why this differs from
    /// <see cref="VatBreakdown"/>.
    /// </summary>
    public Money NetTotal { get; private set; } = Money.Zero;

    /// <summary>Stored alongside <see cref="NetTotal"/>; see <see cref="RecalculateTotals"/>.</summary>
    public Money GrossTotal { get; private set; } = Money.Zero;

    /// <summary>
    /// Always computed fresh from the live item collection, never stored — unlike
    /// <see cref="NetTotal"/>/<see cref="GrossTotal"/>. Two reasons: (1) ERD.md has no column
    /// for it at all — there is nothing to keep a stored field synchronized with, no database
    /// read-path this is denormalizing for. (2) It is grouping data (one row per distinct VAT
    /// rate actually present), not a single scalar — caching a variable-shaped collection
    /// would need its own invalidation handling for no documented benefit. NetTotal/GrossTotal
    /// earn their storage by mirroring real ERD columns used for list-page rendering
    /// (Wireframes.md B2); VatBreakdown has no equivalent to mirror.
    /// </summary>
    public IReadOnlyList<VatBreakdownLine> VatBreakdown =>
        _sections
            .SelectMany(s => s.Items)
            .GroupBy(i => i.VatRate)
            .OrderBy(g => g.Key)
            .Select(g =>
            {
                var netAmount = Money.Sum(g.Select(i => i.LineTotal));
                var vatAmount = Money.RoundedPerBR11(netAmount.Amount * (g.Key.ToPercentage() / 100m));
                return new VatBreakdownLine(g.Key, netAmount, vatAmount);
            })
            .ToList();

    private Angebot(int leadId, int? inspectionId, string angebotNumber, int createdByInspectorId)
    {
        if (string.IsNullOrWhiteSpace(angebotNumber))
            throw new ArgumentException("Angebot number is required.", nameof(angebotNumber));

        LeadId = leadId;
        InspectionId = inspectionId;
        AngebotNumber = angebotNumber.Trim();
        CreatedByInspectorId = createdByInspectorId;
        Status = AngebotStatus.Draft;
        CreatedAt = DateTime.UtcNow;
    }

    /// <summary>
    /// Creates a new Angebot draft. Sequence Diagram §4. The Application layer is responsible,
    /// before calling this, for: generating <paramref name="angebotNumber"/>
    /// (<c>INumberGeneratorService</c>), confirming <c>Lead.Status == InspectionDone</c>, and
    /// confirming no other non-terminal Angebot already exists for this Lead
    /// (StateMachine.md §2.4) — none of that is checkable from this aggregate alone.
    /// </summary>
    public static Angebot Create(int leadId, int? inspectionId, string angebotNumber, int createdByInspectorId) =>
        new(leadId, inspectionId, angebotNumber, createdByInspectorId);

    /// <summary>
    /// A new Draft that replaces <paramref name="previous"/>, for the same Lead, Inspection and
    /// author, under a new number. The tree is copied by the caller through the ordinary mutators,
    /// as for a duplicate; <see cref="Supersede"/> closes the previous one.
    /// </summary>
    public static Angebot CreateRevisionOf(Angebot previous, string angebotNumber)
    {
        ArgumentNullException.ThrowIfNull(previous);
        if (previous.Status is not (AngebotStatus.Sent or AngebotStatus.CustomerRejected))
        {
            throw new InvalidOperationException(
                $"Cannot revise Angebot {previous.Id}: it is in status '{previous.Status}', " +
                $"expected '{AngebotStatus.Sent}' or '{AngebotStatus.CustomerRejected}'.");
        }

        var revision = new Angebot(previous.LeadId, previous.InspectionId, angebotNumber, previous.CreatedByInspectorId)
        {
            RevisesAngebotId = previous.Id,
            RevisesAngebotNumber = previous.AngebotNumber,
        };
        return revision;
    }

    /// <summary>Sequence Diagram §4 "Add a Section". See <see cref="EnsureEditable"/> for the edit-lock/ChangesRequested-reopening rule.</summary>
    public AngebotSection AddSection(string title, int sortOrder)
    {
        EnsureEditable();

        var section = new AngebotSection(title, sortOrder);
        _sections.Add(section);
        RecalculateTotals();
        IncrementVersion();
        return section;
    }

    /// <summary>
    /// Sequence Diagram §4 "Add a Line Item". Takes the target <see cref="AngebotSection"/>
    /// itself rather than an id: before persistence (Phase 3 assigns real database ids),
    /// freshly-created sections all share <c>Id == 0</c>, so an id-based lookup within this
    /// aggregate cannot reliably distinguish between them. The Application layer resolves
    /// which section a request targets (e.g. from a route id, once ids are real) by reading
    /// the already-loaded <see cref="Sections"/> collection, then passes the object here —
    /// this method still verifies that section actually belongs to this aggregate.
    /// </summary>
    public AngebotItem AddItemToSection(
        AngebotSection section,
        string description,
        decimal quantity,
        ItemUnit unit,
        Money unitPrice,
        VatRate vatRate,
        string? specification = null,
        int? catalogItemId = null)
    {
        EnsureEditable();

        if (!_sections.Contains(section))
            throw new InvalidOperationException($"The given section does not belong to Angebot {Id}.");

        var item = section.AddItem(description, quantity, unit, unitPrice, vatRate, specification, catalogItemId);
        RecalculateTotals();
        IncrementVersion();
        return item;
    }

    /// <summary>
    /// Renames a section and moves it to <paramref name="position"/> (the first is 1), without touching
    /// its lines (<b>D131</b>). Renaming used to mean deleting the section and typing every line again.
    /// </summary>
    /// <remarks>
    /// Every section is renumbered 1..n, so the order the document is read in never depends on duplicate
    /// or missing numbers left by earlier edits. A position past the end means last.
    /// </remarks>
    /// <exception cref="ArgumentException">The title is empty or too long, or the position is below 1.</exception>
    /// <exception cref="InvalidOperationException">The Angebot is not editable, or the section does not belong to it.</exception>
    public void UpdateSection(AngebotSection section, string title, int position)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(position, 1);
        EnsureEditable();

        if (!_sections.Contains(section))
            throw new InvalidOperationException($"The given section does not belong to Angebot {Id}.");

        section.Rename(title);

        // Stable: equal numbers keep the order they were added in, which is how they are displayed.
        var ordered = _sections.Where(s => s != section).OrderBy(s => s.SortOrder).ToList();
        ordered.Insert(Math.Min(position - 1, ordered.Count), section);

        for (var index = 0; index < ordered.Count; index++)
        {
            ordered[index].MoveTo(index + 1);
        }

        IncrementVersion();
    }

    /// <summary>
    /// Removes a section and everything in it. <c>PermissionMatrix.md</c> §3 documents
    /// "Add/**remove** Sections &amp; Items — Inspector S", which is the evidence CLAUDE.md §2
    /// requires before a remover exists at all.
    /// </summary>
    /// <remarks>
    /// <b>This does not contradict BR-12's "retire, never delete".</b> That rule governs historical
    /// records — Leads, Invoices, completed Inspections, Catalog entries — which have business
    /// meaning once created. A section in a Draft Angebot is unsent working material that no one
    /// outside the owning Inspector has seen; a mistyped line the author cannot take back would make
    /// the builder unusable. The edit-lock is what keeps the two apart: once an Angebot leaves
    /// Draft/ChangesRequested it becomes a record, and nothing here can touch it.
    /// </remarks>
    /// <exception cref="InvalidOperationException">The Angebot is not editable, or the section does not belong to it.</exception>
    public void RemoveSection(AngebotSection section)
    {
        EnsureEditable();

        if (!_sections.Remove(section))
            throw new InvalidOperationException($"The given section does not belong to Angebot {Id}.");

        RecalculateTotals();
        IncrementVersion();
    }

    /// <summary>
    /// Removes a single item, leaving its section in place. Takes the section as well as the item
    /// for the same reason <see cref="AddItemToSection"/> takes it — the aggregate verifies the
    /// section is its own, and the Application layer resolves both instances from the already-loaded
    /// tree rather than trusting ids to be unambiguous.
    /// </summary>
    /// <exception cref="InvalidOperationException">The Angebot is not editable, the section does not belong to it, or the item does not belong to the section.</exception>
    public void RemoveItem(AngebotSection section, AngebotItem item)
    {
        EnsureEditable();

        if (!_sections.Contains(section))
            throw new InvalidOperationException($"The given section does not belong to Angebot {Id}.");

        if (!section.RemoveItem(item))
            throw new InvalidOperationException($"The given item does not belong to section {section.Id}.");

        RecalculateTotals();
        IncrementVersion();
    }

    /// <summary>
    /// Corrects an existing line's values, in place.
    ///
    /// <para>
    /// <b>Added in Phase 10 on an explicit Product-Owner requirement</b>, after QA found that a
    /// typo in a hand-written line could only be fixed by deleting and re-entering it. CLAUDE.md §2
    /// previously recorded that no update existed because "no document mentions it, and add+remove
    /// already covers correction" — the second half of that reasoning is what did not survive real
    /// use: delete-and-recreate loses the line's position and its identity, and with it any Catalog
    /// entry contributed from it (FR-4.10), which is a real cost for fixing a spelling mistake.
    /// This is the same shape as BR-10's origin: a rule reconsidered on stated evidence, not on
    /// inference.
    /// </para>
    /// <para>
    /// Takes both the section and the item for the same reason <see cref="AddItemToSection"/> and
    /// <see cref="RemoveItem"/> do — the aggregate verifies the section is its own, and the
    /// Application layer resolves both instances from the already-loaded tree.
    /// </para>
    /// <para>
    /// <b>Catalog-sourced lines are editable too, and their provenance link survives.</b> BR-8's
    /// copy-on-create makes the line independent the instant it exists, so there is no Catalog
    /// invariant to protect here; see <c>AngebotItem.Update</c> for why the link records origin
    /// rather than equivalence.
    /// </para>
    /// </summary>
    /// <exception cref="InvalidOperationException">The Angebot is not editable, the section does not belong to it, or the item does not belong to the section.</exception>
    public void UpdateItem(
        AngebotSection section,
        AngebotItem item,
        string description,
        decimal quantity,
        ItemUnit unit,
        Money unitPrice,
        VatRate vatRate,
        string? specification = null)
    {
        EnsureEditable();

        if (!_sections.Contains(section))
            throw new InvalidOperationException($"The given section does not belong to Angebot {Id}.");

        if (!section.Items.Contains(item))
            throw new InvalidOperationException($"The given item does not belong to section {section.Id}.");

        item.Update(description, quantity, unit, unitPrice, vatRate, specification);

        // Non-negotiable: a price or quantity change moves the document's money, and the totals are
        // stored fields. Skipping this is how a quote starts disagreeing with itself.
        RecalculateTotals();
        IncrementVersion();
    }

    /// <summary>
    /// StateMachine.md §2.3: <c>Draft → InReview</c>, and <c>ChangesRequested → InReview</c>.
    ///
    /// <para>
    /// <b>Accepting <c>ChangesRequested</c> as a source state was added in Phase 10, and it fixes a
    /// real workflow dead end.</b> §2.3 originally routed a returned quote back to <c>Draft</c>
    /// only as an implicit side effect of editing it ("Inspector edits items — no explicit state
    /// event"), so submitting required a mutation first. An Inspector who read the Admin's comment
    /// and concluded that nothing needed changing therefore had no way to send it back: the UI
    /// offered no Submit button, and the aggregate would have refused one. The workaround people
    /// actually reach for — adding and deleting a section to "unlock" it — is a state change made
    /// solely to satisfy a guard, which is exactly the kind of thing a state machine should not
    /// require.
    /// </para>
    /// <para>
    /// Nothing is weakened by this: the "at least one section with at least one item" guard still
    /// applies, and <c>ChangesRequested</c> is already an editable state by §2.4, so a caller that
    /// may edit may equally resubmit. The alternative — a separate <c>Reopen</c> event — would add
    /// a transition the documents do not define, to reach a state the Inspector is already in.
    /// </para>
    /// </summary>
    /// <exception cref="InvalidOperationException">Thrown if not currently editable, or if no section has at least one item.</exception>
    public void SubmitForReview()
    {
        if (Status is not (AngebotStatus.Draft or AngebotStatus.ChangesRequested))
        {
            throw new InvalidOperationException(
                $"Cannot perform '{nameof(SubmitForReview)}': Angebot {Id} is in status '{Status}', " +
                $"expected '{AngebotStatus.Draft}' or '{AngebotStatus.ChangesRequested}'.");
        }

        if (!_sections.Any(s => s.Items.Count > 0))
        {
            throw new InvalidOperationException(
                $"Cannot submit Angebot {Id} for review: it needs at least one section with at least one item.");
        }

        Status = AngebotStatus.InReview;
        IncrementVersion();
    }

    /// <summary>StateMachine.md §2.3: <c>InReview → ApprovedInternally</c> (Admin, internal approval — see <see cref="RecordCustomerApproval"/> for the customer's decision).</summary>
    public void Approve(int reviewedByAdminId)
    {
        EnsureStatus(AngebotStatus.InReview, nameof(Approve));
        Status = AngebotStatus.ApprovedInternally;
        ReviewedByAdminId = reviewedByAdminId;
        IncrementVersion();
    }

    /// <summary>
    /// StateMachine.md §2.3: <c>InReview → ChangesRequested</c>. Takes no comment — see this
    /// type's remarks on why AngebotReviewComment lives outside this aggregate.
    /// </summary>
    public void RequestChanges(int reviewedByAdminId)
    {
        EnsureStatus(AngebotStatus.InReview, nameof(RequestChanges));
        Status = AngebotStatus.ChangesRequested;
        ReviewedByAdminId = reviewedByAdminId;
        IncrementVersion();
    }

    /// <summary>
    /// StateMachine.md §2.3: <c>InReview → Draft</c> — "Zur Korrektur zurückholen" (<b>D115</b>,
    /// SRS FR-5.5). Takes the Angebot out of review so it can be corrected under the ordinary edit
    /// lock, after which it must be submitted and approved again.
    /// </summary>
    /// <remarks>
    /// <para>
    /// <b>Not <see cref="RequestChanges"/>.</b> That event returns the document to its author with a
    /// comment and an email; this one is for a reviewer who would rather make a small correction
    /// themselves. It records no comment and sets no <see cref="ReviewedByAdminId"/>, because no
    /// review decision was taken.
    /// </para>
    /// <para>
    /// <b>No role parameter, deliberately.</b> This aggregate never validates who is calling
    /// (CLAUDE.md §2); that only an Admin may take this action is the API's rule
    /// (<c>PermissionMatrix.md</c> §4). The edit lock itself is unchanged: nothing here makes
    /// <c>InReview</c> editable, and <c>ApprovedInternally</c> and every later state stay immutable.
    /// </para>
    /// </remarks>
    /// <exception cref="InvalidOperationException">The Angebot is not <c>InReview</c>.</exception>
    public void ReturnForCorrection()
    {
        EnsureStatus(AngebotStatus.InReview, nameof(ReturnForCorrection));
        Status = AngebotStatus.Draft;
        IncrementVersion();
    }

    /// <summary>
    /// StateMachine.md §2.3: <c>ApprovedInternally → Sent</c>. The Application layer generates
    /// the TokenLink and sends the email after this succeeds — this aggregate has no knowledge
    /// of TokenLink or email at all.
    /// </summary>
    public void Send()
    {
        EnsureStatus(AngebotStatus.ApprovedInternally, nameof(Send));
        Status = AngebotStatus.Sent;
        SentAt = DateTime.UtcNow;
        IncrementVersion();
    }

    /// <summary>StateMachine.md §2.3: <c>Sent → CustomerApproved</c> (terminal). Application validates the TokenLink (BR-4) before calling this.</summary>
    public void RecordCustomerApproval()
    {
        EnsureStatus(AngebotStatus.Sent, nameof(RecordCustomerApproval));
        Status = AngebotStatus.CustomerApproved;
        DecisionAt = DateTime.UtcNow;
        IncrementVersion();
    }

    /// <summary>
    /// StateMachine.md §2.3: <c>Sent → CustomerRejected</c> (terminal). Same TokenLink
    /// precondition as <see cref="RecordCustomerApproval"/>.
    /// </summary>
    /// <param name="reason">
    /// FR-6.3's optional reason. Trimmed; whitespace-only becomes <c>null</c>, so "", "   " and
    /// absent are one stored state rather than three.
    /// </param>
    /// <exception cref="ArgumentException">
    /// The reason exceeds <see cref="MaxDecisionReasonLength"/>.
    /// </exception>
    /// <remarks>
    /// <b>The length guard lives here and not in the constructor</b>, deliberately: EF Core
    /// materialises a persisted row by calling the private constructor, so a guard there would run
    /// on every read and throw on a value the database legitimately holds — the `TokenLink`
    /// lesson recorded in `CLAUDE.md` §2. A rule about what may be *recorded* belongs to the
    /// method that records it.
    ///
    /// <para>
    /// The Application layer validates the same length first, to produce a field-keyed 400 rather
    /// than an exception. That is a friendlier front door, not a substitute — this guard is the
    /// backstop, and it is what a caller reaching the Domain directly still meets (§5).
    /// </para>
    /// <para>
    /// <b>The parameter is optional rather than required</b>, because FR-6.3's reason genuinely is
    /// optional and <c>RecordCustomerRejection(null)</c> reads worse than
    /// <c>RecordCustomerRejection()</c> at the call sites that mean "no reason". The guarantee that
    /// the real caller actually passes one is executable rather than compiler-enforced: an
    /// end-to-end test asserts a submitted reason reaches this aggregate and is persisted.
    /// </para>
    /// </remarks>
    public void RecordCustomerRejection(string? reason = null)
    {
        EnsureStatus(AngebotStatus.Sent, nameof(RecordCustomerRejection));

        var trimmed = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim();
        if (trimmed is not null && trimmed.Length > MaxDecisionReasonLength)
        {
            throw new ArgumentException(
                $"A rejection reason may be at most {MaxDecisionReasonLength} characters.",
                nameof(reason));
        }

        Status = AngebotStatus.CustomerRejected;
        DecisionAt = DateTime.UtcNow;
        DecisionReason = trimmed;
        IncrementVersion();
    }

    /// <summary>
    /// <c>Sent</c> or <c>CustomerRejected</c> → <c>Superseded</c> (terminal), when a revision with a
    /// new number replaces this Angebot. Nothing on the document changes; only its status and the
    /// pointer to the revision. The caller expires the customer's link.
    /// </summary>
    public void Supersede(int revisionId, string revisionNumber)
    {
        if (Status is not (AngebotStatus.Sent or AngebotStatus.CustomerRejected))
        {
            throw new InvalidOperationException(
                $"Cannot perform '{nameof(Supersede)}': Angebot {Id} is in status '{Status}', " +
                $"expected '{AngebotStatus.Sent}' or '{AngebotStatus.CustomerRejected}'.");
        }
        if (revisionId <= 0)
            throw new ArgumentOutOfRangeException(nameof(revisionId), "The revision must be saved first.");
        if (string.IsNullOrWhiteSpace(revisionNumber))
            throw new ArgumentException("The revision number is required.", nameof(revisionNumber));

        Status = AngebotStatus.Superseded;
        SupersededByAngebotId = revisionId;
        SupersededByAngebotNumber = revisionNumber.Trim();
        IncrementVersion();
    }

    /// <summary>
    /// Architecture.md §6.1 steps 3–5, enforcing BR-11. Private and called at the end of every
    /// method that changes the section/item tree, so there is no public way to leave NetTotal/
    /// GrossTotal out of sync with the current tree — not merely disciplined, structurally
    /// impossible from outside this type.
    /// </summary>
    private void RecalculateTotals()
    {
        NetTotal = Money.Sum(_sections.Select(s => s.Subtotal));
        GrossTotal = NetTotal + Money.Sum(VatBreakdown.Select(line => line.VatAmount));
    }

    /// <summary>
    /// The one place <see cref="Version"/> changes. Called last by every public method that changes
    /// this aggregate, and only once its guards have passed, so a refused call leaves the version
    /// untouched. <c>AngebotVersionTests</c> pins the full list of such methods by reflection, so a
    /// new mutator that forgets this call fails a test rather than silently escaping the
    /// concurrency token.
    /// </summary>
    private void IncrementVersion() => Version++;

    /// <summary>
    /// StateMachine.md §2.4 invariant: editable only while Draft or ChangesRequested. Per
    /// StateMachine.md §2.3's ChangesRequested row ("Angebot moves back to Draft the moment
    /// editing resumes"), resuming an edit while ChangesRequested is itself the (undocumented
    /// as a separate named event) transition back to Draft — not a separate action the caller
    /// must invoke first.
    /// </summary>
    private void EnsureEditable()
    {
        if (Status == AngebotStatus.ChangesRequested)
        {
            Status = AngebotStatus.Draft;
            return;
        }

        if (Status != AngebotStatus.Draft)
        {
            throw new InvalidOperationException(
                $"Cannot edit Angebot {Id}: status is '{Status}', editing is only allowed while Draft or ChangesRequested.");
        }
    }

    private void EnsureStatus(AngebotStatus expected, string actionName)
    {
        if (Status != expected)
        {
            throw new InvalidOperationException(
                $"Cannot perform '{actionName}': Angebot {Id} is in status '{Status}', expected '{expected}'.");
        }
    }
}
