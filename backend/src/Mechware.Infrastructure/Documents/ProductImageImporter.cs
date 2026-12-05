using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Mechware.Application.Catalog;
using Mechware.Application.Identity;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Persistence;

namespace Mechware.Infrastructure.Documents;

/// <summary>
/// C10.4b bulk product pictures from a zip. The zip is treated as hostile: at most <see cref="MaxZipBytes"/> arrive (counted), at most
/// <see cref="MaxEntries"/> entries (read from the zip's end record before the zip is opened), at most <see cref="MaxTotalBytes"/> are
/// inflated in all and <see cref="ProductImageRules.MaxUploadBytes"/> per entry (both counted while inflating; the sizes the zip
/// declares are never trusted). Paths with <c>..</c>, a leading slash or a drive letter, symlinks, nested archives and anything that is
/// not a picture are refused entry by entry. Every picture then goes through <see cref="IProductImageService.PrepareAsync"/>, the
/// very same checks as a single upload (type by first bytes, name, pixels, duplicate, room, malware scan, re-encoding). A product gets
/// all of its pictures from the zip or none of them; a bad picture never blocks another product.
/// File names: <c>SKU.jpg</c> (position 1), <c>SKU_2.png</c>, <c>SKU-3.webp</c>; the SKU is matched without regard to case, and the
/// whole name is tried as a SKU first (so a SKU that ends in <c>-2</c> still works).
/// </summary>
public sealed partial class ProductImageImporter(
    MechwareDbContext db, IProductImageService images, ICurrentUserService user, TimeProvider clock) : IProductImageImporter
{
    public const long MaxZipBytes = ImageImportLimits.MaxZipBytes;
    public const int MaxEntries = ImageImportLimits.MaxEntries;
    public const long MaxTotalBytes = ImageImportLimits.MaxTotalBytes;
    public const int MaxIdempotencyKeyLength = 100;
    public const string CommittedAction = "catalog.images.import_committed";
    private const string ZipTooLarge = "ZIP_TOO_LARGE";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly string[] PictureExtensions = [".jpg", ".jpeg", ".png", ".webp"];
    private static readonly string[] ArchiveExtensions = [".zip", ".7z", ".rar", ".tar", ".gz", ".tgz", ".bz2", ".xz", ".jar"];

    [GeneratedRegex(@"^(?<sku>.+)[_-](?<n>\d{1,3})$", RegexOptions.CultureInvariant)]
    private static partial Regex Numbered();

    [GeneratedRegex(@"^[A-Za-z]:", RegexOptions.CultureInvariant)]
    private static partial Regex DriveLetter();

    public Task<ImageImportReport> DryRunAsync(Stream zip, CancellationToken ct = default) => RunAsync(zip, commit: false, null, ct);

    public async Task<ImageImportReport> CommitAsync(Stream zip, string? idempotencyKey, CancellationToken ct = default)
    {
        var actor = user.UserId ?? throw new UnauthorizedAccessException("Sign in to manage products.");
        if (idempotencyKey is not { Length: >= 8 and <= MaxIdempotencyKeyLength } || idempotencyKey.Any(c => c is <= ' ' or > '~'))
            throw new ValidationException("Idempotency-Key", $"The Idempotency-Key header is 8 to {MaxIdempotencyKeyLength} printable ASCII characters.");
        return await RunAsync(zip, commit: true, (actor, idempotencyKey), ct);
    }

    private async Task<ImageImportReport> RunAsync(Stream source, bool commit, (Guid Actor, string Key)? idem, CancellationToken ct)
    {
        byte[] bytes = await ReadZipAsync(source, ct);
        string hash = Convert.ToHexStringLower(SHA256.HashData(bytes));
        Guid runId = idem is { } i ? IdOf(i.Actor, i.Key) : Guid.Empty;
        if (commit && await ReplayAsync(runId, hash, ct) is { } replay) return replay;

        CheckEntryCount(bytes);
        using var stream = new MemoryStream(bytes, writable: false);
        ZipArchive archive;
        try { archive = new ZipArchive(stream, ZipArchiveMode.Read); }
        catch (InvalidDataException) { throw new ValidationException("file", "This is not a readable zip file."); }

        using (archive)
        {
            var report = await ProcessAsync(archive, commit, ct);
            if (commit)
            {
                db.ChangeTracker.Clear();
                db.AuditLogs.Add(new AuditLog(Guid.NewGuid(), idem!.Value.Actor, user.IpAddress, CommittedAction, "catalog_image_imports",
                    runId.ToString(), null, JsonSerializer.Serialize(new { RequestHash = hash, Report = report }, Json), user.CorrelationId,
                    clock.GetUtcNow().UtcDateTime));
                await db.SaveChangesAsync(ct);
            }

            return report;
        }
    }

    private async Task<ImageImportReport> ProcessAsync(ZipArchive archive, bool commit, CancellationToken ct)
    {
        var entries = archive.Entries;
        if (entries.Count > MaxEntries) throw TooMany();
        var results = new ImageImportEntry?[entries.Count];
        var candidates = new List<Candidate>();

        // 1. Read the names: ignore, refuse, or pick out the pictures.
        var named = new List<(int Index, ZipArchiveEntry Entry, string Display, string Stem)>();
        for (int i = 0; i < entries.Count; i++)
        {
            var entry = entries[i];
            string normal = entry.FullName.Replace('\\', '/');
            string display = Display(entry.FullName);
            string[] parts = normal.Split('/');
            string name = parts[^1];
            if (normal.EndsWith('/') || name.Length == 0 || parts.Contains("__MACOSX") || name.StartsWith('.'))
            {
                results[i] = new(display, null, null, null, null, ImageImportResult.Ignored, null, "Ignored (folder or hidden file).");
                continue;
            }

            if (parts.Contains("..") || normal.StartsWith('/') || DriveLetter().IsMatch(normal) || normal.Any(char.IsControl))
            {
                results[i] = Refused(display, "PATH_UNSAFE", "The file path is not allowed (it goes outside the zip). Nothing from it was read.");
                continue;
            }

            if (((entry.ExternalAttributes >>> 16) & 0xF000) == 0xA000)
            {
                results[i] = Refused(display, "SYMLINK", "Links inside a zip are not allowed.");
                continue;
            }

            string ext = Path.GetExtension(name).ToLowerInvariant();
            if (ArchiveExtensions.Contains(ext))
            {
                results[i] = Refused(display, "NESTED_ARCHIVE", "A zip inside a zip is not allowed. Put the pictures straight in the zip.");
                continue;
            }

            if (!PictureExtensions.Contains(ext))
            {
                results[i] = Refused(display, "NOT_A_PICTURE", "Only .jpg, .jpeg, .png or .webp pictures can be imported.");
                continue;
            }

            named.Add((i, entry, display, Path.GetFileNameWithoutExtension(name)));
        }

        // 2. Match names to SKUs (the whole name first, then "SKU" + "_" or "-" + number).
        var wanted = new HashSet<string>();
        foreach (var n in named)
        {
            wanted.Add(NormaliseSku(n.Stem));
            if (Numbered().Match(n.Stem) is { Success: true } m) wanted.Add(NormaliseSku(m.Groups["sku"].Value));
        }

        var skus = wanted.Count == 0
            ? []
            : (await (from v in db.ProductVariants.AsNoTracking()
                      join p in db.Products.AsNoTracking() on v.ProductId equals p.Id
                      where p.DeletedAtUtc == null && wanted.Contains(v.Sku.ToUpper())
                      select new { Sku = v.Sku.ToUpper(), ProductId = p.Id, Title = p.TitleEn }).ToListAsync(ct))
                .GroupBy(x => x.Sku, StringComparer.Ordinal)
                .ToDictionary(g => g.Key, g => (g.First().ProductId, g.First().Title), StringComparer.Ordinal);

        var taken = new HashSet<(string, int)>();
        foreach (var (index, entry, display, stem) in named)
        {
            string whole = NormaliseSku(stem);
            string? sku = null;
            int order = 1;
            if (skus.ContainsKey(whole)) sku = whole;
            else if (Numbered().Match(stem) is { Success: true } m && int.Parse(m.Groups["n"].Value) is var n and >= 1
                     && skus.ContainsKey(NormaliseSku(m.Groups["sku"].Value)))
            {
                sku = NormaliseSku(m.Groups["sku"].Value);
                order = n;
            }

            if (sku is null)
            {
                results[index] = Refused(display, "UNKNOWN_SKU", "No product has this SKU. Name the file after the SKU, for example ABC-100.jpg or ABC-100_2.png.");
                continue;
            }

            var (productId, title) = skus[sku];
            if (!taken.Add((sku, order)))
            {
                results[index] = Refused(display, "DUPLICATE_NUMBER", $"Another file in the zip already is picture {order} of {sku}.", sku, productId, title, order);
                continue;
            }

            candidates.Add(new Candidate(index, entry, display, Path.GetFileName(entry.FullName.Replace('\\', '/')), sku, productId, title, order));
        }

        // 3. One product at a time: every picture is checked; the product gets all of them or none.
        var budget = new InflateBudget();
        foreach (var group in candidates.GroupBy(c => c.ProductId))
        {
            var files = group.OrderBy(c => c.Order).ThenBy(c => c.Sku, StringComparer.Ordinal).ThenBy(c => c.Display, StringComparer.Ordinal).ToList();
            int existing = await db.ProductMedia.AsNoTracking().CountAsync(m => m.ProductId == group.Key && m.Type == MediaType.Image, ct);
            if (existing + files.Count > Product.MaxImages)
            {
                foreach (var c in files)
                    results[c.Index] = Refused(c, "PRODUCT_FULL", $"The product has {existing} picture(s) and the zip adds {files.Count}. A product can have at most {Product.MaxImages}.");
                continue;
            }

            var prepared = new List<(Candidate C, PreparedImage Image)>();
            var seen = new HashSet<string>();
            bool failed = false;
            foreach (var c in files)
            {
                try
                {
                    await using var inflated = c.Entry.Open();
                    using var counted = new BudgetStream(inflated, budget);
                    var image = await images.PrepareAsync(group.Key, c.Name, counted, ct);
                    if (!seen.Add(image.Sha256)) throw new ConflictException("IMAGE_EXISTS", "The same picture is in the zip twice for this product.");
                    prepared.Add((c, image));
                }
                catch (PayloadTooLargeException ex) when (ex.Code == ZipTooLarge) { throw; }
                catch (ServiceUnavailableException) { throw; }
                catch (OperationCanceledException) { throw; }
                catch (Exception ex) when (ex is DomainException or KeyNotFoundException or InvalidDataException or NotSupportedException or IOException)
                {
                    failed = true;
                    var (code, message) = Describe(ex);
                    results[c.Index] = Refused(c, code, message);
                }
            }

            if (failed)
            {
                foreach (var (c, _) in prepared)
                    results[c.Index] = Refused(c, "PRODUCT_SKIPPED", "Not added: another picture of this product was refused. A product gets all of its pictures from the zip or none.");
                continue;
            }

            if (commit)
            {
                try { await images.AddPreparedAsync(group.Key, [.. prepared.Select(p => p.Image)], bulk: true, ct); }
                catch (Exception ex) when (ex is DomainException and not ServiceUnavailableException or KeyNotFoundException)
                {
                    var (code, message) = Describe(ex);
                    foreach (var (c, _) in prepared) results[c.Index] = Refused(c, code, message);
                    continue;
                }
            }

            for (int p = 0; p < prepared.Count; p++)
            {
                var c = prepared[p].C;
                results[c.Index] = new(c.Display, c.Sku, c.ProductId, c.Title, c.Order, ImageImportResult.Add, null,
                    commit ? "Added." : "Will be added.");
            }
        }

        var list = results.Select(r => r!).ToList();
        int added = list.Count(r => r.Result == ImageImportResult.Add);
        return new ImageImportReport(commit, false, added, list.Count(r => r.Result == ImageImportResult.Refused),
            list.Count(r => r.Result == ImageImportResult.Ignored),
            list.Where(r => r.Result == ImageImportResult.Add).Select(r => r.ProductId).Distinct().Count(), list);
    }

    private async Task<ImageImportReport?> ReplayAsync(Guid runId, string hash, CancellationToken ct)
    {
        string entityId = runId.ToString();
        var stored = await db.AuditLogs.AsNoTracking().Where(a => a.Action == CommittedAction && a.EntityId == entityId)
            .Select(a => a.NewValuesJson).FirstOrDefaultAsync(ct);
        if (stored is null) return null;
        using var doc = JsonDocument.Parse(stored);
        if (doc.RootElement.GetProperty("requestHash").GetString() != hash)
            throw new ConflictException("IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used for a different zip.");
        var report = doc.RootElement.GetProperty("report").Deserialize<ImageImportReport>(Json)!;
        return report with { Replayed = true };
    }

    private static async Task<byte[]> ReadZipAsync(Stream source, CancellationToken ct)
    {
        using var buffer = new MemoryStream();
        byte[] chunk = new byte[81920];
        int read;
        while ((read = await source.ReadAsync(chunk, ct)) > 0)
        {
            if (buffer.Length + read > MaxZipBytes)
                throw new PayloadTooLargeException("FILE_TOO_LARGE", $"The zip is too large. The limit is {MaxZipBytes / (1024 * 1024)} MB.");
            buffer.Write(chunk, 0, read);
        }

        if (buffer.Length == 0) throw new ValidationException("file", "The file is empty.");
        var data = buffer.ToArray();
        // "PK" + 3,4 (a zip with files) or 5,6 (an empty zip).
        if (data.Length < 22 || data[0] != 0x50 || data[1] != 0x4B || !(data[2] == 3 && data[3] == 4 || data[2] == 5 && data[3] == 6))
            throw new ValidationException("file", "This is not a zip file. Choose a .zip with the pictures inside.");
        return data;
    }

    /// <summary>Reads the entry count from the zip's end record, so a huge directory is refused before it is parsed.</summary>
    private static void CheckEntryCount(byte[] zip)
    {
        for (int p = zip.Length - 22; p >= Math.Max(0, zip.Length - 22 - 65535); p--)
        {
            if (zip[p] != 0x50 || zip[p + 1] != 0x4B || zip[p + 2] != 5 || zip[p + 3] != 6) continue;
            int comment = zip[p + 20] | zip[p + 21] << 8;
            if (p + 22 + comment != zip.Length) continue;
            int total = zip[p + 10] | zip[p + 11] << 8;
            uint offset = BitConverter.ToUInt32(zip, p + 16);
            if (total == 0xFFFF || offset == 0xFFFFFFFF) throw new ValidationException("file", "Zip64 files are not supported. Use a smaller zip.");
            if (total > MaxEntries) throw TooMany();
            return;
        }

        throw new ValidationException("file", "This is not a readable zip file.");
    }

    private static ValidationException TooMany() =>
        new("file", $"The zip has more than {MaxEntries} files. Split it into smaller zips.");

    internal static (string Code, string Message) Describe(Exception ex)
    {
        switch (ex)
        {
            case ValidationException v:
                string message = v.Errors.Count > 0 ? v.Errors[0].Message : v.Message;
                string code = message switch
                {
                    ProductImageService.InfectedMessage => "VIRUS_FOUND",
                    _ when message.StartsWith("Only JPEG", StringComparison.Ordinal) => "NOT_A_PICTURE",
                    _ when message.Contains("does not match", StringComparison.Ordinal) => "NAME_MISMATCH",
                    _ when message.Contains("too small", StringComparison.Ordinal) || message.Contains("too big", StringComparison.Ordinal) => "BAD_SIZE",
                    _ when message.Contains("at most", StringComparison.Ordinal) => "PRODUCT_FULL",
                    _ when message.Contains("empty", StringComparison.Ordinal) => "EMPTY_FILE",
                    _ => "INVALID_PICTURE"
                };
                return (code, message);
            case DomainException d: return (d.Code, d.Message);
            case KeyNotFoundException: return ("PRODUCT_MISSING", "The product no longer exists.");
            default: return ("UNREADABLE", "The file inside the zip could not be read. It may be damaged or password protected.");
        }
    }

    private static ImageImportEntry Refused(string file, string code, string message, string? sku = null, Guid? productId = null, string? title = null, int? order = null) =>
        new(file, sku, productId, title, order, ImageImportResult.Refused, code, message);

    private static ImageImportEntry Refused(Candidate c, string code, string message) =>
        Refused(c.Display, code, message, c.Sku, c.ProductId, c.Title, c.Order);

    /// <summary>A name that is safe to show: no control characters, at most 200 characters.</summary>
    private static string Display(string name)
    {
        var clean = new string([.. name.Where(c => !char.IsControl(c))]);
        return clean.Length > 200 ? clean[..200] + "..." : clean;
    }

    /// <summary>SKUs are stored in upper case (the same rule as the catalogue import); names are matched without regard to case.</summary>
    private static string NormaliseSku(string sku) => sku.ToUpperInvariant();

    private static Guid IdOf(Guid actor, string key)
    {
        var h = SHA256.HashData(Encoding.UTF8.GetBytes($"image-import|{actor:N}|{key}"));
        (h[7], h[8]) = ((byte)((h[7] & 0x0F) | 0x80), (byte)((h[8] & 0x3F) | 0x80));
        return new Guid(h.AsSpan(0, 16));
    }

    private sealed record Candidate(int Index, ZipArchiveEntry Entry, string Display, string Name, string Sku, Guid ProductId, string Title, int Order);

    private sealed class InflateBudget
    {
        public long Used;
    }

    /// <summary>Counts what an entry really inflates to and stops the whole import when the total passes the limit.</summary>
    private sealed class BudgetStream(Stream inner, InflateBudget budget) : Stream
    {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

        public override int Read(byte[] buffer, int offset, int count) => Count(inner.Read(buffer, offset, count));

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default) =>
            Count(await inner.ReadAsync(buffer, ct));

        private int Count(int read)
        {
            budget.Used += read;
            if (budget.Used > MaxTotalBytes)
                throw new PayloadTooLargeException(ZipTooLarge, $"The zip holds more than {MaxTotalBytes / (1024 * 1024)} MB of pictures once unpacked. Split it into smaller zips.");
            return read;
        }

        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
