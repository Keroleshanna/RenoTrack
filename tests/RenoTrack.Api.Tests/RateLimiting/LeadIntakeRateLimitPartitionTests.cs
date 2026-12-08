using System.Net;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Api.RateLimiting;
using RenoTrack.Api.Security;

namespace RenoTrack.Api.Tests.RateLimiting;

/// <summary>
/// The contact form's partition with real connection addresses, which <c>TestServer</c> cannot
/// supply, and the intake key's startup rules (D118).
/// </summary>
public sealed class LeadIntakeRateLimitPartitionTests
{
    private const string Connection = "198.51.100.1";
    private const string Visitor = "203.0.113.7";

    // Obviously fictional, and valid in shape only.
    private static readonly string Key = new('k', LeadIntakeOptions.MinimumKeyLength);
    private static readonly string WrongKey = new('w', LeadIntakeOptions.MinimumKeyLength);

    private static string PartitionFor(string? configuredKey, string? suppliedKey, params string[] visitor)
    {
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse(Connection);

        if (suppliedKey is not null)
        {
            context.Request.Headers[LeadIntakeOptions.KeyHeaderName] = suppliedKey;
        }

        if (visitor.Length > 0)
        {
            context.Request.Headers[LeadIntakeOptions.VisitorAddressHeaderName] = visitor;
        }

        return LeadIntakeRateLimitPartition.KeyFor(context, new LeadIntakeOptions(configuredKey));
    }

    [Fact]
    public void Without_a_valid_key_the_connection_address_is_the_partition()
    {
        Assert.Equal(Connection, PartitionFor(configuredKey: null, suppliedKey: null, Visitor));
        Assert.Equal(Connection, PartitionFor(configuredKey: null, Key, Visitor));
        Assert.Equal(Connection, PartitionFor(Key, suppliedKey: null, Visitor));
        Assert.Equal(Connection, PartitionFor(Key, WrongKey, Visitor));
    }

    [Fact]
    public void With_a_valid_key_the_visitor_address_is_the_partition()
    {
        Assert.NotEqual(PartitionFor(Key, Key, Visitor), PartitionFor(Key, Key, "203.0.113.8"));
        Assert.Equal(PartitionFor(Key, Key, "2001:db8::1"), PartitionFor(Key, Key, "2001:0DB8:0:0:0:0:0:1"));
    }

    /// <summary>A website that sends nothing usable shares one allowance; it never gets a fresh one.</summary>
    [Fact]
    public void With_a_valid_key_an_unusable_visitor_address_falls_back_to_the_connection()
    {
        var fallback = PartitionFor(Key, Key);

        Assert.Contains(Connection, fallback, StringComparison.Ordinal);
        Assert.Equal(fallback, PartitionFor(Key, Key, "not-an-address"));
        Assert.Equal(fallback, PartitionFor(Key, Key, $"{Visitor}, 203.0.113.8"));
        Assert.Equal(fallback, PartitionFor(Key, Key, Visitor, "203.0.113.8"));
    }

    /// <summary>The same address with and without the key is two buckets.</summary>
    [Fact]
    public void Submissions_with_and_without_the_key_never_share_a_partition() =>
        Assert.NotEqual(PartitionFor(Key, WrongKey), PartitionFor(Key, Key, Connection));

    // ---- Startup ---------------------------------------------------------------

    [Fact]
    public void The_contact_form_policy_is_still_five_per_ten_minutes()
    {
        var options = new LeadIntakeRateLimitOptions();

        Assert.Equal(5, options.PermitLimit);
        Assert.Equal(TimeSpan.FromMinutes(10), options.Window);
    }

    [Theory]
    [InlineData("")]
    [InlineData("                                        ")]
    [InlineData("only-thirty-one-characters-long")]
    [InlineData("long-enough-but contains-a-space-inside")]
    [InlineData("long-enough-but-contains-an-ümlaut-inside")]
    [InlineData("long-enough-but-ends-with-a-line-break\n")]
    public void An_unusable_key_fails_startup_naming_the_setting_and_never_the_value(string key)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { [LeadIntakeOptions.WebsiteKeySetting] = key })
            .Build();

        var exception = Assert.Throws<InvalidOperationException>(
            () => new ServiceCollection().AddApiRateLimiting(configuration));

        Assert.Contains(LeadIntakeOptions.WebsiteKeySetting, exception.Message, StringComparison.Ordinal);
        Assert.True(
            string.IsNullOrWhiteSpace(key) || !exception.ToString().Contains(key.Trim(), StringComparison.Ordinal),
            "The refused key was published.");
    }

    [Fact]
    public void A_key_is_optional_and_a_minimum_length_key_is_accepted()
    {
        Assert.False(new LeadIntakeOptions(null).IsProtected);
        Assert.True(new LeadIntakeOptions(Key).IsProtected);
    }
}
