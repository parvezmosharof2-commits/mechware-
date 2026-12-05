using System.Buffers.Binary;
using System.Globalization;
using System.Net;
using System.Net.Sockets;

namespace Mechware.Infrastructure.Security;

/// <summary>The outcome of <see cref="OutboundUrlPolicy.Check"/>: the parsed URL, or the reason it may not be fetched.</summary>
public readonly record struct OutboundUrlCheck(Uri? Uri, string? ReasonCode)
{
    public bool Allowed => ReasonCode is null;
}

/// <summary>
/// Rules for a server-side fetch of a URL someone else wrote (C10.4c: the catalogue import's <c>image_url</c>). Pure: no network.
/// A URL may be fetched only when it is https on port 443, has no user name or password, is at most 2048 printable ASCII
/// characters, names a full domain name (or a public IP literal) and, when an allow-list is configured, a listed host. Every
/// address a name resolves to must then pass <see cref="IsPublic"/> before a connection is opened (<see cref="OutboundImageFetcher"/>).
/// </summary>
public static class OutboundUrlPolicy
{
    public const int MaxUrlLength = 2048;

    public const string Invalid = "URL_INVALID";
    public const string TooLong = "URL_TOO_LONG";
    public const string NotHttps = "URL_NOT_HTTPS";
    public const string BadPort = "URL_BAD_PORT";
    public const string Credentials = "URL_CREDENTIALS";
    public const string PrivateAddress = "URL_PRIVATE_ADDRESS";
    public const string HostNotAllowed = "URL_HOST_NOT_ALLOWED";

    // IPv4 ranges that are never fetched (IANA special-purpose registry and RFC 6890): this network, private, CGNAT, loopback,
    // link-local, IETF protocol assignments, documentation, 6to4 relay, benchmarking, multicast and reserved (incl. broadcast).
    private static readonly (uint Prefix, int Bits)[] BlockedV4 =
    [
        (0x00000000, 8), (0x0A000000, 8), (0x64400000, 10), (0x7F000000, 8), (0xA9FE0000, 16), (0xAC100000, 12),
        (0xC0000000, 24), (0xC0000200, 24), (0xC0586300, 24), (0xC0A80000, 16), (0xC6120000, 15), (0xC6336400, 24),
        (0xCB007100, 24), (0xE0000000, 4), (0xF0000000, 4)
    ];

    // Inside 2000::/3 (the only IPv6 block accepted), still refused: IETF protocol assignments (Teredo, benchmarking, ORCHID),
    // documentation (2001:db8::/32, 3fff::/20) and 6to4 (2002::/16, which tunnels to an embedded IPv4 address).
    private static readonly (ushort First, ushort Second, int Bits)[] BlockedV6 =
    [
        (0x2001, 0x0000, 23), (0x2001, 0x0db8, 32), (0x2002, 0x0000, 16), (0x3fff, 0x0000, 20)
    ];

    /// <summary>
    /// True only for a globally routable unicast address. IPv4-mapped IPv6 (<c>::ffff:a.b.c.d</c>) is judged as its IPv4 address;
    /// every other IPv6 address outside 2000::/3 (loopback, unspecified, IPv4-compatible, NAT64, unique-local, link-local,
    /// site-local, multicast) is refused, so an embedded private IPv4 address cannot slip through.
    /// </summary>
    public static bool IsPublic(IPAddress address)
    {
        ArgumentNullException.ThrowIfNull(address);
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        Span<byte> bytes = stackalloc byte[16];
        if (!address.TryWriteBytes(bytes, out int written)) return false;

        if (address.AddressFamily == AddressFamily.InterNetwork && written == 4)
        {
            uint value = BinaryPrimitives.ReadUInt32BigEndian(bytes);
            foreach (var (prefix, bits) in BlockedV4)
                if ((value & Mask(bits)) == prefix) return false;
            return true;
        }

        if (address.AddressFamily == AddressFamily.InterNetworkV6 && written == 16)
        {
            if ((bytes[0] & 0xE0) != 0x20) return false;   // not 2000::/3
            uint head = BinaryPrimitives.ReadUInt32BigEndian(bytes);
            foreach (var (first, second, bits) in BlockedV6)
                if ((head & Mask(bits)) == ((uint)first << 16 | second)) return false;
            return true;
        }

        return false;
    }

    private static uint Mask(int bits) => bits == 0 ? 0 : uint.MaxValue << (32 - bits);

    /// <summary>
    /// The URL rules, without DNS. <paramref name="allowedHosts"/> empty = any host; otherwise the host must equal an entry, or
    /// be below an entry written as <c>*.example.com</c>. An allow-listed host still has to resolve to public addresses only.
    /// </summary>
    public static OutboundUrlCheck Check(string? url, IReadOnlyCollection<string> allowedHosts)
    {
        if (string.IsNullOrWhiteSpace(url)) return new(null, Invalid);
        if (url.Length > MaxUrlLength) return new(null, TooLong);
        // Printable ASCII only (IDN hosts punycoded, paths percent-encoded); no backslash, which some parsers read as '/'.
        if (url.Any(c => c is < '!' or > '~' || c == '\\')) return new(null, Invalid);

        Uri? uri;
        try
        {
            if (!Uri.TryCreate(url, UriKind.Absolute, out uri)) return new(null, Invalid);
        }
        catch (Exception ex) when (ex is IndexOutOfRangeException or ArgumentException or FormatException)
        {
            return new(null, Invalid);
        }

        if (uri.Scheme != Uri.UriSchemeHttps) return new(null, NotHttps);
        if (uri.UserInfo.Length > 0) return new(null, Credentials);
        if (uri.Port != 443) return new(null, BadPort);

        string host = HostOf(uri);
        if (host.Length == 0) return new(null, Invalid);

        if (uri.HostNameType is UriHostNameType.IPv4 or UriHostNameType.IPv6)
            return IPAddress.TryParse(host, out var literal) && IsPublic(literal) ? Allowed(uri, host, allowedHosts) : new(null, PrivateAddress);
        if (uri.HostNameType != UriHostNameType.Dns) return new(null, Invalid);

        // A name that a resolver could read as an IPv4 address in another notation (2130706433, 0x7f.1, 017700000001) is judged
        // as that address. A name whose last label is a number is not a domain name (WHATWG URL "ends in a number").
        if (IPAddress.TryParse(host, out var spelled)) return IsPublic(spelled) ? Allowed(uri, host, allowedHosts) : new(null, PrivateAddress);
        string last = host.TrimEnd('.').Split('.')[^1];
        if (last.Length == 0 || LooksNumeric(last)) return new(null, PrivateAddress);
        // Single-label names (localhost, intranet hosts) only make sense on an internal network.
        if (!host.TrimEnd('.').Contains('.')) return new(null, PrivateAddress);
        if (host.TrimEnd('.').EndsWith(".localhost", StringComparison.Ordinal)) return new(null, PrivateAddress);

        return Allowed(uri, host, allowedHosts);
    }

    /// <summary>The host as it goes to DNS: lower case, punycode, IPv6 without brackets.</summary>
    public static string HostOf(Uri uri) =>
        (uri.HostNameType == UriHostNameType.IPv6 ? uri.Host.Trim('[', ']') : uri.IdnHost).ToLowerInvariant();

    private static bool LooksNumeric(string label) =>
        label.All(char.IsAsciiDigit)
        || (label.Length > 2 && label.StartsWith("0x", StringComparison.Ordinal) && label[2..].All(char.IsAsciiHexDigit))
        || (label == "0x");

    private static OutboundUrlCheck Allowed(Uri uri, string host, IReadOnlyCollection<string> allowedHosts)
    {
        if (allowedHosts.Count == 0) return new(uri, null);
        string bare = host.TrimEnd('.');
        foreach (var entry in allowedHosts)
        {
            string e = entry.Trim().TrimEnd('.').ToLowerInvariant();
            if (e.Length == 0) continue;
            if (e.StartsWith("*.", StringComparison.Ordinal) ? bare.EndsWith(e[1..], StringComparison.Ordinal) && bare.Length > e.Length - 1 : bare == e)
                return new(uri, null);
        }

        return new(null, HostNotAllowed);
    }

    /// <summary>Allow-list entries from configuration: trimmed, lower case, blanks dropped; each a host name or <c>*.</c> + one.</summary>
    public static IReadOnlyList<string> NormaliseAllowList(IEnumerable<string?> entries)
    {
        var list = new List<string>();
        foreach (var raw in entries)
        {
            foreach (var part in (raw ?? string.Empty).Split([',', ';', ' '], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                string e = part.ToLowerInvariant().TrimEnd('.');
                string name = e.StartsWith("*.", StringComparison.Ordinal) ? e[2..] : e;
                if (name.Length == 0 || name.Contains('*') || name.Contains('/') || name.Contains(':') || Uri.CheckHostName(name) != UriHostNameType.Dns)
                    throw new InvalidOperationException(string.Create(CultureInfo.InvariantCulture,
                        $"CatalogImport:ImageHosts entry '{part}' is not a host name (use example.com or *.example.com)."));
                list.Add(e);
            }
        }

        return list;
    }
}
