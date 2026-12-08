using FluentValidation;
using RenoTrack.Application.Accounts;
using RenoTrack.Application.Accounts.Commands.ChangeOwnPassword;
using RenoTrack.Application.Accounts.Commands.CreateInspectorAccount;
using RenoTrack.Application.Accounts.Commands.DeactivateStaffAccount;
using RenoTrack.Application.Accounts.Commands.ReactivateStaffAccount;
using RenoTrack.Application.Accounts.Commands.ResetStaffPassword;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Accounts.Queries.GetInspectorOpenWork;
using RenoTrack.Application.Accounts.Queries.GetStaffAccounts;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Tests.Fakes;

namespace RenoTrack.Application.Tests.Accounts;

/// <summary>D117's two reads, and the shape-only validators of the five commands.</summary>
public sealed class StaffAccountQueryAndValidatorTests
{
    private readonly FakeStaffAccountService _accounts = new();

    [Fact]
    public async Task The_account_list_returns_every_account()
    {
        _accounts.Seed(StaffRole.Admin);
        _accounts.Seed(StaffRole.Inspector);

        var list = await new GetStaffAccountsQueryHandler(_accounts).HandleAsync(new GetStaffAccountsQuery(), CancellationToken.None);

        Assert.Equal(2, list.Count);
    }

    [Fact]
    public async Task Open_work_is_read_for_an_inspector()
    {
        var inspector = _accounts.Seed(StaffRole.Inspector);

        var work = await OpenWorkHandler().HandleAsync(new GetInspectorOpenWorkQuery(inspector.Id), CancellationToken.None);

        Assert.Equal(new InspectorOpenWorkDto(2, 1, 3), work);
    }

    [Fact]
    public async Task Open_work_follows_the_same_404_then_409_order()
    {
        var admin = _accounts.Seed(StaffRole.Admin);

        await Assert.ThrowsAsync<NotFoundException>(() =>
            OpenWorkHandler().HandleAsync(new GetInspectorOpenWorkQuery(9999), CancellationToken.None));
        await Assert.ThrowsAsync<ConflictException>(() =>
            OpenWorkHandler().HandleAsync(new GetInspectorOpenWorkQuery(admin.Id), CancellationToken.None));

        Assert.DoesNotContain(nameof(FakeStaffAccountService.GetOpenWorkAsync), _accounts.Calls);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void Every_id_must_be_positive(int id)
    {
        Assert.False(new DeactivateStaffAccountCommandValidator().Validate(new DeactivateStaffAccountCommand(id, 1)).IsValid);
        Assert.False(new DeactivateStaffAccountCommandValidator().Validate(new DeactivateStaffAccountCommand(1, id)).IsValid);
        Assert.False(new ReactivateStaffAccountCommandValidator().Validate(new ReactivateStaffAccountCommand(id, 1)).IsValid);
        Assert.False(new ResetStaffPasswordCommandValidator().Validate(new ResetStaffPasswordCommand(id, "Temp#Password-4711", 1)).IsValid);
        Assert.False(new ChangeOwnPasswordCommandValidator().Validate(new ChangeOwnPasswordCommand(id, "a", "b")).IsValid);
        Assert.False(new GetInspectorOpenWorkQueryValidator().Validate(new GetInspectorOpenWorkQuery(id)).IsValid);
        Assert.False(new CreateInspectorAccountCommandValidator().Validate(
            new CreateInspectorAccountCommand("Name", "a@b.test", "Temp#Password-4711", id)).IsValid);
    }

    [Fact]
    public void The_create_validator_checks_shape_only()
    {
        var validator = new CreateInspectorAccountCommandValidator();

        Assert.True(validator.Validate(new CreateInspectorAccountCommand("Erika", "erika@renotrack.test", "x", 1)).IsValid);
        Assert.False(validator.Validate(new CreateInspectorAccountCommand(" ", "erika@renotrack.test", "x", 1)).IsValid);
        Assert.False(validator.Validate(new CreateInspectorAccountCommand("Erika", "not-an-email", "x", 1)).IsValid);
        Assert.False(validator.Validate(new CreateInspectorAccountCommand(new string('n', StaffAccountRules.MaxNameLength + 1), "a@b.test", "x", 1)).IsValid);
        Assert.False(validator.Validate(new CreateInspectorAccountCommand("Erika", "erika@renotrack.test", "", 1)).IsValid);
    }

    /// <summary>
    /// A validation message never carries the attempted value — not even a too-long name — so the
    /// ProblemDetails body and the Warning log line cannot echo what was typed into a password field.
    /// </summary>
    [Fact]
    public void Validation_messages_never_echo_a_password()
    {
        const string password = "Leaky#Password-0001";
        var validator = new ChangeOwnPasswordCommandValidator();

        var result = validator.Validate(new ChangeOwnPasswordCommand(0, password, ""));

        Assert.False(result.IsValid);
        Assert.All(result.Errors, failure => Assert.DoesNotContain(password, failure.ErrorMessage, StringComparison.Ordinal));
        var exception = new ValidationException(result.Errors);
        Assert.DoesNotContain(password, exception.Message, StringComparison.Ordinal);
    }

    private GetInspectorOpenWorkQueryHandler OpenWorkHandler() =>
        new(new GetInspectorOpenWorkQueryValidator(), _accounts);
}
