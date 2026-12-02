namespace Mechware.Infrastructure.Orders;

/// <summary>A re-encoded photo: a baseline JPEG and its pixel size.</summary>
public sealed record ReencodedPhoto(byte[] Jpeg, int Width, int Height);

/// <summary>
/// F2.2: a return photo is re-encoded by <see cref="ImageReencoding"/> (shared with product images): only the pixels travel, as a
/// fresh JPEG with no EXIF, GPS or other metadata; the orientation is applied, transparency flattened onto white, the longest edge
/// cut to <see cref="MaxEdge"/>, and a picture larger than <see cref="MaxPixels"/> is refused before its pixels are decoded.
/// </summary>
public static class ReturnPhotoImage
{
    public const int MaxEdge = 2560;
    public const long MaxPixels = 50_000_000;
    public const int MaxSide = 16_384;
    public const int Quality = 85;

    public static ReencodedPhoto Reencode(byte[] upload)
    {
        var image = ImageReencoding.Reencode(upload, MaxEdge, Quality, MaxSide, MaxPixels,
            $"The photo is too large; at most {MaxPixels / 1_000_000} megapixels.",
            "The photo could not be read; it may be damaged or cut short.");
        return new ReencodedPhoto(image.Jpeg, image.Width, image.Height);
    }
}
