using FluentValidation;

namespace RenoTrack.Application.Angebote.Commands.MarkAngebotSent;

/// <summary>
/// Records that an approved Angebot was sent to the customer <b>outside RenoTrack</b> — the Admin
/// downloaded the PDF and emailed it from the company's own mailbox. The same transition as
/// <c>SendAngebotCommand</c> (Angebot → Sent, Lead → AngebotSent), but no email and no token link:
/// the customer decides by phone or mail and the Admin records it
/// (<c>RecordAngebotDecisionByStaffCommand</c>). "Link erneut senden" can still issue a link later.
/// </summary>
public sealed record MarkAngebotSentCommand(int AngebotId, int MarkedByAdminId);

public sealed class MarkAngebotSentCommandValidator : AbstractValidator<MarkAngebotSentCommand>
{
    public MarkAngebotSentCommandValidator()
    {
        RuleFor(c => c.AngebotId).GreaterThan(0);
        RuleFor(c => c.MarkedByAdminId).GreaterThan(0);
    }
}
