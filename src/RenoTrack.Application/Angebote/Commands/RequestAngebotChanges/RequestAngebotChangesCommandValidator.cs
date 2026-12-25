using RenoTrack.Domain.ValueObjects;
using RenoTrack.Domain.Entities;
using RenoTrack.Application.Common;
using FluentValidation;

namespace RenoTrack.Application.Angebote.Commands.RequestAngebotChanges;

public sealed class RequestAngebotChangesCommandValidator : AbstractValidator<RequestAngebotChangesCommand>
{
    public RequestAngebotChangesCommandValidator()
    {
        RuleFor(c => c.AngebotId).GreaterThan(0);
        RuleFor(c => c.Comment).NotEmpty().MaximumLength(AngebotReviewComment.MaxCommentLength);
        RuleFor(c => c.ExpectedVersion).GreaterThanOrEqualTo(0);
        RuleFor(c => c.ReviewedByAdminId).GreaterThan(0);
    }
}
