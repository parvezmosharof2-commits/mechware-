using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Common.Primitives;

namespace Mechware.Domain.Content;

/// <summary>
/// The text and settings of a company-profile project as staff send them (create and full replace). Media, the order and the
/// carousel ("One project, up close") are changed separately. <see cref="ProfileProjectRules.Clean"/> turns it into what is stored.
/// </summary>
public sealed record ProfileProjectFields(
    string? Key, bool IsPublished, int? Year, string? Tech, string? Sector, bool MadeInBd,
    string? TitleEn, string? TitleBn, string? SummaryEn, string? SummaryBn, string? ClientEn, string? ClientBn,
    string? IndustryEn, string? IndustryBn, string? TechnologyEn, string? TechnologyBn, string? StoryEn, string? StoryBn,
    string? DidEn, string? DidBn);

/// <summary>
/// The rules of the company profile's projects (case studies), their photos and their short video loop. Every stored file is ours:
/// photos are the server's JPEG (the product-picture gate), the video is an MP4 checked by its first bytes and scanned; keys are
/// built from ids, never from a client path.
/// </summary>
public static partial class ProfileProjectRules
{
    public const int MaxProjects = 150;
    public const int MaxPhotos = 12;
    public const int MaxFeatured = 12;
    public const int MaxKeyLength = 40;
    public const int MaxTitle = 120;
    public const int MaxSummary = 300;
    public const int MaxClient = 150;
    public const int MaxIndustry = 80;
    public const int MaxTechnology = 120;
    public const int MaxStory = 1500;
    public const int MaxDid = 1500;
    public const int MaxCaption = 200;
    public const int MinYear = 2000;
    public const int MaxYear = 2100;

    /// <summary>A short muted loop: at most 12 MB, counted as it arrives.</summary>
    public const long MaxVideoBytes = 12L * 1024 * 1024;

    /// <summary>How many first bytes <see cref="IsMp4"/> looks at (the ftyp box with a few compatible brands).</summary>
    public const int VideoHeadLength = 64;

    public const string VideoContentType = "video/mp4";

    public static readonly IReadOnlyList<string> Techs = ["siemens", "mitsubishi", "delta", "yaskawa", "omron", "schneider", "other"];

    public static readonly IReadOnlyList<string> Sectors = ["textile", "food", "pharma", "paper", "electronics", "chemicals", "steel", "water"];

    /// <summary>ISO-BMFF brands of an MP4 a browser plays (major or compatible brand of the ftyp box).</summary>
    public static readonly IReadOnlyList<string> Mp4Brands = ["mp41", "mp42", "isom", "iso2", "avc1"];

    [GeneratedRegex("^[a-z0-9-]{2,40}$", RegexOptions.CultureInvariant)]
    public static partial Regex KeyFormat();

    public static string PhotoKeyFor(Guid photoId) => $"content/company-profile/projects/{photoId:N}.jpg";

    public static string PhotoThumbKeyFor(Guid photoId) => $"content/company-profile/projects/{photoId:N}-thumb.jpg";

    public static string VideoKeyFor(Guid videoId) => $"content/company-profile/projects/{videoId:N}.mp4";

    public static string PhotoUrl(Guid photoId) => $"/api/v1/storefront/company-profile/projects/photos/{photoId:N}";

    public static string PhotoThumbUrl(Guid photoId) => $"/api/v1/storefront/company-profile/projects/photos/{photoId:N}/thumb";

    public static string VideoUrl(Guid videoId) => $"/api/v1/storefront/company-profile/projects/videos/{videoId:N}";

    /// <summary>Every field checked and cleaned; a value that is too long is refused, never cut.</summary>
    public static ProfileProjectFields Clean(ProfileProjectFields f)
    {
        string key = (f.Key ?? string.Empty).Trim();
        if (!KeyFormat().IsMatch(key))
            throw new ValidationException("key", "The key must be 2-40 characters: lower-case letters, digits and hyphens (for example p01 or etp-scada).");
        if (f.Year is { } year && (year < MinYear || year > MaxYear))
            throw new ValidationException("year", $"The year must be between {MinYear} and {MaxYear}, or empty.");
        string tech = (f.Tech ?? string.Empty).Trim().ToLowerInvariant();
        if (!Techs.Contains(tech)) throw new ValidationException("tech", $"Choose the technology: {string.Join(", ", Techs)}.");
        string? sector = string.IsNullOrWhiteSpace(f.Sector) ? null : f.Sector.Trim().ToLowerInvariant();
        if (sector is not null && !Sectors.Contains(sector))
            throw new ValidationException("sector", $"Choose the industry group: {string.Join(", ", Sectors)}, or none.");

        return new ProfileProjectFields(key, f.IsPublished, f.Year, tech, sector, f.MadeInBd,
            Text(f.TitleEn, "titleEn", MaxTitle, "English title", required: true), Text(f.TitleBn, "titleBn", MaxTitle, "Bangla title"),
            Text(f.SummaryEn, "summaryEn", MaxSummary, "English summary", required: true), Text(f.SummaryBn, "summaryBn", MaxSummary, "Bangla summary"),
            Text(f.ClientEn, "clientEn", MaxClient, "English client name"), Text(f.ClientBn, "clientBn", MaxClient, "Bangla client name"),
            Text(f.IndustryEn, "industryEn", MaxIndustry, "English industry", required: true), Text(f.IndustryBn, "industryBn", MaxIndustry, "Bangla industry"),
            Text(f.TechnologyEn, "technologyEn", MaxTechnology, "English technology", required: true),
            Text(f.TechnologyBn, "technologyBn", MaxTechnology, "Bangla technology"),
            Text(f.StoryEn, "storyEn", MaxStory, "English story", required: true, multiline: true),
            Text(f.StoryBn, "storyBn", MaxStory, "Bangla story", multiline: true),
            Text(f.DidEn, "didEn", MaxDid, "English \"what we did\"", required: true, multiline: true),
            Text(f.DidBn, "didBn", MaxDid, "Bangla \"what we did\"", multiline: true));
    }

    /// <summary>A photo caption: the English one is required, the Bangla one may be empty (then the English one is shown).</summary>
    public static (string En, string? Bn) CleanCaptions(string? en, string? bn) =>
        (Text(en, "captionEn", MaxCaption, "English caption", required: true)!, Text(bn, "captionBn", MaxCaption, "Bangla caption"));

    /// <summary>
    /// A cleaned text: control and invisible format characters removed (the Bangla joiners U+200C/U+200D are kept), spaces collapsed,
    /// line breaks kept only in <paramref name="multiline"/> texts (at most one empty line in a row). Empty is null unless required.
    /// </summary>
    public static string? Text(string? raw, string field, int max, string label, bool required = false, bool multiline = false)
    {
        string text = multiline ? CleanLines(raw) : CleanLine(raw);
        if (text.Length == 0)
            return required ? throw new ValidationException(field, $"Enter the {label}.") : null;
        if (text.Length > max) throw new ValidationException(field, $"Keep the {label} to {max} characters.");
        return text;
    }

    public static string CleanLine(string? raw)
    {
        var sb = new StringBuilder((raw ?? string.Empty).Length);
        foreach (char c in raw ?? string.Empty)
        {
            if (char.IsWhiteSpace(c)) sb.Append(' ');
            else if (char.IsControl(c) || IsHiddenFormat(c)) continue;
            else sb.Append(c);
        }

        return string.Join(' ', sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
    }

    private static string CleanLines(string? raw)
    {
        string text = (raw ?? string.Empty).Replace("\r\n", "\n", StringComparison.Ordinal).Replace('\r', '\n').Replace((char)0x2028, '\n').Replace((char)0x2029, '\n');
        var lines = new List<string>();
        foreach (var line in text.Split('\n').Select(CleanLine))
        {
            if (line.Length == 0 && (lines.Count == 0 || lines[^1].Length == 0)) continue;
            lines.Add(line);
        }

        while (lines.Count > 0 && lines[^1].Length == 0) lines.RemoveAt(lines.Count - 1);
        return string.Join('\n', lines);
    }

    /// <summary>Bidi overrides, zero-width spaces and similar; the zero-width (non-)joiners shape Bangla and are kept.</summary>
    private static bool IsHiddenFormat(char c) =>
        c is not ((char)0x200C or (char)0x200D) && char.GetUnicodeCategory(c) == UnicodeCategory.Format;

    /// <summary>
    /// True when the first bytes are an ISO-BMFF <c>ftyp</c> box (at offset 4, a sane size) whose major brand, or one of the
    /// compatible brands among the bytes given, is an MP4 brand (<see cref="Mp4Brands"/>). A renamed page or program is not.
    /// </summary>
    public static bool IsMp4(ReadOnlySpan<byte> head)
    {
        if (head.Length < 12 || !head.Slice(4, 4).SequenceEqual("ftyp"u8)) return false;
        uint size = (uint)(head[0] << 24 | head[1] << 16 | head[2] << 8 | head[3]);
        if (size < 16 || size > 4096 || size % 4 != 0) return false;
        if (IsMp4Brand(head.Slice(8, 4))) return true;
        int end = (int)Math.Min(size, (uint)head.Length);
        for (int i = 16; i + 4 <= end; i += 4)
            if (IsMp4Brand(head.Slice(i, 4))) return true;
        return false;
    }

    private static bool IsMp4Brand(ReadOnlySpan<byte> brand) => Mp4Brands.Contains(Encoding.ASCII.GetString(brand));

    /// <summary>A name with an extension must say .mp4; a name without one is fine (the first bytes decide).</summary>
    public static bool VideoNameAgrees(string? fileName)
    {
        string ext = Path.GetExtension(fileName ?? string.Empty);
        return ext.Length == 0 || ext.Equals(".mp4", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// <paramref name="orderedIds"/> must be exactly the ids of <paramref name="items"/>, each once; then each item is moved to its
    /// index (0, 1, 2, ...). A missing, repeated or unknown id is refused, so two editors cannot silently lose each other's changes.
    /// </summary>
    public static void Reorder<T>(IReadOnlyCollection<T> items, IReadOnlyList<Guid> orderedIds, Func<T, Guid> id, Action<T, int> moveTo, string what)
    {
        if (orderedIds.Count != items.Count || orderedIds.Distinct().Count() != orderedIds.Count || !orderedIds.ToHashSet().SetEquals(items.Select(id)))
            throw new ValidationException("order", $"List every {what} exactly once. Reload the page and try again.");
        var byId = items.ToDictionary(id);
        for (int i = 0; i < orderedIds.Count; i++) moveTo(byId[orderedIds[i]], i);
    }
}

/// <summary>A project (case study) of the public company profile. Staff write it in English and, optionally, Bangla.</summary>
public sealed class ProfileProject : Entity<Guid>
{
    private readonly List<ProfileProjectPhoto> _photos = [];

    public string Key { get; private set; } = string.Empty;
    public int SortOrder { get; private set; }
    public bool IsPublished { get; private set; }

    /// <summary>Shown in the "One project, up close" carousel at <see cref="FeaturedOrder"/>.</summary>
    public bool IsFeatured { get; private set; }

    public int? FeaturedOrder { get; private set; }
    public int? Year { get; private set; }
    public string Tech { get; private set; } = string.Empty;
    public string? Sector { get; private set; }
    public bool MadeInBd { get; private set; }
    public string TitleEn { get; private set; } = string.Empty;
    public string? TitleBn { get; private set; }
    public string SummaryEn { get; private set; } = string.Empty;
    public string? SummaryBn { get; private set; }
    public string? ClientEn { get; private set; }
    public string? ClientBn { get; private set; }
    public string IndustryEn { get; private set; } = string.Empty;
    public string? IndustryBn { get; private set; }
    public string TechnologyEn { get; private set; } = string.Empty;
    public string? TechnologyBn { get; private set; }
    public string StoryEn { get; private set; } = string.Empty;
    public string? StoryBn { get; private set; }
    public string DidEn { get; private set; } = string.Empty;
    public string? DidBn { get; private set; }
    public Guid? CreatedBy { get; private set; }

    /// <summary>In order; the first one is the cover.</summary>
    public IReadOnlyList<ProfileProjectPhoto> Photos => _photos;

    public ProfileProjectVideo? Video { get; private set; }

    private ProfileProject() { }

    public ProfileProject(Guid id, ProfileProjectFields fields, int sortOrder, Guid? createdBy, DateTime nowUtc) : base(id)
    {
        if (id == Guid.Empty) throw new ValidationException("id", "A project needs an id.");
        if (sortOrder < 0) throw new ValidationException("sortOrder", "The position cannot be negative.");
        SortOrder = sortOrder;
        CreatedBy = createdBy;
        CreatedAtUtc = nowUtc;
        Update(fields, nowUtc);
    }

    /// <summary>Replaces the text and settings (cleaned by <see cref="ProfileProjectRules.Clean"/>).</summary>
    public void Update(ProfileProjectFields fields, DateTime nowUtc)
    {
        var f = ProfileProjectRules.Clean(fields);
        (Key, IsPublished, Year, Tech, Sector, MadeInBd) = (f.Key!, f.IsPublished, f.Year, f.Tech!, f.Sector, f.MadeInBd);
        (TitleEn, TitleBn, SummaryEn, SummaryBn, ClientEn, ClientBn) = (f.TitleEn!, f.TitleBn, f.SummaryEn!, f.SummaryBn, f.ClientEn, f.ClientBn);
        (IndustryEn, IndustryBn, TechnologyEn, TechnologyBn) = (f.IndustryEn!, f.IndustryBn, f.TechnologyEn!, f.TechnologyBn);
        (StoryEn, StoryBn, DidEn, DidBn) = (f.StoryEn!, f.StoryBn, f.DidEn!, f.DidBn);
        Touch(nowUtc);
    }

    public void Touch(DateTime nowUtc) => UpdatedAtUtc = nowUtc;

    public void MoveTo(int sortOrder) => SortOrder = sortOrder;

    /// <summary>Into the carousel at <paramref name="order"/>, or out of it with null.</summary>
    public void Feature(int? order) => (IsFeatured, FeaturedOrder) = (order is not null, order);

    /// <summary>A photo at the end; at most <see cref="ProfileProjectRules.MaxPhotos"/>, and the same file only once.</summary>
    public ProfileProjectPhoto AddPhoto(Guid photoId, string sha256, int width, int height, string? captionEn, string? captionBn, DateTime nowUtc)
    {
        if (_photos.Count >= ProfileProjectRules.MaxPhotos)
            throw new ValidationException("file", $"A project can have at most {ProfileProjectRules.MaxPhotos} photos. Remove one first.");
        if (_photos.Any(p => p.Sha256 == sha256)) throw new ConflictException("IMAGE_EXISTS", "This photo is already in the project.");
        int next = _photos.Count == 0 ? 0 : _photos.Max(p => p.SortOrder) + 1;
        var photo = new ProfileProjectPhoto(photoId, Id, sha256, width, height, captionEn, captionBn, next, nowUtc);
        _photos.Add(photo);
        Touch(nowUtc);
        return photo;
    }

    public void RemovePhoto(ProfileProjectPhoto photo, DateTime nowUtc)
    {
        _photos.Remove(photo);
        var rest = _photos.OrderBy(p => p.SortOrder).ToList();
        for (int i = 0; i < rest.Count; i++) rest[i].MoveTo(i);   // the gap closes: 0, 1, 2, ...
        Touch(nowUtc);
    }

    public void SetVideo(ProfileProjectVideo? video, DateTime nowUtc)
    {
        Video = video;
        Touch(nowUtc);
    }
}

/// <summary>A project photo: the server's JPEG and a small copy, with a caption.</summary>
public sealed class ProfileProjectPhoto : Entity<Guid>
{
    public Guid ProjectId { get; private set; }

    /// <summary>Lower-case hex SHA-256 of the upload as it arrived; the same file is not added to a project twice.</summary>
    public string Sha256 { get; private set; } = string.Empty;

    public string FullKey { get; private set; } = string.Empty;
    public string ThumbKey { get; private set; } = string.Empty;
    public int Width { get; private set; }
    public int Height { get; private set; }
    public string CaptionEn { get; private set; } = string.Empty;
    public string? CaptionBn { get; private set; }
    public int SortOrder { get; private set; }

    private ProfileProjectPhoto() { }

    internal ProfileProjectPhoto(Guid id, Guid projectId, string sha256, int width, int height, string? captionEn, string? captionBn, int sortOrder, DateTime nowUtc)
        : base(id)
    {
        if (id == Guid.Empty) throw new ValidationException("id", "A photo needs an id.");
        if (sha256.Length != 64 || !sha256.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f'))
            throw new ValidationException("sha256", "A lower-case SHA-256 hex digest is required.");
        if (width <= 0 || height <= 0) throw new ValidationException("dimensions", "Photo width/height are required (CLS).");
        ProjectId = projectId;
        Sha256 = sha256;
        FullKey = ProfileProjectRules.PhotoKeyFor(id);
        ThumbKey = ProfileProjectRules.PhotoThumbKeyFor(id);
        Width = width;
        Height = height;
        SortOrder = sortOrder;
        CreatedAtUtc = nowUtc;
        SetCaption(captionEn, captionBn);
    }

    public void SetCaption(string? captionEn, string? captionBn) => (CaptionEn, CaptionBn) = ProfileProjectRules.CleanCaptions(captionEn, captionBn);

    public void MoveTo(int sortOrder) => SortOrder = sortOrder;
}

/// <summary>A project's short muted loop: the MP4 as uploaded (checked and scanned), under a key built from the id.</summary>
public sealed class ProfileProjectVideo : Entity<Guid>
{
    public Guid ProjectId { get; private set; }
    public string Key { get; private set; } = string.Empty;
    public long Bytes { get; private set; }
    public string Sha256 { get; private set; } = string.Empty;

    private ProfileProjectVideo() { }

    public ProfileProjectVideo(Guid id, Guid projectId, long bytes, string sha256, DateTime nowUtc) : base(id)
    {
        if (id == Guid.Empty) throw new ValidationException("id", "A video needs an id.");
        if (bytes <= 0 || bytes > ProfileProjectRules.MaxVideoBytes) throw new ValidationException("file", "The video size is out of range.");
        if (sha256.Length != 64 || !sha256.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f'))
            throw new ValidationException("sha256", "A lower-case SHA-256 hex digest is required.");
        ProjectId = projectId;
        Key = ProfileProjectRules.VideoKeyFor(id);
        Bytes = bytes;
        Sha256 = sha256;
        CreatedAtUtc = nowUtc;
    }
}

/// <summary>A client name on the public company profile ("Trusted by").</summary>
public sealed class ProfileClient : Entity<Guid>
{
    public const int MaxClients = 200;
    public const int MaxNameLength = 100;

    public string Name { get; private set; } = string.Empty;

    /// <summary>The name folded for the case-insensitive unique index.</summary>
    public string NormalizedName { get; private set; } = string.Empty;

    public int SortOrder { get; private set; }
    public bool IsPublished { get; private set; }

    private ProfileClient() { }

    public ProfileClient(Guid id, string? name, bool isPublished, int sortOrder, DateTime nowUtc) : base(id)
    {
        if (id == Guid.Empty) throw new ValidationException("id", "A client needs an id.");
        SortOrder = sortOrder;
        CreatedAtUtc = nowUtc;
        Update(name, isPublished, nowUtc);
    }

    public static string Normalize(string name) => name.ToUpperInvariant();

    public void Update(string? name, bool isPublished, DateTime nowUtc)
    {
        Name = ProfileProjectRules.Text(name, "name", MaxNameLength, "client name", required: true)!;
        NormalizedName = Normalize(Name);
        IsPublished = isPublished;
        UpdatedAtUtc = nowUtc;
    }

    public void MoveTo(int sortOrder) => SortOrder = sortOrder;
}
