using System.Globalization;
using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Inspections.Dtos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Inspections.Commands.RescheduleInspection;

/// <summary>
/// Moves an Inspection's appointment (FR-2.3, D121). Admin <c>F</c>, so no ownership check
/// (CLAUDE.md §16), and no notification: none is documented.
/// </summary>
/// <remarks>
/// <b>The <c>ExpectedScheduledAt</c> comparison is a recorded exception to CLAUDE.md §6</b>, on the
/// footing of D120's <c>ExpectedStatus</c>: it asks whether the <i>request</i> is fresh. It closes the
/// gap between two requests; the concurrency token on <c>Inspections.ScheduledAt</c> closes the gap
/// between this read and the commit. Neither is enough without the other.
/// </remarks>
public sealed class RescheduleInspectionCommandHandler(
    IValidator<RescheduleInspectionCommand> validator,
    IInspectionRepository inspectionRepository,
    ILeadRepository leadRepository,
    IUnitOfWork unitOfWork,
    IAuditService auditService) : ICommandHandler<RescheduleInspectionCommand, InspectionDto>
{
    /// <summary>Names no id (the endpoint's 404 follows D117's id-free convention).</summary>
    public const string InspectionNotFoundMessage = "The Inspection was not found.";

    public async Task<InspectionDto> HandleAsync(
        RescheduleInspectionCommand command,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var inspection = await inspectionRepository.GetByIdAsync(command.InspectionId, cancellationToken)
            ?? throw new NotFoundException(InspectionNotFoundMessage);

        var lead = await leadRepository.GetByIdAsync(inspection.LeadId, cancellationToken)
            ?? throw new NotFoundException(InspectionNotFoundMessage);

        var previous = inspection.ScheduledAt;
        if (previous != command.ExpectedScheduledAt)
        {
            throw new ConflictException(ConflictException.ConcurrentChangeMessage);
        }

        lead.EnsureInspectionWorkAllowed(); // BR-16
        lead.EnsureAppointmentCanBeMoved(); // D121
        leadRepository.RefuseCommitIfStatusChanged(lead); // both, until the commit
        inspection.Reschedule(command.ScheduledAt); // BR-10 self-guard fires here

        await unitOfWork.SaveChangesAsync(cancellationToken);

        await auditService.LogAsync(
            entityType: nameof(Lead),
            entityId: lead.Id,
            action: AuditAction.InspectionRescheduled,
            performedByUserId: command.RescheduledByAdminId,
            details: string.Create(CultureInfo.InvariantCulture, $"From={previous:s}; To={command.ScheduledAt:s}"),
            cancellationToken);

        return inspection.ToDto();
    }
}
