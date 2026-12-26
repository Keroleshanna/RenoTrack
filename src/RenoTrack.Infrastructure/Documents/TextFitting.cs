using PdfSharp.Drawing;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// Measures text in the documents' own font, which MigraDoc offers no way to ask for: where a text will
/// break, and how small it must be to stand on one line.
/// </summary>
internal static class TextFitting
{
    /// <summary>The lines <paramref name="text"/> takes at this width, broken between words as MigraDoc breaks them.</summary>
    public static List<string> Wrap(string text, double width, double size, bool bold)
    {
        using var context = MeasureContext();
        var font = Font(size, bold);
        var lines = new List<string>();
        var line = string.Empty;

        foreach (var word in text.Split(' ', StringSplitOptions.RemoveEmptyEntries))
        {
            var longer = line.Length == 0 ? word : $"{line} {word}";
            if (line.Length > 0 && context.MeasureString(longer, font).Width > width)
            {
                lines.Add(line);
                line = word;
            }
            else
            {
                line = longer;
            }
        }

        lines.Add(line);
        return lines;
    }

    /// <summary>
    /// <paramref name="size"/>, or the smaller size at which the text fits one line. Never below
    /// <paramref name="smallest"/>: past that it wraps, which stays readable.
    /// </summary>
    public static double SizeFor(string text, double width, double size, double smallest, bool bold = false)
    {
        using var context = MeasureContext();
        var needed = context.MeasureString(text, Font(size, bold)).Width;
        return needed <= width ? size : Math.Max(smallest, Math.Floor(size * width / needed * 10) / 10);
    }

    /// <summary>
    /// Breaks words that are longer than the column, which MigraDoc would print across the next one.
    /// </summary>
    public static string BreakLongWords(string text, double width, double size, bool bold)
    {
        using var context = MeasureContext();
        var font = Font(size, bold);
        return string.Join(' ', text.Split(' ').SelectMany(word => Pieces(word)));

        IEnumerable<string> Pieces(string word)
        {
            while (word.Length > 1 && context.MeasureString(word, font).Width > width)
            {
                var length = word.Length - 1;
                while (length > 1 && context.MeasureString(word[..length], font).Width > width)
                {
                    length--;
                }

                // Never between the two halves of one character.
                if (char.IsHighSurrogate(word[length - 1]) && length > 1)
                {
                    length--;
                }

                yield return word[..length];
                word = word[length..];
            }

            yield return word;
        }
    }

    private static XGraphics MeasureContext() =>
        XGraphics.CreateMeasureContext(new XSize(1000, 1000), XGraphicsUnit.Point, XPageDirection.Downwards);

    private static XFont Font(double size, bool bold) =>
        new(EmbeddedFontResolver.FontFamily, size, bold ? XFontStyleEx.Bold : XFontStyleEx.Regular);
}
