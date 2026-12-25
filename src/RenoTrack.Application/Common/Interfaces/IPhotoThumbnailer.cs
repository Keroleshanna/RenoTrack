namespace RenoTrack.Application.Common.Interfaces;

/// <summary>Makes the small picture the gallery shows in its grid (<b>D144</b>).</summary>
public interface IPhotoThumbnailer
{
    /// <summary>
    /// A small, upright JPEG of <paramref name="original"/>, or <see langword="null"/> when it cannot be
    /// made: a format this host cannot read, a damaged file, or a picture too large to decode safely.
    /// </summary>
    Task<byte[]?> CreateAsync(Stream original, CancellationToken cancellationToken);
}
