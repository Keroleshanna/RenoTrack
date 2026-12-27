using System.Text;
using RenoTrack.Api.Branding;

namespace RenoTrack.Api.Tests.Branding;

public sealed class CompanyBrandingTests : IDisposable
{
    private readonly string _path = Path.GetTempFileName();

    public void Dispose() => File.Delete(_path);

    [Theory]
    [InlineData("<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>")]
    [InlineData("")]
    public void A_file_that_is_no_accepted_picture_is_not_served(string content)
    {
        File.WriteAllBytes(_path, Encoding.UTF8.GetBytes(content));

        var branding = CompanyBranding.Load(new BrandingOptions { CompanyName = "Alpha Bau", LogoPath = _path });

        Assert.Null(branding.Logo);
        Assert.Contains("Branding:LogoPath", Assert.Single(branding.Problems), StringComparison.Ordinal);
        Assert.Equal("Alpha Bau", branding.CompanyName);
    }

    [Fact]
    public void A_missing_or_oversized_file_is_reported_and_does_not_stop_the_start()
    {
        File.WriteAllBytes(_path, [0xFF, 0xD8, 0xFF, .. new byte[CompanyBranding.MaxImageBytes]]);

        Assert.Single(CompanyBranding.Load(new BrandingOptions { LogoPath = _path }).Problems);
        Assert.Single(CompanyBranding.Load(new BrandingOptions { LogoPath = _path + ".missing" }).Problems);
    }

    [Fact]
    public void An_unusable_icon_is_named_by_its_own_key_and_leaves_the_logo_alone()
    {
        File.WriteAllBytes(_path, [0xFF, 0xD8, 0xFF, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

        var branding = CompanyBranding.Load(new BrandingOptions { LogoPath = _path, IconPath = _path + ".missing" });

        Assert.NotNull(branding.Logo);
        Assert.Null(branding.Icon);
        Assert.Contains("Branding:IconPath", Assert.Single(branding.Problems), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Alpha\nBau")]
    [InlineData("0123456789012345678901234567890123456789012345678901234567890")]
    public void A_name_that_cannot_be_shown_on_one_line_is_refused(string name)
    {
        var error = Assert.Throws<InvalidOperationException>(
            () => CompanyBranding.Load(new BrandingOptions { CompanyName = name }));

        Assert.Contains("Branding:CompanyName", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Nothing_configured_is_a_finished_state() =>
        Assert.Empty(CompanyBranding.Load(new BrandingOptions()).Problems);
}
