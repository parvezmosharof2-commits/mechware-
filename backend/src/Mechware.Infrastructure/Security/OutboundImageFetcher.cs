using System.Net;
using System.Net.Http.Headers;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace Mechware.Infrastructure.Security;

/// <summary><c>CatalogImport:ImageHosts</c>: host names (or <c>*.example.com</c>) pictures may come from; empty = any public host.</summary>
public sealed record OutboundImageFetchOptions(IReadOnlyList<string> AllowedHosts)
{
    public const string Section = "CatalogImport";

    public static OutboundImageFetchOptions From(IConfiguration configuration)
    {
        var section = configuration.GetSection(Section).GetSection("ImageHosts");
        var entries = section.GetChildren().Select(c => c.Value).Append(section.Value);
        return new OutboundImageFetchOptions(OutboundUrlPolicy.NormaliseAllowList(entries));
    }
}

/// <summary>A downloaded picture's bytes, or the reason code it was not downloaded.</summary>
public sealed record OutboundFetchResult(byte[]? Content, string? ReasonCode)
{
    public static OutboundFetchResult Refused(string code) => new(null, code);
}

/// <summary>
/// Test-only switches. They are set in code by the test projects (internal), never from configuration, so a deployment cannot
/// turn them on: an address rule that also lets the loopback test server through, a fake resolver, the test server's port and
/// certificate, shorter time limits, and a stub handler for the redirect rules.
/// </summary>
internal sealed class OutboundFetchHooks
{
    public static readonly OutboundFetchHooks None = new();

    public Func<string, CancellationToken, Task<IPAddress[]>>? Resolve { get; init; }
    public Func<IPAddress, bool>? IsAllowedAddress { get; init; }
    public int? ConnectPort { get; init; }
    public RemoteCertificateValidationCallback? ServerCertificate { get; init; }
    public TimeSpan? TotalTimeout { get; init; }
    public TimeSpan? ConnectTimeout { get; init; }
    public HttpMessageHandler? Handler { get; init; }
}

/// <summary>Thrown inside the connection callback; carries the reason code out through <see cref="HttpRequestException"/>.</summary>
internal sealed class OutboundFetchRefusedException(string code) : Exception(code)
{
    public string Code { get; } = code;
}

/// <summary>
/// Downloads a picture from a URL someone else wrote, without letting that URL reach inside our network (SSRF).
/// <list type="bullet">
/// <item>URL rules (<see cref="OutboundUrlPolicy.Check"/>) before the first request and again for every redirect hop; at most
/// <see cref="MaxRedirects"/> redirects, followed by hand (automatic redirects are off).</item>
/// <item>DNS is resolved here, inside the connection callback: if ANY address is not public the request is refused, otherwise
/// the socket connects to the address that was just checked, so a second DNS answer (rebinding) cannot change it. TLS (SNI and
/// certificate name) and the Host header keep the original name.</item>
/// <item>5 s to resolve and connect, 20 s for everything; at most 5 MB, counted while reading; Content-Type must be
/// image/jpeg, image/png or image/webp (the bytes are checked again by the picture pipeline). No proxy, cookies, credentials,
/// compression, trace headers or Referer; a plain User-Agent.</item>
/// <item>At most <see cref="MaxParallel"/> downloads at once and one at a time per host.</item>
/// </list>
/// </summary>
public sealed class OutboundImageFetcher : IDisposable
{
    public const string UserAgent = "MECHWARE-catalogue-fetch/1.0";
    public const int MaxRedirects = 3;
    public const int MaxParallel = 4;
    public const long MaxBytes = 5L * 1024 * 1024;
    public static readonly TimeSpan ConnectTimeout = TimeSpan.FromSeconds(5);
    public static readonly TimeSpan TotalTimeout = TimeSpan.FromSeconds(20);

    public const string DnsFailed = "URL_DNS_FAILED";
    public const string ConnectFailed = "URL_CONNECT_FAILED";
    public const string TlsFailed = "URL_TLS_FAILED";
    public const string Timeout = "URL_TIMEOUT";
    public const string TooManyRedirects = "URL_TOO_MANY_REDIRECTS";
    public const string BadRedirect = "URL_BAD_REDIRECT";
    public const string NotImage = "URL_NOT_IMAGE";
    public const string TooLarge = "URL_TOO_LARGE";
    public const string ReadFailed = "URL_READ_FAILED";

    private static readonly HashSet<string> ImageTypes = new(StringComparer.OrdinalIgnoreCase) { "image/jpeg", "image/png", "image/webp" };

    private readonly HttpClient _http;
    private readonly IReadOnlyList<string> _allowedHosts;
    private readonly OutboundFetchHooks _hooks;
    private readonly ILogger<OutboundImageFetcher>? _logger;
    private readonly SemaphoreSlim _all = new(MaxParallel, MaxParallel);
    private readonly Dictionary<string, (SemaphoreSlim Gate, int Users)> _hosts = new(StringComparer.Ordinal);

    public OutboundImageFetcher(OutboundImageFetchOptions options, ILogger<OutboundImageFetcher> logger)
        : this(options, OutboundFetchHooks.None, logger)
    {
    }

    internal OutboundImageFetcher(OutboundImageFetchOptions options, OutboundFetchHooks hooks, ILogger<OutboundImageFetcher>? logger = null)
    {
        _allowedHosts = options.AllowedHosts;
        _hooks = hooks;
        _logger = logger;
        _http = new HttpClient(hooks.Handler ?? CreateHandler(), disposeHandler: true) { Timeout = System.Threading.Timeout.InfiniteTimeSpan };
    }

    private TimeSpan Total => _hooks.TotalTimeout ?? TotalTimeout;
    private TimeSpan Connect => _hooks.ConnectTimeout ?? ConnectTimeout;

    private SocketsHttpHandler CreateHandler()
    {
        var handler = new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            UseProxy = false,
            Credentials = null,
            PreAuthenticate = false,
            AutomaticDecompression = DecompressionMethods.None,
            ActivityHeadersPropagator = null,
            MaxResponseHeadersLength = 64,
            MaxConnectionsPerServer = 1,
            MaxResponseDrainSize = 64 * 1024,
            ResponseDrainTimeout = TimeSpan.FromSeconds(1),
            PooledConnectionLifetime = TimeSpan.FromMinutes(1),
            PooledConnectionIdleTimeout = TimeSpan.FromSeconds(30),
            ConnectTimeout = Connect + TimeSpan.FromSeconds(1),
            ConnectCallback = ConnectAsync
        };
        handler.SslOptions.EnabledSslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13;
        if (_hooks.ServerCertificate is { } check) handler.SslOptions.RemoteCertificateValidationCallback = check;
        return handler;
    }

    public async Task<OutboundFetchResult> FetchAsync(string url, CancellationToken ct = default)
    {
        var first = OutboundUrlPolicy.Check(url, _allowedHosts);
        if (!first.Allowed) return OutboundFetchResult.Refused(first.ReasonCode!);

        string host = OutboundUrlPolicy.HostOf(first.Uri!);
        var gate = EnterHost(host);
        try
        {
            await gate.WaitAsync(ct);
            try
            {
                await _all.WaitAsync(ct);
                try
                {
                    using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    limit.CancelAfter(Total);
                    try
                    {
                        return await DownloadAsync(first.Uri!, limit.Token);
                    }
                    catch (OperationCanceledException) when (!ct.IsCancellationRequested)
                    {
                        return OutboundFetchResult.Refused(Timeout);
                    }
                }
                finally
                {
                    _all.Release();
                }
            }
            finally
            {
                gate.Release();
            }
        }
        finally
        {
            LeaveHost(host);
        }
    }

    private async Task<OutboundFetchResult> DownloadAsync(Uri start, CancellationToken ct)
    {
        Uri current = start;
        for (int hop = 0; ; hop++)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, current);
            request.Headers.UserAgent.ParseAdd(UserAgent);
            request.Headers.Accept.ParseAdd("image/jpeg, image/png, image/webp");

            HttpResponseMessage response;
            try
            {
                response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            }
            catch (HttpRequestException ex)
            {
                return OutboundFetchResult.Refused(Classify(ex));
            }

            using (response)
            {
                int status = (int)response.StatusCode;
                if (status is 301 or 302 or 303 or 307 or 308)
                {
                    if (hop >= MaxRedirects) return OutboundFetchResult.Refused(TooManyRedirects);
                    if (response.Headers.Location is not { } location || NextHop(current, location.OriginalString) is not { } next)
                        return OutboundFetchResult.Refused(BadRedirect);

                    // Every hop meets the same rules as the first URL (scheme, port, credentials, host, allow-list); its
                    // addresses are checked when the connection is opened.
                    var check = OutboundUrlPolicy.Check(next, _allowedHosts);
                    if (!check.Allowed) return OutboundFetchResult.Refused(check.ReasonCode!);
                    current = check.Uri!;
                    continue;
                }

                if (status is < 200 or > 299) return OutboundFetchResult.Refused($"URL_HTTP_{status}");
                if (response.Content.Headers.ContentType?.MediaType is not { } type || !ImageTypes.Contains(type))
                    return OutboundFetchResult.Refused(NotImage);
                if (response.Content.Headers.ContentLength is > MaxBytes) return OutboundFetchResult.Refused(TooLarge);
                return await ReadCountedAsync(response, ct);
            }
        }
    }

    /// <summary>
    /// The absolute URL a <c>Location</c> value points to, written out by hand: on Linux a bare "/path" would otherwise parse as
    /// a file path. Null when it cannot be made absolute.
    /// </summary>
    internal static string? NextHop(Uri current, string location)
    {
        string value = location.Trim();
        if (value.Length == 0) return null;
        if (value.StartsWith("//", StringComparison.Ordinal)) return current.Scheme + ":" + value;
        if (value.StartsWith('/')) return current.GetLeftPart(UriPartial.Authority) + value;
        int colon = value.IndexOf(':');
        int slash = value.IndexOfAny(['/', '?', '#']);
        if (colon > 0 && (slash < 0 || colon < slash)) return value;   // has its own scheme
        try
        {
            return new Uri(current, value).AbsoluteUri;
        }
        catch (UriFormatException)
        {
            return null;
        }
    }

    private static async Task<OutboundFetchResult> ReadCountedAsync(HttpResponseMessage response, CancellationToken ct)
    {
        try
        {
            await using var body = await response.Content.ReadAsStreamAsync(ct);
            using var buffer = new MemoryStream();
            byte[] chunk = new byte[81920];
            int read;
            while ((read = await body.ReadAsync(chunk, ct)) > 0)
            {
                if (buffer.Length + read > MaxBytes) return OutboundFetchResult.Refused(TooLarge);
                buffer.Write(chunk, 0, read);
            }

            return new OutboundFetchResult(buffer.ToArray(), null);
        }
        catch (Exception ex) when (ex is IOException or HttpRequestException)
        {
            return OutboundFetchResult.Refused(ReadFailed);
        }
    }

    private static string Classify(HttpRequestException ex)
    {
        for (Exception? e = ex; e is not null; e = e.InnerException)
        {
            if (e is OutboundFetchRefusedException refused) return refused.Code;
            if (e is AuthenticationException) return TlsFailed;
            if (e is TimeoutException) return Timeout;
        }

        return ConnectFailed;
    }

    /// <summary>
    /// Opens every connection: resolves the name, refuses when any address is not public, then connects to a checked address.
    /// The handler never resolves a name itself, so what is checked is what is used.
    /// </summary>
    private async ValueTask<Stream> ConnectAsync(SocketsHttpConnectionContext context, CancellationToken ct)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(Connect);
        try
        {
            var addresses = await ResolveCheckedAsync(context.DnsEndPoint.Host, limit.Token);
            int port = _hooks.ConnectPort ?? context.DnsEndPoint.Port;
            foreach (var address in addresses)
            {
                var target = address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address;
                var socket = new Socket(target.AddressFamily, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                try
                {
                    await socket.ConnectAsync(new IPEndPoint(target, port), limit.Token);
                    return new NetworkStream(socket, ownsSocket: true);
                }
                catch (SocketException)
                {
                    socket.Dispose();
                }
                catch
                {
                    socket.Dispose();
                    throw;
                }
            }

            throw new OutboundFetchRefusedException(ConnectFailed);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new OutboundFetchRefusedException(Timeout);
        }
    }

    /// <summary>All addresses of the name, or a refusal: none found, or any one of them not public.</summary>
    internal async Task<IPAddress[]> ResolveCheckedAsync(string host, CancellationToken ct)
    {
        string name = host.Trim('[', ']');
        IPAddress[] addresses;
        if (IPAddress.TryParse(name, out var literal)) addresses = [literal];
        else
        {
            try
            {
                addresses = _hooks.Resolve is { } resolve ? await resolve(name, ct) : await Dns.GetHostAddressesAsync(name, ct);
            }
            catch (SocketException)
            {
                throw new OutboundFetchRefusedException(DnsFailed);
            }
            catch (ArgumentException)
            {
                throw new OutboundFetchRefusedException(DnsFailed);
            }
        }

        if (addresses.Length == 0) throw new OutboundFetchRefusedException(DnsFailed);
        var allowed = _hooks.IsAllowedAddress ?? OutboundUrlPolicy.IsPublic;
        if (addresses.Any(a => !allowed(a)))
        {
            _logger?.LogWarning("Outbound fetch refused: {Host} resolves to a non-public address", name);
            throw new OutboundFetchRefusedException(OutboundUrlPolicy.PrivateAddress);
        }

        return addresses;
    }

    private SemaphoreSlim EnterHost(string host)
    {
        lock (_hosts)
        {
            var entry = _hosts.TryGetValue(host, out var found) ? found : (new SemaphoreSlim(1, 1), 0);
            _hosts[host] = (entry.Item1, entry.Item2 + 1);
            return entry.Item1;
        }
    }

    private void LeaveHost(string host)
    {
        lock (_hosts)
        {
            var (gate, users) = _hosts[host];
            if (users <= 1)
            {
                _hosts.Remove(host);
                gate.Dispose();
            }
            else _hosts[host] = (gate, users - 1);
        }
    }

    public void Dispose()
    {
        _http.Dispose();
        _all.Dispose();
    }
}
