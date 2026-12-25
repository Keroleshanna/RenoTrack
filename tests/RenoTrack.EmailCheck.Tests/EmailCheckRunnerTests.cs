using System.Globalization;
using Microsoft.Extensions.Configuration;
using RenoTrack.Tests.Shared;

namespace RenoTrack.EmailCheck.Tests;

public sealed class EmailCheckRunnerTests
{
    private const string Password = "never-shown-4711";

    private static async Task<(int ExitCode, string Output)> RunAsync(
        int port, string[] args, params (string Key, string? Value)[] overrides)
    {
        var settings = new Dictionary<string, string?>
        {
            ["Email:Host"] = "127.0.0.1",
            ["Email:Port"] = port.ToString(CultureInfo.InvariantCulture),
            ["Email:SecurityMode"] = "None",
            ["Email:FromAddress"] = "angebote@alpha-bau.test",
            ["Email:FromDisplayName"] = "Alpha Bau",
            ["Email:AdminRecipients:0"] = "buero@alpha-bau.test",
        };
        foreach (var (key, value) in overrides)
        {
            settings[key] = value;
        }

        using var output = new StringWriter();
        var runner = new EmailCheckRunner(new ConfigurationBuilder().AddInMemoryCollection(settings).Build(), output, output);
        var exitCode = await runner.RunAsync(args, CancellationToken.None);
        return (exitCode, output.ToString());
    }

    [Fact]
    public async Task Without_a_recipient_the_settings_are_shown_and_nothing_is_sent()
    {
        await using var server = new InProcessSmtpServer();

        var (exitCode, output) = await RunAsync(
            server.Port, [], ("Email:Username", "angebote@alpha-bau.test"), ("Email:Password", Password));

        Assert.Equal(EmailCheckExitCodes.Success, exitCode);
        Assert.Contains("Nothing was sent", output, StringComparison.Ordinal);
        Assert.DoesNotContain(Password, output, StringComparison.Ordinal);
        Assert.Equal(0, server.SessionCount);
    }

    [Theory]
    [InlineData("buero@alpha-bau.test")]
    [InlineData("BUERO@alpha-bau.test")]
    [InlineData("angebote@alpha-bau.test")]
    public async Task One_message_goes_to_a_company_address(string recipient)
    {
        await using var server = new InProcessSmtpServer();

        var (exitCode, output) = await RunAsync(server.Port, ["--to", recipient]);

        Assert.True(exitCode == EmailCheckExitCodes.Success, output);
        var message = Assert.Single(server.Messages);
        Assert.Contains("From: Alpha Bau <angebote@alpha-bau.test>", message, StringComparison.Ordinal);
        Assert.Contains($"To: {recipient}", message, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(1, server.Commands.Count(command => command.StartsWith("RCPT TO", StringComparison.OrdinalIgnoreCase)));
    }

    [Fact]
    public async Task An_address_that_is_not_the_companys_is_refused_before_connecting()
    {
        await using var server = new InProcessSmtpServer();

        var (exitCode, output) = await RunAsync(server.Port, ["--to", "kunde@example.com"]);

        Assert.Equal(EmailCheckExitCodes.Usage, exitCode);
        Assert.Contains("never to a customer", output, StringComparison.Ordinal);
        Assert.Equal(0, server.SessionCount);
    }

    [Fact]
    public async Task A_missing_setting_is_named()
    {
        var (exitCode, output) = await RunAsync(25, [], ("Email:Host", null));

        Assert.Equal(EmailCheckExitCodes.Configuration, exitCode);
        Assert.Contains("Email:Host", output, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_refused_message_is_reported_as_not_sent()
    {
        await using var server = new InProcessSmtpServer(failEveryMessage: true);

        var (exitCode, output) = await RunAsync(server.Port, ["--to", "buero@alpha-bau.test"]);

        Assert.Equal(EmailCheckExitCodes.NotSent, exitCode);
        Assert.Contains("Not sent. The server refused", output, StringComparison.Ordinal);
    }

    [Fact]
    public async Task An_unreachable_server_is_explained()
    {
        int port;
        await using (var server = new InProcessSmtpServer())
        {
            port = server.Port;
        }

        var (exitCode, output) = await RunAsync(port, ["--to", "buero@alpha-bau.test"]);

        Assert.Equal(EmailCheckExitCodes.NotSent, exitCode);
        Assert.Contains("cannot be reached", output, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("--to")]
    [InlineData("buero@alpha-bau.test")]
    [InlineData("--password", "x")]
    public async Task Anything_else_is_a_usage_error(params string[] args) =>
        Assert.Equal(EmailCheckExitCodes.Usage, (await RunAsync(25, args)).ExitCode);
}
