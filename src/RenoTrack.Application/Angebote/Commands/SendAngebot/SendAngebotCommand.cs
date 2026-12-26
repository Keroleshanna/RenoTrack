using RenoTrack.Application.Common;

namespace RenoTrack.Application.Angebote.Commands.SendAngebot;

/// <summary>
/// SRS FR-6.1 / Sequence Diagram §6 / StateMachine.md §2.3 (<c>ApprovedInternally → Sent</c>).
/// Both values are server-derived (D61): the Angebot id comes from the route, and the Admin id
/// from the JWT's <c>sub</c> claim — it describes who is acting, so it is never request input.
/// The one thing a caller chooses is the <see cref="DeliveryChannel"/> (D163).
/// </summary>
public sealed record SendAngebotCommand(
    int AngebotId,
    int SentByAdminId,
    DeliveryChannel Channel = DeliveryChannel.Email);
