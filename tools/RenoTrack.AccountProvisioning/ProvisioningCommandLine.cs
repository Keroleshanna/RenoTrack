namespace RenoTrack.AccountProvisioning;

/// <summary>The two operations the tool performs (D117).</summary>
public enum ProvisioningOperation
{
    ProvisionAdmin,
    ResetAdminPassword,
}

/// <summary>A parsed command line. It holds no password: a password is never an argument.</summary>
public sealed record ProvisioningCommand(
    ProvisioningOperation Operation,
    string Email,
    string? Name,
    bool AllowAdditionalAdmin);

/// <summary>
/// Parses the tool's arguments.
/// </summary>
/// <remarks>
/// <b>A password is never accepted on the command line</b> (D117 guardrail): arguments end up in shell
/// history, process listings and CI logs. Any option that looks like a password is refused with a
/// usage error before anything else happens — it is not silently ignored, so an operator who tried
/// learns at once that the value went nowhere. The password is read from standard input instead.
/// </remarks>
public static class ProvisioningCommandLine
{
    public const string ProvisionAdminVerb = "provision-admin";
    public const string ResetAdminPasswordVerb = "reset-admin-password";

    public const string Usage =
        """
        RenoTrack account provisioning (D117)

          provision-admin --email <address> --name <display name> [--additional-admin]
              Creates an Admin account. Refused when any Admin account already exists, unless
              --additional-admin is given.

          reset-admin-password --email <address>
              Replaces an Admin's password with a temporary one that must be changed at next login,
              and ends every session the account holds.

        The connection string is read from the environment variable ConnectionStrings__RenoTrackDb.
        The password is never an argument: it is prompted for (twice, hidden) or read from the first
        line of standard input when input is redirected.
        The database must already be migrated and initialized; this tool only verifies it.
        """;

    public static bool TryParse(string[] args, out ProvisioningCommand? command, out string? error)
    {
        command = null;
        error = null;

        if (args.Length == 0)
        {
            error = "No operation given.";
            return false;
        }

        // The verb itself contains "password"; every other argument is checked.
        foreach (var argument in args.Skip(1))
        {
            if (argument.Contains("password", StringComparison.OrdinalIgnoreCase)
                || argument.Contains("passwd", StringComparison.OrdinalIgnoreCase)
                || argument.Equals("-p", StringComparison.Ordinal))
            {
                error = "Passwords are never accepted as arguments. Run the command without one: you will be " +
                        "prompted, or pipe the password on standard input.";
                return false;
            }
        }

        ProvisioningOperation operation;
        switch (args[0])
        {
            case ProvisionAdminVerb:
                operation = ProvisioningOperation.ProvisionAdmin;
                break;
            case ResetAdminPasswordVerb:
                operation = ProvisioningOperation.ResetAdminPassword;
                break;
            default:
                error = $"Unknown operation '{args[0]}'.";
                return false;
        }

        string? email = null;
        string? name = null;
        var additionalAdmin = false;

        for (var index = 1; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--email" when index + 1 < args.Length:
                    email = args[++index].Trim();
                    break;
                case "--name" when index + 1 < args.Length:
                    name = args[++index].Trim();
                    break;
                case "--additional-admin":
                    additionalAdmin = true;
                    break;
                default:
                    error = $"Unrecognised or incomplete argument '{args[index]}'.";
                    return false;
            }
        }

        if (string.IsNullOrWhiteSpace(email) || !email.Contains('@'))
        {
            error = "--email <address> is required.";
            return false;
        }

        if (operation == ProvisioningOperation.ProvisionAdmin && string.IsNullOrWhiteSpace(name))
        {
            error = "--name <display name> is required for provision-admin.";
            return false;
        }

        if (operation == ProvisioningOperation.ResetAdminPassword && (name is not null || additionalAdmin))
        {
            error = "reset-admin-password takes --email only.";
            return false;
        }

        command = new ProvisioningCommand(operation, email, name, additionalAdmin);
        return true;
    }
}
