using RenoTrack.Infrastructure.Identity;

namespace RenoTrack.Infrastructure.Tests.Identity;

public sealed class JwtOptionsTests
{
    private static JwtOptions With(string key) => new() { Issuer = "issuer", Audience = "audience", SigningKey = key };

    [Fact]
    public void A_random_key_is_accepted() => With("q3Vt8LxZ0pRk5WmYc7Nd2JhGf9SbTe4U").Validate();

    /// <summary>D146: long enough is not the same as hard to guess, and the message never repeats the key.</summary>
    [Theory]
    [InlineData("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")]
    [InlineData("changemechangemechangemechangemechangeme")]
    [InlineData("too-short")]
    public void A_guessable_key_is_refused_naming_the_setting_only(string key)
    {
        var error = Assert.Throws<InvalidOperationException>(() => With(key).Validate());

        Assert.Contains("Jwt:SigningKey", error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(key, error.Message, StringComparison.Ordinal);
    }
}
