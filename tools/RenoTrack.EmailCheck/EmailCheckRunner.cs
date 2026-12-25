using System.Net.Sockets;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.Extensions.Configuration;
using MimeKit;
using RenoTrack.Infrastructure.Email;

namespace RenoTrack.EmailCheck;

public static class EmailCheckExitCodes
{
    public const int Success = 0;
    public const int Usage = 1;
    public const int Configuration = 2;
    public const int NotSent = 3;
}

/// <summary>
/// Shows the deployment's mail settings and, when asked to, sends one fixed message with them (D148).
/// </summary>
/// <remarks>
/// <b>It can only write to the company itself.</b> The recipient must already be configured as an Admin recipient or
/// be the sender's own address; anything else is refused before a connection is opened. The password is never shown.
/// </remarks>
public sealed class EmailCheckRunner(IConfiguration configuration, TextWriter output, TextWriter error)
{
    public const string Usage =
        """
        RenoTrack email check (D148)

          (no arguments)      Shows the settings. Sends nothing.
          --to <address>      Sends one test message to that address. It must be one of Email:AdminRecipients
                              or Email:FromAddress.

        Reads the API's own settings from the environment: Email__Host, Email__Port, Email__SecurityMode,
        Email__Username, Email__Password, Email__FromAddress, Email__FromDisplayName, Email__ReplyToAddress,
        Email__AdminRecipients__0 and so on. Email__Enabled may still be false.
        """;

    public async Task<int> RunAsync(string[] args, CancellationToken cancellationToken)
    {
        if (args is not ([] or ["--to", _]))
        {
            error.WriteLine(Usage);
            return EmailCheckExitCodes.Usage;
        }

        EmailOptions options;
        try
        {
            options = EmailOptions.FromConfiguration(configuration);
            options.Validate();
        }
        catch (InvalidOperationException exception)
        {
            error.WriteLine(exception.Message);
            return EmailCheckExitCodes.Configuration;
        }

        Describe(options);

        if (args.Length == 0)
        {
            output.WriteLine();
            output.WriteLine("Nothing was sent. Send one test message with --to <address>.");
            return EmailCheckExitCodes.Success;
        }

        var allowed = options.AdminRecipients.Append(options.FromAddress);
        var recipient = allowed.FirstOrDefault(address => address.Equals(args[1].Trim(), StringComparison.OrdinalIgnoreCase));

        if (recipient is null)
        {
            error.WriteLine(
                "Refused: a test goes only to an address in Email:AdminRecipients or to Email:FromAddress, " +
                "never to a customer.");
            return EmailCheckExitCodes.Usage;
        }

        try
        {
            await SmtpTransport.SendAsync(options, CreateMessage(options, recipient), cancellationToken);
        }
        catch (Exception exception) when (Explain(exception) is { } explanation)
        {
            error.WriteLine($"Not sent. {explanation}");
            error.WriteLine($"The server or the network said: {exception.Message}");
            return EmailCheckExitCodes.NotSent;
        }

        output.WriteLine();
        output.WriteLine($"The mail server accepted the message for {recipient}.");
        output.WriteLine("Now check that it arrived in the inbox and not in the spam folder.");
        return EmailCheckExitCodes.Success;
    }

    private void Describe(EmailOptions options)
    {
        output.WriteLine($"Server:      {options.Host}:{options.Port} ({options.SecurityMode})");
        output.WriteLine($"Sign-in:     {(string.IsNullOrWhiteSpace(options.Username) ? "none" : options.Username)}");
        output.WriteLine($"Sender:      {options.FromDisplayName} <{options.FromAddress}>");
        output.WriteLine($"Reply-To:    {options.ReplyToAddress ?? "none"}");
        output.WriteLine($"Admin mail:  {string.Join(", ", options.AdminRecipients)}");
        output.WriteLine($"Enabled:     {(options.Enabled ? "yes" : "no, the application itself sends nothing yet")}");

        if (options.SecurityMode == EmailSecurityMode.None)
        {
            output.WriteLine("Warning:     the connection is not encrypted.");
        }
    }

    private static MimeMessage CreateMessage(EmailOptions options, string recipient)
    {
        var message = new MimeMessage
        {
            Subject = "RenoTrack: Test des E-Mail-Versands",
            Body = new TextPart("plain")
            {
                Text =
                    """
                    Diese E-Mail prüft, ob RenoTrack über das Postfach der Firma senden kann.

                    Sie wurde von Hand ausgelöst und ging nur an diese Adresse. Kein Kunde hat sie erhalten.

                    Umlaute und Sonderzeichen: ä ö ü ß € m²
                    """,
            },
        };
        message.From.Add(new MailboxAddress(options.FromDisplayName, options.FromAddress));
        message.To.Add(MailboxAddress.Parse(recipient));

        if (options.ReplyToAddress is not null)
        {
            message.ReplyTo.Add(MailboxAddress.Parse(options.ReplyToAddress));
        }

        return message;
    }

    /// <summary>What to look at, for the failures an operator can do something about.</summary>
    private static string? Explain(Exception exception) => exception switch
    {
        AuthenticationException =>
            "The sign-in was refused. Check Email:Username and Email:Password. Some providers no longer accept the " +
            "mailbox password: they need an app password or their own relay.",
        SslHandshakeException =>
            "No encrypted connection. Check that Email:Port and Email:SecurityMode belong together (587 StartTls, " +
            "465 SslOnConnect) and that the server's certificate is valid for Email:Host.",
        NotSupportedException =>
            "The server does not offer what the settings ask for. Check Email:SecurityMode and whether the server allows signing in.",
        SmtpCommandException { ErrorCode: SmtpErrorCode.SenderNotAccepted } =>
            "The server does not let this mailbox send as Email:FromAddress.",
        SmtpCommandException => "The server refused the message.",
        SocketException or IOException or TimeoutException or SmtpProtocolException or OperationCanceledException =>
            "The server cannot be reached. Check Email:Host, Email:Port and the firewall.",
        _ => null,
    };
}
