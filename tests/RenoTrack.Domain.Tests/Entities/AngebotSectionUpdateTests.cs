using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;

namespace RenoTrack.Domain.Tests.Entities;

/// <summary>Renaming and moving a section (D131), and the text and quantity limits of what is in it.</summary>
public class AngebotSectionUpdateTests
{
    private static Angebot WithSections(params string[] titles)
    {
        var angebot = Angebot.Create(1, null, "ANG-2026-00001", 9);
        foreach (var title in titles)
        {
            // Every section added with the same number, as the old Dashboard could produce.
            angebot.AddSection(title, 1);
        }

        return angebot;
    }

    private static string[] InOrder(Angebot angebot) =>
        [.. angebot.Sections.OrderBy(s => s.SortOrder).Select(s => $"{s.SortOrder} {s.Title}")];

    [Theory]
    [InlineData(1, "1 Neu", "2 A", "3 B")]
    [InlineData(2, "1 A", "2 Neu", "3 B")]
    [InlineData(3, "1 A", "2 B", "3 Neu")]
    [InlineData(99, "1 A", "2 B", "3 Neu")]
    public void UpdateSection_RenamesAndRenumbersEverySection(int position, params string[] expected)
    {
        var angebot = WithSections("A", "B", "C");

        angebot.UpdateSection(angebot.Sections[2], "  Neu ", position);

        Assert.Equal(expected, InOrder(angebot));
    }

    [Fact]
    public void UpdateSection_KeepsTheLinesAndTheMoney()
    {
        var angebot = WithSections("A", "B");
        var section = angebot.Sections[0];
        angebot.AddItemToSection(section, "Fliesen", 10m, ItemUnit.SquareMeter(), Money.FromExact(45.50m), VatRate.Standard);
        var gross = angebot.GrossTotal;

        angebot.UpdateSection(section, "Bad", 2);

        Assert.Single(section.Items);
        Assert.Equal(gross, angebot.GrossTotal);
    }

    [Fact]
    public void UpdateSection_RefusesASectionOfAnotherAngebot()
    {
        var angebot = WithSections("A");
        var foreign = WithSections("B").Sections[0];

        Assert.Throws<InvalidOperationException>(() => angebot.UpdateSection(foreign, "X", 1));
    }

    [Theory]
    [InlineData("", 1)]
    [InlineData("  ", 1)]
    [InlineData("Bad", 0)]
    public void UpdateSection_RefusesAnEmptyTitleOrAPositionBelowOne(string title, int position)
    {
        var angebot = WithSections("A");

        Assert.ThrowsAny<ArgumentException>(() => angebot.UpdateSection(angebot.Sections[0], title, position));
    }

    [Fact]
    public void ATitleLongerThanTheColumnIsRefused()
    {
        var angebot = WithSections("A");
        var tooLong = new string('x', AngebotSection.MaxTitleLength + 1);

        Assert.Throws<ArgumentException>(() => angebot.AddSection(tooLong, 1));
        Assert.Throws<ArgumentException>(() => angebot.UpdateSection(angebot.Sections[0], tooLong, 1));
    }

    /// <summary>
    /// The column keeps two decimals. A third used to be rounded away on save while the stored total had
    /// been calculated with it: 1.005 × 1000 € is 1005 €, but the saved line said 1.01 × 1000 €.
    /// </summary>
    [Fact]
    public void AQuantityWithAThirdDecimalIsRefusedInsteadOfSilentlyRounded()
    {
        var angebot = WithSections("A");
        var section = angebot.Sections[0];

        void Add(decimal quantity) => angebot.AddItemToSection(
            section, "Estrich", quantity, ItemUnit.SquareMeter(), Money.FromExact(1000m), VatRate.Standard);

        Assert.Throws<ArgumentException>(() => Add(1.005m));
        Add(1.25m);
        Add(1.500m);
        Assert.Throws<ArgumentException>(() => angebot.UpdateItem(
            section, section.Items[0], "Estrich", 1.005m, ItemUnit.SquareMeter(), Money.FromExact(1000m), VatRate.Standard));
    }
}
