using Microsoft.Extensions.Configuration;
using RenoTrack.EmailCheck;

// The same variables the API reads (Email__Host, Email__Password, ...), so what is checked is what will run.
var configuration = new ConfigurationBuilder().AddEnvironmentVariables().Build();

return await new EmailCheckRunner(configuration, Console.Out, Console.Error).RunAsync(args, CancellationToken.None);
