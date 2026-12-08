namespace RenoTrack.AccountProvisioning.Tests;

/// <summary>
/// The command line (D117 guardrail): a password is never accepted as an argument, in any spelling,
/// and is refused loudly rather than ignored.
/// </summary>
public sealed class ProvisioningCommandLineTests
{
    [Theory]
    [InlineData("--password", "Secret#Value-1")]
    [InlineData("--Password", "Secret#Value-1")]
    [InlineData("--admin-password", "Secret#Value-1")]
    [InlineData("--passwd", "Secret#Value-1")]
    [InlineData("-p", "Secret#Value-1")]
    [InlineData("--password=Secret#Value-1", null)]
    public void A_password_argument_is_refused_in_any_spelling(string option, string? value)
    {
        var args = new List<string> { "provision-admin", "--email", "admin@renotrack.test", "--name", "Admin", option };
        if (value is not null)
        {
            args.Add(value);
        }

        Assert.False(ProvisioningCommandLine.TryParse([.. args], out var command, out var error));
        Assert.Null(command);
        Assert.Contains("never accepted as arguments", error, StringComparison.Ordinal);
        Assert.DoesNotContain("Secret#Value-1", error, StringComparison.Ordinal);
    }

    [Fact]
    public void The_reset_verb_itself_is_not_mistaken_for_a_password_argument()
    {
        Assert.True(ProvisioningCommandLine.TryParse(["reset-admin-password", "--email", "admin@renotrack.test"], out var command, out _));
        Assert.Equal(ProvisioningOperation.ResetAdminPassword, command!.Operation);
    }

    [Fact]
    public void Provision_admin_parses_its_options()
    {
        Assert.True(ProvisioningCommandLine.TryParse(
            ["provision-admin", "--email", " admin@renotrack.test ", "--name", " Erste Verwaltung ", "--additional-admin"],
            out var command,
            out _));

        Assert.Equal(new ProvisioningCommand(ProvisioningOperation.ProvisionAdmin, "admin@renotrack.test", "Erste Verwaltung", true), command);
    }

    [Fact]
    public void Initialize_roles_takes_no_arguments()
    {
        Assert.True(ProvisioningCommandLine.TryParse(["initialize-roles"], out var command, out _));
        Assert.Equal(new ProvisioningCommand(ProvisioningOperation.InitializeRoles, string.Empty, null, false), command);
    }

    public static TheoryData<string[]> RefusedCommandLines => new()
    {
        Array.Empty<string>(),
        new[] { "provision-admin", "--name", "Admin" },
        new[] { "provision-admin", "--email", "admin@renotrack.test" },
        new[] { "provision-admin", "--email", "not-an-email", "--name", "Admin" },
        new[] { "reset-admin-password", "--email", "admin@renotrack.test", "--name", "Admin" },
        new[] { "create-inspector", "--email", "x@renotrack.test" },
        new[] { "provision-admin", "--email" },
        new[] { "initialize-roles", "--email", "admin@renotrack.test" },
        new[] { "initialize-roles", "Superuser" },
    };

    [Theory]
    [MemberData(nameof(RefusedCommandLines))]
    public void Incomplete_or_unknown_command_lines_are_refused(string[] args)
    {
        Assert.False(ProvisioningCommandLine.TryParse(args, out var command, out var error));
        Assert.Null(command);
        Assert.False(string.IsNullOrWhiteSpace(error));
    }
}
