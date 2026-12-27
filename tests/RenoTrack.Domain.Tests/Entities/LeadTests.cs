using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Domain.Tests.Entities;

public class LeadTests
{
    private const string ValidName = "Jane Doe";
    private const string ValidPhone = "0176 1234567";
    private const string ValidEmail = "jane@example.com";

    // ---- Create -------------------------------------------------------

    [Fact]
    public void Create_InitializesStatusAsNew()
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website);

        Assert.Equal(LeadStatus.New, lead.Status);
    }

    [Fact]
    public void Create_SetsAssignedInspectorIdToNull()
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website);

        Assert.Null(lead.AssignedInspectorId);
    }

    [Theory]
    [InlineData(LeadSource.Website)]
    [InlineData(LeadSource.Phone)]
    [InlineData(LeadSource.Email)]
    public void Create_PreservesProvidedValues(LeadSource source)
    {
        var lead = Lead.Create(
            ValidName, ValidPhone, ValidEmail, source,
            address: "Musterstr. 1, 12345 Berlin",
            notes: "Wants the bathroom retiled, ~10m2");

        Assert.Equal(ValidName, lead.Name);
        Assert.Equal(ValidPhone, lead.Phone);
        Assert.Equal(ValidEmail, lead.Email);
        Assert.Equal(source, lead.Source);
        Assert.Equal("Musterstr. 1, 12345 Berlin", lead.Address);
        Assert.Equal("Wants the bathroom retiled, ~10m2", lead.Notes);
    }

    [Fact]
    public void Create_AllowsOmittingAddressAndNotes()
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website);

        Assert.Null(lead.Address);
        Assert.Null(lead.Notes);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_RejectsAMissingName(string name)
    {
        Assert.Throws<ArgumentException>(() => Lead.Create(name, ValidPhone, ValidEmail, LeadSource.Website));
    }

    /// <summary>
    /// A Kleinanzeigen enquiry often comes with a name and an appointment only, so phone and email
    /// are optional on the aggregate; a blank one is stored as null. Which channel requires them is
    /// the Application layer's rule (the website form does).
    /// </summary>
    [Theory]
    [InlineData(null, null)]
    [InlineData("", "")]
    [InlineData("   ", "   ")]
    public void Create_AcceptsALeadWithoutContactDetails(string? phone, string? email)
    {
        var lead = Lead.Create(ValidName, phone, email, LeadSource.Kleinanzeigen);

        Assert.Null(lead.Phone);
        Assert.Null(lead.Email);
        Assert.Equal(LeadSource.Kleinanzeigen, lead.Source);
    }

    // ---- Field lengths (Phase 13 Slice 7) ------------------------------
    // The limits are lifetime invariants — a stored row can never exceed its own column — so they
    // are guarded in Create with the rest of the validation, never in the constructor EF Core calls
    // when it materialises a row (CLAUDE.md §2).

    [Fact]
    public void Create_AcceptsEveryFieldAtItsLimit()
    {
        var lead = Lead.Create(
            new string('n', Lead.MaxNameLength),
            new string('p', Lead.MaxPhoneLength),
            new string('e', Lead.MaxEmailLength),
            LeadSource.Website,
            new string('a', Lead.MaxAddressLength),
            new string('x', Lead.MaxNotesLength));

        Assert.Equal(Lead.MaxNameLength, lead.Name.Length);
        Assert.Equal(Lead.MaxPhoneLength, lead.Phone!.Length);
        Assert.Equal(Lead.MaxEmailLength, lead.Email!.Length);
        Assert.Equal(Lead.MaxAddressLength, lead.Address!.Length);
        Assert.Equal(Lead.MaxNotesLength, lead.Notes!.Length);
    }

    [Fact]
    public void Create_RejectsANameOneCharacterPastItsLimit() =>
        Assert.Throws<ArgumentException>(() =>
            Lead.Create(new string('n', Lead.MaxNameLength + 1), ValidPhone, ValidEmail, LeadSource.Website));

    [Fact]
    public void Create_RejectsAPhoneOneCharacterPastItsLimit() =>
        Assert.Throws<ArgumentException>(() =>
            Lead.Create(ValidName, new string('p', Lead.MaxPhoneLength + 1), ValidEmail, LeadSource.Website));

    [Fact]
    public void Create_RejectsAnEmailOneCharacterPastItsLimit() =>
        Assert.Throws<ArgumentException>(() =>
            Lead.Create(ValidName, ValidPhone, new string('e', Lead.MaxEmailLength + 1), LeadSource.Website));

    [Fact]
    public void Create_RejectsAnAddressOneCharacterPastItsLimit() =>
        Assert.Throws<ArgumentException>(() =>
            Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website, new string('a', Lead.MaxAddressLength + 1)));

    [Fact]
    public void Create_RejectsNotesOneCharacterPastTheirLimit() =>
        Assert.Throws<ArgumentException>(() =>
            Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website, notes: new string('x', Lead.MaxNotesLength + 1)));

    /// <summary>
    /// The limit applies to what is stored, and what is stored is trimmed — so surrounding
    /// whitespace must not push an otherwise-valid value over its own column.
    /// </summary>
    [Fact]
    public void Create_MeasuresLengthAfterTrimming()
    {
        var lead = Lead.Create($"  {new string('n', Lead.MaxNameLength)}  ", ValidPhone, ValidEmail, LeadSource.Website);

        Assert.Equal(Lead.MaxNameLength, lead.Name.Length);
    }

    // ---- Status transitions --------------------------------------------
    // Each transition method must succeed only when Lead is currently in its documented
    // "From" status (StateMachine.md §1.3), and reject every other status with a message
    // that names both the actual and the expected status.

    [Fact]
    public void MarkInspectionScheduled_OnlyAllowedFromNew() =>
        AssertTransitionOnlyAllowedFrom(LeadStatus.New, l => l.MarkInspectionScheduled(), nameof(Lead.MarkInspectionScheduled));

    [Fact]
    public void MarkInspectionDone_OnlyAllowedFromInspectionScheduled() =>
        AssertTransitionOnlyAllowedFrom(LeadStatus.InspectionScheduled, l => l.MarkInspectionDone(), nameof(Lead.MarkInspectionDone));

    [Fact]
    public void MarkAngebotInProgress_OnlyAllowedFromInspectionDone() =>
        AssertTransitionOnlyAllowedFrom(LeadStatus.InspectionDone, l => l.MarkAngebotInProgress(), nameof(Lead.MarkAngebotInProgress));

    [Fact]
    public void MarkAngebotSent_OnlyAllowedFromAngebotInProgress() =>
        AssertTransitionOnlyAllowedFrom(LeadStatus.AngebotInProgress, l => l.MarkAngebotSent(), nameof(Lead.MarkAngebotSent));

    [Fact]
    public void MarkWon_OnlyAllowedFromAngebotSent() =>
        AssertTransitionOnlyAllowedFrom(LeadStatus.AngebotSent, l => l.MarkWon(), nameof(Lead.MarkWon));

    [Fact]
    public void MarkLost_OnlyAllowedFromAngebotSent() =>
        AssertTransitionOnlyAllowedFrom(LeadStatus.AngebotSent, l => l.MarkLost(), nameof(Lead.MarkLost));

    [Theory]
    [InlineData(LeadStatus.AngebotSent)]
    [InlineData(LeadStatus.Lost)]
    public void ReopenForRevisedAngebot_PutsTheLeadBackInProgress(LeadStatus status)
    {
        var lead = CreateLeadInStatus(status);

        lead.ReopenForRevisedAngebot();

        Assert.Equal(LeadStatus.AngebotInProgress, lead.Status);
    }

    [Theory]
    [InlineData(LeadStatus.New)]
    [InlineData(LeadStatus.AngebotInProgress)]
    [InlineData(LeadStatus.Won)]
    [InlineData(LeadStatus.Disqualified)]
    public void ReopenForRevisedAngebot_RefusesEveryOtherStatus(LeadStatus status)
    {
        var lead = CreateLeadInStatus(status);

        Assert.Throws<InvalidOperationException>(() => lead.ReopenForRevisedAngebot());
        Assert.Equal(status, lead.Status);
    }

    // ---- AssignInspector -------------------------------------------------
    // Administrative action, deliberately independent of LeadStatus (Architecture.md §6.2).

    [Theory]
    [MemberData(nameof(AllStatuses))]
    public void AssignInspector_WorksFromAnyStatusAndLeavesStatusUnchanged(LeadStatus status)
    {
        var lead = CreateLeadInStatus(status);

        lead.AssignInspector(42);

        Assert.Equal(42, lead.AssignedInspectorId);
        Assert.Equal(status, lead.Status);
    }

    // ---- UpdateNotes (D143) ----------------------------------------------

    [Theory]
    [MemberData(nameof(AllStatuses))]
    public void UpdateNotes_WorksFromAnyStatusAndChangesNothingElse(LeadStatus status)
    {
        var lead = CreateLeadInStatus(status);
        var (name, phone, email, address) = (lead.Name, lead.Phone, lead.Email, lead.Address);

        lead.UpdateNotes("  Schlüssel beim Nachbarn  ");

        Assert.Equal("Schlüssel beim Nachbarn", lead.Notes);
        Assert.Equal(status, lead.Status);
        Assert.Equal((name, phone, email, address), (lead.Name, lead.Phone, lead.Email, lead.Address));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("   ")]
    public void UpdateNotes_WithNothingClearsThem(string? notes)
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Phone, notes: "Alt");

        lead.UpdateNotes(notes);

        Assert.Null(lead.Notes);
    }

    [Fact]
    public void UpdateNotes_ThatAreTooLongLeaveTheOldOnes()
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Phone, notes: "Alt");

        Assert.Throws<ArgumentException>(() => lead.UpdateNotes(new string('x', Lead.MaxNotesLength + 1)));

        Assert.Equal("Alt", lead.Notes);
    }

    // ---- UpdateContactDetails --------------------------------------------
    // Clerical correction, deliberately independent of LeadStatus for the same reason
    // AssignInspector is (PermissionMatrix.md §1 places no timing restriction on it).

    [Theory]
    [MemberData(nameof(AllStatuses))]
    public void UpdateContactDetails_WorksFromAnyStatusAndLeavesStatusUnchanged(LeadStatus status)
    {
        var lead = CreateLeadInStatus(status);

        lead.UpdateContactDetails("Neuer Name", "+49 151 99999999", "neu@example.de", "Neue Straße 1");

        Assert.Equal("Neuer Name", lead.Name);
        Assert.Equal("+49 151 99999999", lead.Phone);
        Assert.Equal("neu@example.de", lead.Email);
        Assert.Equal("Neue Straße 1", lead.Address);
        Assert.Equal(status, lead.Status);
    }

    [Fact]
    public void UpdateContactDetails_TrimsEveryFieldLikeCreateDoes()
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Phone);

        lead.UpdateContactDetails("  Anna  ", "  +49 151 1  ", "  anna@example.de  ", "  Weg 2  ");

        Assert.Equal("Anna", lead.Name);
        Assert.Equal("+49 151 1", lead.Phone);
        Assert.Equal("anna@example.de", lead.Email);
        Assert.Equal("Weg 2", lead.Address);
    }

    [Fact]
    public void UpdateContactDetails_AcceptsANullAddressBecauseAddressIsOptional()
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website, address: "Alte Straße 9");

        lead.UpdateContactDetails(ValidName, ValidPhone, ValidEmail, address: null);

        // A PUT replacing all four fields means an omitted address is a request to clear it.
        Assert.Null(lead.Address);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void UpdateContactDetails_RejectsABlankName(string name)
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website);

        Assert.Throws<ArgumentException>(() => lead.UpdateContactDetails(name, "+49 151 1", "a@example.de", null));
    }

    [Fact]
    public void UpdateContactDetails_AddsContactDetailsGivenLater()
    {
        var lead = Lead.Create(ValidName, null, null, LeadSource.Kleinanzeigen);

        lead.UpdateContactDetails(ValidName, " +49 151 1 ", " a@example.de ", null);

        Assert.Equal("+49 151 1", lead.Phone);
        Assert.Equal("a@example.de", lead.Email);
    }

    [Fact]
    public void UpdateContactDetails_LeavesTheRejectedLeadUntouched()
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website, "Alte Straße 9");

        Assert.Throws<ArgumentException>(() => lead.UpdateContactDetails("", "+49 151 1", "", null));

        // Guards run before any assignment, so a refused correction cannot half-apply.
        Assert.Equal(ValidName, lead.Name);
        Assert.Equal(ValidPhone, lead.Phone);
        Assert.Equal(ValidEmail, lead.Email);
        Assert.Equal("Alte Straße 9", lead.Address);
    }

    [Theory]
    [InlineData(Lead.MaxNameLength + 1, 1, 1, 1)]
    [InlineData(1, Lead.MaxPhoneLength + 1, 1, 1)]
    [InlineData(1, 1, Lead.MaxEmailLength + 1, 1)]
    [InlineData(1, 1, 1, Lead.MaxAddressLength + 1)]
    public void UpdateContactDetails_RejectsAFieldPastItsLimitAndLeavesTheLeadUntouched(
        int nameLength, int phoneLength, int emailLength, int addressLength)
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website, "Alte Straße 9");

        Assert.Throws<ArgumentException>(() => lead.UpdateContactDetails(
            new string('n', nameLength), new string('p', phoneLength), new string('e', emailLength), new string('a', addressLength)));

        Assert.Equal(ValidName, lead.Name);
        Assert.Equal(ValidPhone, lead.Phone);
        Assert.Equal(ValidEmail, lead.Email);
        Assert.Equal("Alte Straße 9", lead.Address);
    }

    /// <summary>Every field at its limit, padded: what counts is the trimmed value that is stored.</summary>
    [Fact]
    public void UpdateContactDetails_AcceptsEveryFieldAtItsLimitMeasuredAfterTrimming()
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website);

        lead.UpdateContactDetails(
            $"  {new string('n', Lead.MaxNameLength)}  ",
            $"  {new string('p', Lead.MaxPhoneLength)}  ",
            $"  {new string('e', Lead.MaxEmailLength)}  ",
            $"  {new string('a', Lead.MaxAddressLength)}  ");

        Assert.Equal(Lead.MaxNameLength, lead.Name.Length);
        Assert.Equal(Lead.MaxPhoneLength, lead.Phone!.Length);
        Assert.Equal(Lead.MaxEmailLength, lead.Email!.Length);
        Assert.Equal(Lead.MaxAddressLength, lead.Address!.Length);
    }

    [Fact]
    public void UpdateContactDetails_DoesNotChangeSourceOrAssignedInspector()
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Phone);
        lead.AssignInspector(7);

        lead.UpdateContactDetails("Anna", "+49 151 1", "anna@example.de", null);

        // Correcting how to reach someone says nothing about where they came from or who owns them.
        Assert.Equal(LeadSource.Phone, lead.Source);
        Assert.Equal(7, lead.AssignedInspectorId);
    }

    public static IEnumerable<object[]> AllStatuses() =>
        Enum.GetValues<LeadStatus>().Select(status => new object[] { status });

    // ---- Disqualify (BR-16, D120) --------------------------------------

    private static readonly DateTime DisqualifiedAt = new(2026, 12, 8, 9, 30, 0, DateTimeKind.Utc);

    [Theory]
    [MemberData(nameof(AllStatuses))]
    public void Disqualify_SucceedsOnlyBeforeAnAngebotExists(LeadStatus status)
    {
        var lead = CreateLeadInStatus(status);
        var reasonBefore = lead.DisqualificationReason;

        if (status is LeadStatus.New or LeadStatus.InspectionScheduled or LeadStatus.InspectionDone)
        {
            lead.Disqualify(LeadDisqualificationReason.CustomerWithdrew, DisqualifiedAt);

            Assert.Equal(LeadStatus.Disqualified, lead.Status);
            Assert.Equal(LeadDisqualificationReason.CustomerWithdrew, lead.DisqualificationReason);
            Assert.Equal(DisqualifiedAt, lead.DisqualifiedAt);
            return;
        }

        var exception = Assert.Throws<InvalidOperationException>(
            () => lead.Disqualify(LeadDisqualificationReason.CustomerWithdrew, DisqualifiedAt));

        Assert.Contains(status.ToString(), exception.Message);
        Assert.Equal(status, lead.Status);
        Assert.Equal(reasonBefore, lead.DisqualificationReason);
    }

    [Fact]
    public void Disqualify_WithAnUndefinedReason_IsRefusedAndChangesNothing()
    {
        var lead = CreateLeadInStatus(LeadStatus.New);

        Assert.Throws<ArgumentException>(() => lead.Disqualify((LeadDisqualificationReason)99, DisqualifiedAt));

        Assert.Equal(LeadStatus.New, lead.Status);
        Assert.Null(lead.DisqualifiedAt);
    }

    /// <summary>The approved closed set. No "Other": it would become the default and say nothing.</summary>
    [Fact]
    public void DisqualificationReasons_AreExactlyTheApprovedFive() =>
        Assert.Equal(
            ["SpamOrInvalid", "Duplicate", "Unreachable", "CustomerWithdrew", "DeclinedByCompany"],
            Enum.GetNames<LeadDisqualificationReason>());

    [Theory]
    [MemberData(nameof(AllStatuses))]
    public void EnsureInspectionWorkAllowed_RefusesOnlyADisqualifiedLead(LeadStatus status)
    {
        var exception = Record.Exception(CreateLeadInStatus(status).EnsureInspectionWorkAllowed);

        if (status == LeadStatus.Disqualified)
            Assert.IsType<InvalidOperationException>(exception);
        else
            Assert.Null(exception);
    }

    /// <summary>Also what refuses a reopened visit: its Lead is at <c>InspectionDone</c> or later (D121).</summary>
    [Theory]
    [MemberData(nameof(AllStatuses))]
    public void EnsureAppointmentCanBeMoved_AllowsOnlyInspectionScheduled(LeadStatus status)
    {
        var lead = CreateLeadInStatus(status);

        var exception = Record.Exception(lead.EnsureAppointmentCanBeMoved);

        if (status == LeadStatus.InspectionScheduled)
            Assert.Null(exception);
        else
            Assert.IsType<InvalidOperationException>(exception);
        Assert.Equal(status, lead.Status);
    }

    // ---- Test helpers ------------------------------------------------

    // ---- ErasureDueAt (BR-17, D165) --------------------------------------------------------------

    [Theory]
    [MemberData(nameof(AllStatuses))]
    public void ErasureDueAt_IsSetOnlyForALeadClosedWithoutAJob(LeadStatus status)
    {
        var lead = CreateLeadInStatus(status);

        var dueAt = lead.ErasureDueAt(DateTime.UtcNow);

        Assert.Equal(status is LeadStatus.Lost or LeadStatus.Disqualified, dueAt is not null);
    }

    [Fact]
    public void ErasureDueAt_IsOneMonthAfterTheDisqualification_WhateverAnAngebotSays()
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website);
        lead.Disqualify(LeadDisqualificationReason.Unreachable, new DateTime(2027, 1, 10, 8, 0, 0, DateTimeKind.Utc));

        Assert.Equal(new DateTime(2027, 2, 10, 8, 0, 0), lead.ErasureDueAt(new DateTime(2020, 1, 1)));
    }

    /// <summary>The end of January has no counterpart in February: the last day counts, never a day in March.</summary>
    [Fact]
    public void ErasureDueAt_IsOneMonthAfterTheRejection_AndNeverLater()
    {
        var lead = CreateLeadInStatus(LeadStatus.Lost);

        Assert.Equal(new DateTime(2027, 2, 28, 8, 0, 0), lead.ErasureDueAt(new DateTime(2027, 1, 31, 8, 0, 0)));
    }

    /// <summary>Without a known date nothing is erased.</summary>
    [Fact]
    public void ErasureDueAt_IsUnknown_ForALostLeadWithoutARejection()
    {
        Assert.Null(CreateLeadInStatus(LeadStatus.Lost).ErasureDueAt(null));
    }


    /// <summary>
    /// Drives a fresh Lead through the real transition methods to reach the requested status —
    /// deliberately not using reflection/backdoors, so these tests exercise the same guarded
    /// API production code would use.
    /// </summary>
    private static Lead CreateLeadInStatus(LeadStatus status)
    {
        var lead = Lead.Create(ValidName, ValidPhone, ValidEmail, LeadSource.Website);
        if (status == LeadStatus.New) return lead;

        if (status == LeadStatus.Disqualified)
        {
            lead.Disqualify(LeadDisqualificationReason.Duplicate, DisqualifiedAt);
            return lead;
        }

        lead.MarkInspectionScheduled();
        if (status == LeadStatus.InspectionScheduled) return lead;

        lead.MarkInspectionDone();
        if (status == LeadStatus.InspectionDone) return lead;

        lead.MarkAngebotInProgress();
        if (status == LeadStatus.AngebotInProgress) return lead;

        lead.MarkAngebotSent();
        if (status == LeadStatus.AngebotSent) return lead;

        switch (status)
        {
            case LeadStatus.Won:
                lead.MarkWon();
                return lead;
            case LeadStatus.Lost:
                lead.MarkLost();
                return lead;
            default:
                throw new ArgumentOutOfRangeException(nameof(status), status, "Unreachable LeadStatus in test helper.");
        }
    }

    /// <summary>
    /// For every possible LeadStatus: asserts the transition succeeds when the Lead is
    /// currently in <paramref name="expectedFrom"/>, and throws InvalidOperationException
    /// naming both the actual and expected status for every other status.
    /// </summary>
    private static void AssertTransitionOnlyAllowedFrom(LeadStatus expectedFrom, Action<Lead> transition, string transitionName)
    {
        foreach (var status in Enum.GetValues<LeadStatus>())
        {
            var lead = CreateLeadInStatus(status);

            if (status == expectedFrom)
            {
                var exception = Record.Exception(() => transition(lead));
                Assert.Null(exception);
            }
            else
            {
                var exception = Assert.Throws<InvalidOperationException>(() => transition(lead));
                Assert.Contains(transitionName, exception.Message);
                Assert.Contains(status.ToString(), exception.Message);
                Assert.Contains(expectedFrom.ToString(), exception.Message);
            }
        }
    }
}
