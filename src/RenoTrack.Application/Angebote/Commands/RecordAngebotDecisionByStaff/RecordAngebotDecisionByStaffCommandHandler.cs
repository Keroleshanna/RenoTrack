using FluentValidation;
using RenoTrack.Application.Angebote.Commands.RecordAngebotDecision;
using RenoTrack.Application.Angebote.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Common.Notifications;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Angebote.Commands.RecordAngebotDecisionByStaff;

/// <remarks>
/// A customer token link that is still open is not consumed here: once the Angebot is decided, the
/// aggregate's own guard (Status must be Sent) refuses a later click on it as a 409, so the
/// decision can never be made twice either way.
/// </remarks>
public sealed class RecordAngebotDecisionByStaffCommandHandler(
    IValidator<RecordAngebotDecisionByStaffCommand> validator,
    IAngebotRepository angebotRepository,
    ILeadRepository leadRepository,
    IUnitOfWork unitOfWork,
    IAuditService auditService,
    IEmailSender emailSender) : ICommandHandler<RecordAngebotDecisionByStaffCommand, AngebotDto>
{
    public async Task<AngebotDto> HandleAsync(
        RecordAngebotDecisionByStaffCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var angebot = await angebotRepository.GetByIdAsync(command.AngebotId, cancellationToken)
            ?? throw new NotFoundException(nameof(Angebot), command.AngebotId);

        var lead = await leadRepository.GetByIdAsync(angebot.LeadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), angebot.LeadId);

        var approved = command.Decision == CustomerDecision.Approve;
        if (approved)
        {
            angebot.RecordCustomerApproval();
            lead.MarkWon();
        }
        else
        {
            angebot.RecordCustomerRejection(command.Reason);
            lead.MarkLost();
        }

        await unitOfWork.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            entityType: nameof(Lead),
            entityId: lead.Id,
            action: approved ? AuditAction.AngebotCustomerApproved : AuditAction.AngebotCustomerRejected,
            performedByUserId: command.RecordedByAdminId,
            details: $"Angebot {angebot.AngebotNumber} was {(approved ? "approved" : "rejected")} by the customer; recorded by staff.",
            cancellationToken);

        // The same notification as a decision through the link, so the Inspector hears either way.
        await emailSender.SendAngebotDecisionNotificationAsync(
            new AngebotDecisionNotification(angebot.Id, angebot.AngebotNumber, lead.Id, lead.Name, approved),
            cancellationToken);

        return angebot.ToDto();
    }
}
