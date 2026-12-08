using System.Text;

namespace RenoTrack.AccountProvisioning;

/// <summary>Where the tool's password comes from — never the command line (D117).</summary>
public interface IPasswordSource
{
    /// <summary>
    /// Returns the new password, or <c>null</c> when none was supplied or the confirmation did not
    /// match. Never echoes it.
    /// </summary>
    string? ReadNewPassword();
}

/// <summary>
/// Reads the password from the console: hidden and entered twice when a person is typing, or the first
/// line of standard input when input is redirected (a pipe from a secret store in an automated step).
/// </summary>
public sealed class ConsolePasswordSource(TextWriter prompt) : IPasswordSource
{
    public string? ReadNewPassword()
    {
        if (Console.IsInputRedirected)
        {
            var line = Console.In.ReadLine();
            return string.IsNullOrEmpty(line) ? null : line;
        }

        var first = ReadHidden("New password: ");
        var second = ReadHidden("Repeat the new password: ");

        return string.IsNullOrEmpty(first) || first != second ? null : first;
    }

    private string ReadHidden(string label)
    {
        prompt.Write(label);

        var buffer = new StringBuilder();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);

            if (key.Key == ConsoleKey.Enter)
            {
                prompt.WriteLine();
                return buffer.ToString();
            }

            if (key.Key == ConsoleKey.Backspace)
            {
                if (buffer.Length > 0)
                {
                    buffer.Length--;
                }

                continue;
            }

            if (!char.IsControl(key.KeyChar))
            {
                buffer.Append(key.KeyChar);
            }
        }
    }
}
