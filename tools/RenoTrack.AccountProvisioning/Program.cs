using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using RenoTrack.AccountProvisioning;
using RenoTrack.Infrastructure.Identity;

// The Production account-provisioning tool (D117). See ProvisioningCommandLine.Usage and
// DEPLOYMENT_CONFIGURATION.md for where it sits in a deployment.

if (args.Length == 0 || args[0] is "--help" or "-h")
{
    Console.WriteLine(ProvisioningCommandLine.Usage);
    return args.Length == 0 ? ProvisioningExitCodes.Usage : ProvisioningExitCodes.Success;
}

if (!ProvisioningCommandLine.TryParse(args, out var command, out var parseError))
{
    Console.Error.WriteLine(parseError);
    Console.Error.WriteLine();
    Console.Error.WriteLine(ProvisioningCommandLine.Usage);
    return ProvisioningExitCodes.Usage;
}

// The same key the API reads, so one secret serves both. Never an argument: it holds credentials.
var connectionString = Environment.GetEnvironmentVariable("ConnectionStrings__RenoTrackDb");
if (string.IsNullOrWhiteSpace(connectionString))
{
    Console.Error.WriteLine("Set the environment variable ConnectionStrings__RenoTrackDb to the target database.");
    return ProvisioningExitCodes.Usage;
}

var services = new ServiceCollection();

// No logging provider is registered: nothing this process does is written to a log, which is the
// simplest way to guarantee a password never reaches one. Outcomes go to the console instead.
services.AddLogging();
services.AddSingleton<IHostEnvironment>(new ToolHostEnvironment(
    Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT") ?? Environments.Production));
services.AddAccountProvisioning(connectionString);

await using var provider = services.BuildServiceProvider(new ServiceProviderOptions
{
    ValidateOnBuild = true,
    ValidateScopes = true,
});

var runner = new AccountProvisioningRunner(provider, new ConsolePasswordSource(Console.Out), Console.Out, Console.Error);
return await runner.RunAsync(command!, CancellationToken.None);

namespace RenoTrack.AccountProvisioning
{
    /// <summary>The minimal host environment the shared Infrastructure services expect.</summary>
    internal sealed class ToolHostEnvironment(string environmentName) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = environmentName;
        public string ApplicationName { get; set; } = "RenoTrack.AccountProvisioning";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
