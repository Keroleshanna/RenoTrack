namespace RenoTrack.Domain.Enums;

/// <summary>
/// Why a Lead is not pursued (BR-16, D120). Closed on purpose: no "Other", which would become the
/// default answer and say nothing, and no accompanying free text.
/// </summary>
public enum LeadDisqualificationReason
{
    /// <summary>Spam, a test entry, or an enquiry recorded by mistake.</summary>
    SpamOrInvalid,

    /// <summary>The same enquiry already exists as another Lead.</summary>
    Duplicate,

    /// <summary>The customer could not be reached.</summary>
    Unreachable,

    /// <summary>The customer no longer wants the work, before receiving an Angebot.</summary>
    CustomerWithdrew,

    /// <summary>The company does not take the job: area, capacity or type of work.</summary>
    DeclinedByCompany
}
