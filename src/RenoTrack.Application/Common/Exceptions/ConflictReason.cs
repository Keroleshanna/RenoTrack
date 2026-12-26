namespace RenoTrack.Application.Common.Exceptions;

/// <summary>
/// Why a request conflicted, for the conflicts the person can do something about (<b>D132</b>).
/// </summary>
/// <remarks>
/// The API publishes the name as the ProblemDetails member <c>code</c>, so the Dashboard can say what to do
/// in the reader's own language instead of "not possible at the moment". Every value names a rule and
/// never an id or a state. Like <see cref="AuditAction"/>, a value is added when a screen needs it.
/// </remarks>
public enum ConflictReason
{
    LeadHasActiveAngebot,
    LeadHasNoEmail,
    LeadContactMissing,
    CustomerHasNoEmail,
    CustomerLinkUnavailable,
    AngebotAlreadyConverted,
    ProjectNotReadyToComplete,
    ProjectCompleted,
    CustomerAddressMissing,
    InvoiceDataIncomplete,
    AccountEmailInUse,
    AccountHasOpenWork,
    AccountInactive,
    BackupNotConfigured,
    BackupRunning,
    EmailDisabled,
}
