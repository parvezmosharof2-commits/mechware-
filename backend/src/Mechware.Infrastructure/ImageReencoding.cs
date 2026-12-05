using Mechware.Domain.Common.Exceptions;
using SkiaSharp;

namespace Mechware.Infrastructure;

/// <summary>A re-encoded picture: a baseline JPEG and its pixel size.</summary>
public sealed record ReencodedImage(byte[] Jpeg, int Width, int Height);

/// <summary>
/// Shared by return photos (F2.2) and product images (C10.4a). The upload is decoded (SkiaSharp, already used for the PDFs) and only
/// its pixels are drawn into a new picture, which is encoded as a fresh JPEG. Nothing of the original file travels: no EXIF (camera,
/// time, GPS), no XMP/IPTC, no ICC profile, no comments, no trailing bytes. The EXIF orientation is applied to the pixels first, so a
/// portrait phone photo stays upright without its tag; transparency is flattened onto white; the longest edge is cut to the given
/// maximum. A picture larger than the given limits is refused before its pixels are decoded (a small file can claim a huge canvas).
/// </summary>
public static class ImageReencoding
{
    /// <summary>The pixel size the file's header claims, without decoding the pixels.</summary>
    public static (int Width, int Height) ReadSize(byte[] upload, string unreadableMessage)
    {
        using var encoded = SKData.CreateCopy(upload);
        using var codec = SKCodec.Create(encoded) ?? throw new ValidationException("file", unreadableMessage);
        return (codec.Info.Width, codec.Info.Height);
    }

    public static ReencodedImage Reencode(byte[] upload, int maxEdge, int quality, int maxSide, long maxPixels,
        string tooLargeMessage, string unreadableMessage)
    {
        ValidationException Unreadable() => new("file", unreadableMessage);

        using var encoded = SKData.CreateCopy(upload);
        using var codec = SKCodec.Create(encoded) ?? throw Unreadable();
        var info = codec.Info;
        if (info.Width <= 0 || info.Height <= 0) throw Unreadable();
        if (info.Width > maxSide || info.Height > maxSide || (long)info.Width * info.Height > maxPixels)
            throw new ValidationException("file", tooLargeMessage);

        // Decode at the smallest size the codec offers that is still about the target (JPEG scales by eighths while decoding).
        float wanted = Math.Min(1f, maxEdge / (float)Math.Max(info.Width, info.Height));
        var size = codec.GetScaledDimensions(wanted);
        if (size.Width <= 0 || size.Height <= 0) size = info.Size;
        var decodeInfo = new SKImageInfo(size.Width, size.Height, SKColorType.Rgba8888, SKAlphaType.Premul);
        using var decoded = new SKBitmap(decodeInfo);
        if (codec.GetPixels(decodeInfo, decoded.GetPixels()) != SKCodecResult.Success) throw Unreadable();

        var origin = codec.EncodedOrigin;
        bool swap = origin is SKEncodedOrigin.LeftTop or SKEncodedOrigin.RightTop or SKEncodedOrigin.RightBottom or SKEncodedOrigin.LeftBottom;
        int w = decoded.Width, h = decoded.Height;
        int orientedW = swap ? h : w, orientedH = swap ? w : h;
        double scale = Math.Min(1d, maxEdge / (double)Math.Max(orientedW, orientedH));
        int outW = Math.Max(1, (int)Math.Round(orientedW * scale)), outH = Math.Max(1, (int)Math.Round(orientedH * scale));

        using var output = new SKBitmap(new SKImageInfo(outW, outH, SKColorType.Rgba8888, SKAlphaType.Opaque));
        using (var canvas = new SKCanvas(output))
        {
            canvas.Clear(SKColors.White);
            canvas.Scale(outW / (float)orientedW, outH / (float)orientedH);
            Orient(canvas, origin, w, h);
            using var image = SKImage.FromBitmap(decoded);
            canvas.DrawImage(image, 0, 0, new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        }

        using var data = output.Encode(SKEncodedImageFormat.Jpeg, quality) ?? throw Unreadable();
        return new ReencodedImage(data.ToArray(), outW, outH);
    }

    /// <summary>Maps the stored pixels (w × h) to the upright picture the EXIF orientation describes.</summary>
    private static void Orient(SKCanvas canvas, SKEncodedOrigin origin, int w, int h)
    {
        switch (origin)
        {
            case SKEncodedOrigin.TopRight: canvas.Translate(w, 0); canvas.Scale(-1, 1); break;
            case SKEncodedOrigin.BottomRight: canvas.Translate(w, h); canvas.RotateDegrees(180); break;
            case SKEncodedOrigin.BottomLeft: canvas.Translate(0, h); canvas.Scale(1, -1); break;
            case SKEncodedOrigin.LeftTop: canvas.Scale(-1, 1); canvas.RotateDegrees(90); break;   // (x, y) → (y, x)
            case SKEncodedOrigin.RightTop: canvas.Translate(h, 0); canvas.RotateDegrees(90); break;
            case SKEncodedOrigin.RightBottom: canvas.Translate(h, w); canvas.Scale(1, -1); canvas.RotateDegrees(90); break;
            case SKEncodedOrigin.LeftBottom: canvas.Translate(0, w); canvas.RotateDegrees(270); break;
        }
    }
}
