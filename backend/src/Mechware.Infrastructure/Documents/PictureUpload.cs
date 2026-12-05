using System.Security.Cryptography;
using Mechware.Application.Catalog;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;

namespace Mechware.Infrastructure.Documents;

/// <summary>A picture upload that passed the cheap checks (size, first bytes, name, pixel size), with the SHA-256 of what arrived.</summary>
internal sealed record CheckedPicture(byte[] Upload, string Sha256);

/// <summary>
/// The owner-independent steps of a staff picture upload (C10.4a), shared by product pictures and the company-profile ribbon:
/// at most <see cref="ProductImageRules.MaxUploadBytes"/> counted as it arrives; the first bytes say JPEG, PNG or WebP; a name with
/// an extension agrees; each side within <see cref="ProductImageRules.MinSide"/>..<see cref="ProductImageRules.MaxSide"/>; the
/// malware scan is clean (unavailable = refused with 503); and the server's own JPEG (<see cref="ImageReencoding"/>) plus a small
/// copy. Owner-specific checks (duplicate, room) run between <see cref="ReadAsync"/> and <see cref="ScanAsync"/>.
/// </summary>
internal static class PictureUpload
{
    public const int FullEdge = 2000;
    public const int ThumbEdge = 480;
    public const string InfectedMessage = "This file contains a virus and was not saved.";
    public const string Unreadable = "The picture could not be read. It may be damaged or only partly uploaded.";
    private const long MaxPixels = (long)ProductImageRules.MaxSide * ProductImageRules.MaxSide;

    /// <summary>Size (counted), type (first bytes), name and pixel size; nothing is decoded beyond the header.</summary>
    public static async Task<CheckedPicture> ReadAsync(string? fileName, Stream content, CancellationToken ct)
    {
        var (upload, type) = await ReadCheckedAsync(content, ct);
        if (!ProductImageRules.NameAgrees(fileName, type))
            throw new ValidationException("file", "The file name does not match the picture inside. Use a .jpg, .png or .webp file.");

        var (width, height) = ImageReencoding.ReadSize(upload, Unreadable);
        if (ProductImageRules.SizeProblem(width, height) is { } problem) throw new ValidationException("file", problem);

        return new CheckedPicture(upload, Convert.ToHexStringLower(SHA256.HashData(upload)));
    }

    /// <summary>
    /// The malware scan, fail closed: unavailable is a 503 <c>SCAN_UNAVAILABLE</c>, infected a 400. <paramref name="logRefusal"/>
    /// is called before either is thrown, so each caller logs with its own context.
    /// </summary>
    public static async Task ScanAsync(IVirusScanner scanner, byte[] upload, Action<ScanResult> logRefusal, CancellationToken ct)
    {
        using var scanned = new MemoryStream(upload, writable: false);
        var scan = await scanner.ScanAsync(scanned, ct);
        if (scan.Outcome == ScanOutcome.Clean) return;

        logRefusal(scan);
        if (scan.Outcome == ScanOutcome.Infected) throw new ValidationException("file", InfectedMessage);
        throw new ServiceUnavailableException("SCAN_UNAVAILABLE", "The picture could not be checked for viruses, so it was not saved. Try again in a few minutes.");
    }

    /// <summary>The server's own JPEG (longest edge <see cref="FullEdge"/>, no metadata) and its listing copy (<see cref="ThumbEdge"/>).</summary>
    public static PreparedImage Reencode(CheckedPicture picture)
    {
        var full = ReencodeOnly(picture, FullEdge);
        var thumb = ImageReencoding.Reencode(full.Jpeg, ThumbEdge, 80, ProductImageRules.MaxSide, MaxPixels, Unreadable, Unreadable);
        return new PreparedImage(picture.Sha256, full.Jpeg, full.Width, full.Height, thumb.Jpeg);
    }

    /// <summary>Only the server's own JPEG (no metadata), longest edge <paramref name="maxEdge"/>; no small copy (the hero poster).</summary>
    public static ReencodedImage ReencodeOnly(CheckedPicture picture, int maxEdge) =>
        ImageReencoding.Reencode(picture.Upload, maxEdge, 85, ProductImageRules.MaxSide, MaxPixels,
            ProductImageRules.SizeProblem(int.MaxValue, int.MaxValue)!, Unreadable);

    /// <summary>A signature as it may be logged: no line breaks (log forging).</summary>
    public static string? LoggableSignature(ScanResult scan) => scan.Signature?.Replace("\r", string.Empty).Replace("\n", string.Empty);

    /// <summary>Counts what arrives and checks the first bytes as soon as they are in, so a wrong file is not read to the end.</summary>
    private static async Task<(byte[] Upload, ProductImageType Type)> ReadCheckedAsync(Stream source, CancellationToken ct)
    {
        using var buffer = new MemoryStream();
        byte[] chunk = new byte[81920];
        var type = ProductImageType.Unknown;
        int read;
        while ((read = await source.ReadAsync(chunk, ct)) > 0)
        {
            if (buffer.Length + read > ProductImageRules.MaxUploadBytes)
                throw new PayloadTooLargeException("FILE_TOO_LARGE", $"The picture is too large. The limit is {ProductImageRules.MaxUploadBytes / (1024 * 1024)} MB.");
            buffer.Write(chunk, 0, read);
            if (type == ProductImageType.Unknown && buffer.Length >= ProductImageRules.HeadLength)
                type = CheckType(buffer.GetBuffer().AsSpan(0, ProductImageRules.HeadLength));
        }

        if (buffer.Length == 0) throw new ValidationException("file", "The file is empty.");
        if (type == ProductImageType.Unknown) type = CheckType(buffer.GetBuffer().AsSpan(0, (int)buffer.Length));
        return (buffer.ToArray(), type);
    }

    private static ProductImageType CheckType(ReadOnlySpan<byte> head)
    {
        var type = ProductImageRules.Detect(head);
        return type != ProductImageType.Unknown ? type
            : throw new ValidationException("file", "Only JPEG, PNG or WebP pictures can be used.");
    }
}
