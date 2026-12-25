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
        Assert.Contains("Branding:LogoPath", branding.LogoProblem, StringComparison.Ordinal);
        Assert.Equal("Alpha Bau", branding.CompanyName);
    }

    [Fact]
    public void A_missing_or_oversized_file_is_reported_and_does_not_stop_the_start()
    {
        File.WriteAllBytes(_path, [0xFF, 0xD8, 0xFF, .. new byte[CompanyBranding.MaxLogoBytes]]);

        Assert.NotNull(CompanyBranding.Load(new BrandingOptions { LogoPath = _path }).LogoProblem);
        Assert.NotNull(CompanyBranding.Load(new BrandingOptions { LogoPath = _path + ".missing" }).LogoProblem);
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
        Assert.Null(CompanyBranding.Load(new BrandingOptions()).LogoProblem);
}
