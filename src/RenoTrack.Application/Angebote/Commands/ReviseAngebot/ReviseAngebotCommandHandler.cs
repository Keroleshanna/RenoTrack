using FluentValidation;
using RenoTrack.Application.Angebote.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Angebote.Commands.ReviseAngebot;

/// <summary>
/// The customer wants something changed after the Angebot was sent (or declined it). What they
/// received is never edited (GoBD): it becomes <c>Superseded</c>, its link stops working, and a
/// new Draft with a new number and the same positions takes its place. The Lead goes back to
/// <c>AngebotInProgress</c>; from there the revision goes through review, approval and sending
/// like any other Angebot.
/// </summary>
public sealed class ReviseAngebotCommandHandler(
    IValidator<ReviseAngebotCommand> validator,
    IAngebotRepository angebotRepository,
    ILeadRepository leadRepository,
    ITokenLinkRepository tokenLinkRepository,
    INumberGeneratorService numberGenerator,
    IUnitOfWork unitOfWork,
    IAuditService auditService) : ICommandHandler<ReviseAngebotCommand, AngebotDto>
{
    public async Task<AngebotDto> HandleAsync(ReviseAngebotCommand command, CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(command, cancellationToken);

        var previous = await angebotRepository.GetByIdAsync(command.AngebotId, cancellationToken)
            ?? throw new NotFoundException(nameof(Angebot), command.AngebotId);

        var lead = await leadRepository.GetByIdAsync(previous.LeadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), previous.LeadId);

        // Checked before a number is reserved, so a refused revision leaves no gap in the sequence.
        if (previous.Status is not (AngebotStatus.Sent or AngebotStatus.CustomerRejected))
        {
            throw new ConflictException(
                $"Angebot {previous.AngebotNumber} is {previous.Status}; only a sent or declined Angebot can be revised.");
        }

        var number = await numberGenerator.NextAngebotNumberAsync(DateTime.UtcNow.Year, cancellationToken);

        // Domain guards: Sent or CustomerRejected only (409 otherwise), and the Lead AngebotSent or Lost.
        var revision = Angebot.CreateRevisionOf(previous, number);
        AngebotTreeCopy.CopyTree(previous, revision);
        lead.ReopenForRevisedAngebot();

        // The customer's link to the replaced document must stop working: a decision on it would
        // be a decision on a quote that no longer stands. A link the customer already used (they
        // declined through it) is closed for good by BR-4, so there is nothing left to expire.
        var link = await tokenLinkRepository.FindCurrentForAngebotAsync(previous.Id, cancellationToken);
        if (link is { UsedAt: null })
        {
            link.Expire();
        }

        // Two saves, one transaction: the revision needs its id before the previous one can point
        // to it. Disposing an uncommitted transaction rolls both back.
        await using (var transaction = await unitOfWork.BeginTransactionAsync(cancellationToken))
        {
            await angebotRepository.AddAsync(revision, cancellationToken);
            await unitOfWork.SaveChangesAsync(cancellationToken);

            previous.Supersede(revision.Id, revision.AngebotNumber);
            await unitOfWork.SaveChangesAsync(cancellationToken);

            await transaction.CommitAsync(cancellationToken);
        }

        await auditService.LogAsync(
            entityType: nameof(Angebot),
            entityId: previous.Id,
            action: AuditAction.AngebotRevised,
            performedByUserId: command.RevisedByAdminId,
            details: $"Angebot {previous.AngebotNumber} was replaced by the revision {revision.AngebotNumber}; the customer's link was closed.",
            cancellationToken);

        return revision.ToDto();
    }
}
