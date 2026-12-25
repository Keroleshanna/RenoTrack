using RenoTrack.Application.Common;

namespace RenoTrack.Application.Tests.Common;

public sealed class VisitMoveDetailsTests
{
    [Fact]
    public void What_is_written_is_what_is_read()
    {
        var (from, to) = (new DateTime(2026, 12, 1, 8, 30, 0), new DateTime(2026, 12, 3, 14, 0, 0));

        Assert.Equal("From=2026-12-01T08:30:00; To=2026-12-03T14:00:00", VisitMoveDetails.Format(from, to));
        Assert.Equal((from, to), VisitMoveDetails.Parse(VisitMoveDetails.Format(from, to)));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("From=; To=")]
    [InlineData("From=yesterday; To=2026-12-03T14:00:00")]
    [InlineData("Some other text")]
    public void Anything_else_is_no_move(string? details) => Assert.Null(VisitMoveDetails.Parse(details));
}
