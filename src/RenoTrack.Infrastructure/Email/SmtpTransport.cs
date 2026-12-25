using MailKit.Net.Smtp;
using MailKit.Security;
using MimeKit;

namespace RenoTrack.Infrastructure.Email;

/// <summary>
/// The one way a message leaves this system (D68). Shared by the application's notifications and the
/// operator's email check (D148), so a check that succeeds has used what the application will use.
/// </summary>
public static class SmtpTransport
{
    /// <summary>
    /// One connection per message. MailKit's <see cref="SmtpClient"/> is not thread-safe, and at this
    /// system's volume there is nothing to gain by pooling clients.
    ///
    /// <para><b>What is logged, and what must never be.</b> The notification type and a business
    /// identifier only. Never the recipient address (Lead/Customer personal data, Architecture §12),
    /// never the token, never the composed link, never the message body, never the SMTP credentials —
    /// <c>CLAUDE.md</c> §22, the same rule <see cref="LoggingNoOpEmailSender"/> already follows.</para>
    /// </summary>
    public static async Task SendAsync(EmailOptions options, MimeMessage message, CancellationToken cancellationToken)
    {
        using var client = new SmtpClient();

        try
        {
            await client.ConnectAsync(options.Host, options.Port, ToSocketOptions(options.SecurityMode), cancellationToken);

            // Only when both halves are configured (D6). An unauthenticated relay is a legitimate
            // deployment, and calling AuthenticateAsync with nothing to send would fail it.
            if (!string.IsNullOrWhiteSpace(options.Username) && !string.IsNullOrWhiteSpace(options.Password))
            {
                await client.AuthenticateAsync(options.Username, options.Password, cancellationToken);
            }

            await client.SendAsync(message, cancellationToken);
        }
        finally
        {
            // In a finally so a failed send still closes the connection, but swallowed so a
            // disconnect fault can never replace the original exception — that would hide the real
            // cause behind a secondary symptom. Not logged here: DeliverAsync reports the failure
            // that matters, and a second entry about the socket would only dilute it.
            if (client.IsConnected)
            {
                try
                {
                    await client.DisconnectAsync(quit: true, CancellationToken.None);
                }
                catch (Exception)
                {
                    // Nothing useful can be done about a failed disconnect: the message has either
                    // been accepted or it has not, and the connection is discarded either way.
                }
            }
        }
    }

    private static SecureSocketOptions ToSocketOptions(EmailSecurityMode mode) => mode switch
    {
        EmailSecurityMode.StartTls => SecureSocketOptions.StartTls,
        EmailSecurityMode.SslOnConnect => SecureSocketOptions.SslOnConnect,
        EmailSecurityMode.None => SecureSocketOptions.None,

        // Unreachable while EmailSecurityMode has three members; present so adding a fourth without
        // handling it fails loudly here rather than silently selecting a weaker transport.
        _ => throw new InvalidOperationException($"Unsupported {nameof(EmailSecurityMode)} '{mode}'."),
    };
}
