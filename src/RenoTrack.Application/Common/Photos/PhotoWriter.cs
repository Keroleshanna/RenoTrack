using Microsoft.Extensions.Logging;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Common.Photos;

/// <summary>Stores a photo's file together with the row that names it, as far as that is possible.</summary>
/// <remarks>
/// A file and a row can never be written atomically. The file goes first: the reverse would trade an
/// unused file nobody sees for a row pointing at a file that was never written, which is visible breakage
/// every time the photo is shown. When the commit then fails, the file is removed again, best effort, and
/// the original failure is what the caller sees. A crash between the two steps still leaves a file behind.
/// </remarks>
public sealed class PhotoWriter(IFileStorage fileStorage, IUnitOfWork unitOfWork, ILogger<PhotoWriter> logger)
{
    /// <summary>
    /// Writes the files, then commits. The rows must already be on their aggregate, so that its own guards
    /// have run before any file is written (CLAUDE.md §12).
    /// </summary>
    public async Task SaveAsync(
        IReadOnlyCollection<(string FileUrl, Func<CancellationToken, Task<Stream>> Open)> files,
        CancellationToken cancellationToken)
    {
        var written = new List<string>();

        try
        {
            foreach (var (fileUrl, open) in files)
            {
                await using var content = await open(cancellationToken);
                await fileStorage.SaveAsync(content, fileUrl, cancellationToken);
                written.Add(fileUrl);
            }

            await unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch
        {
            foreach (var fileUrl in written)
            {
                await RemoveAsync(fileUrl);
            }

            throw;
        }
    }

    /// <summary>Removes a file nobody refers to any more. Never fails: the worst case is an unused file.</summary>
    public async Task RemoveAsync(string fileUrl)
    {
        try
        {
            await fileStorage.DeleteAsync(fileUrl, CancellationToken.None);
        }
        catch (Exception failure)
        {
            logger.LogError(failure, "Failed to remove {FileUrl}; it is now an unused file.", fileUrl);
        }
    }
}
