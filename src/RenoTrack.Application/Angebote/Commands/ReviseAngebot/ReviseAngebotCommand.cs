using FluentValidation;

namespace RenoTrack.Application.Angebote.Commands.ReviseAngebot;

/// <summary>
/// "Angebot überarbeiten": replaces a sent or declined Angebot with a new Draft under a new number,
/// carrying the same positions so they can be changed. Admin only.
/// </summary>
public sealed record ReviseAngebotCommand(int AngebotId, int RevisedByAdminId);

public sealed class ReviseAngebotCommandValidator : AbstractValidator<ReviseAngebotCommand>
{
    public ReviseAngebotCommandValidator()
    {
        RuleFor(c => c.AngebotId).GreaterThan(0);
        RuleFor(c => c.RevisedByAdminId).GreaterThan(0);
    }
}
