using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using FluentAssertions;
using Mechware.Infrastructure.Security;
using Xunit;

namespace Mechware.UnitTests.Security;

/// <summary>
/// C10.4c fetcher rules that need no socket: every redirect hop is checked again (scheme, port, credentials, IP literal,
/// allow-list), at most 3 redirects, status/Content-Type/size limits, the request headers, the time limit, the parallel limits and
/// the DNS check (ANY non-public answer refuses). A stub handler stands in for the network; the real connection path is covered by
/// the integration tests against a loopback server.
/// </summary>
public class OutboundImageFetcherTests
{
    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4];

    private sealed class StubHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> answer) : HttpMessageHandler
    {
        public List<HttpRequestMessage> Requests { get; } = [];
        private int _active;
        public int MaxActive;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            lock (Requests) Requests.Add(request);
            int now = Interlocked.Increment(ref _active);
            lock (Requests) MaxActive = Math.Max(MaxActive, now);
            try { return await answer(request, ct); }
            finally { Interlocked.Decrement(ref _active); }
        }
    }

    private static HttpResponseMessage Image(byte[]? body = null, string type = "image/jpeg")
    {
        var content = new ByteArrayContent(body ?? Jpeg);
        content.Headers.ContentType = new MediaTypeHeaderValue(type);
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = content };
    }

    private static HttpResponseMessage Redirect(string? location, HttpStatusCode code = HttpStatusCode.Found)
    {
        var response = new HttpResponseMessage(code);
        if (location is not null) response.Headers.TryAddWithoutValidation("Location", location);
        return response;
    }

    private static (OutboundImageFetcher Fetcher, StubHandler Handler) Make(
        Func<HttpRequestMessage, HttpResponseMessage> answer, IReadOnlyList<string>? allowed = null, TimeSpan? total = null)
    {
        var handler = new StubHandler((r, _) => Task.FromResult(answer(r)));
        return (new OutboundImageFetcher(new OutboundImageFetchOptions(allowed ?? []), new OutboundFetchHooks { Handler = handler, TotalTimeout = total }), handler);
    }

    [Fact]
    public async Task A_picture_is_returned_with_a_plain_user_agent_and_no_cookies()
    {
        var (fetcher, handler) = Make(_ => Image());
        using (fetcher)
        {
            var result = await fetcher.FetchAsync("https://img.example.com/a.jpg");
            result.ReasonCode.Should().BeNull();
            result.Content.Should().Equal(Jpeg);
        }

        var request = handler.Requests.Single();
        request.Headers.UserAgent.ToString().Should().Be("MECHWARE-catalogue-fetch/1.0");
        request.Headers.Contains("Cookie").Should().BeFalse();
        request.Headers.Contains("Referer").Should().BeFalse();
        request.Headers.Authorization.Should().BeNull();
        request.Headers.Accept.ToString().Should().Contain("image/jpeg");
    }

    [Theory]
    [InlineData("http://img.example.com/b.jpg", OutboundUrlPolicy.NotHttps)]
    [InlineData("https://10.0.0.1/b.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://169.254.169.254/latest/meta-data/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://2130706433/b.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://[::1]/b.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://localhost/b.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://img.example.com:8443/b.jpg", OutboundUrlPolicy.BadPort)]
    [InlineData("https://u:p@img.example.com/b.jpg", OutboundUrlPolicy.Credentials)]
    [InlineData("file:///etc/passwd", OutboundUrlPolicy.NotHttps)]
    [InlineData("//10.0.0.1/b.jpg", OutboundUrlPolicy.PrivateAddress)]
    public async Task Every_redirect_hop_is_checked_again(string location, string expected)
    {
        var (fetcher, handler) = Make(r => r.RequestUri!.AbsolutePath == "/a.jpg" ? Redirect(location) : Image());
        using (fetcher) (await fetcher.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().Be(expected);
        handler.Requests.Should().ContainSingle("the refused hop is never requested");
    }

    [Theory]
    [InlineData(HttpStatusCode.MovedPermanently)]
    [InlineData(HttpStatusCode.Found)]
    [InlineData(HttpStatusCode.SeeOther)]
    [InlineData(HttpStatusCode.TemporaryRedirect)]
    [InlineData(HttpStatusCode.PermanentRedirect)]
    public async Task A_redirect_to_a_public_https_url_is_followed(HttpStatusCode code)
    {
        var (fetcher, handler) = Make(r => r.RequestUri!.AbsolutePath == "/a.jpg" ? Redirect("/b.jpg", code) : Image());
        using (fetcher) (await fetcher.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().BeNull();
        handler.Requests.Select(r => r.RequestUri!.AbsoluteUri).Should().Equal("https://img.example.com/a.jpg", "https://img.example.com/b.jpg");
    }

    [Fact]
    public async Task The_allow_list_applies_to_redirects()
    {
        var (fetcher, _) = Make(r => r.RequestUri!.Host == "img.example.com" ? Redirect("https://other.example.org/b.jpg") : Image(),
            allowed: ["img.example.com"]);
        using (fetcher) (await fetcher.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().Be(OutboundUrlPolicy.HostNotAllowed);
    }

    [Fact]
    public async Task Three_redirects_are_followed_and_a_fourth_is_refused()
    {
        HttpResponseMessage Chain(HttpRequestMessage r, int last)
        {
            int n = int.Parse(r.RequestUri!.AbsolutePath.Trim('/'));
            return n < last ? Redirect($"/{n + 1}") : Image();
        }

        var (three, h3) = Make(r => Chain(r, 3));
        using (three) (await three.FetchAsync("https://img.example.com/0")).ReasonCode.Should().BeNull();
        h3.Requests.Should().HaveCount(4);

        var (four, h4) = Make(r => Chain(r, 4));
        using (four) (await four.FetchAsync("https://img.example.com/0")).ReasonCode.Should().Be(OutboundImageFetcher.TooManyRedirects);
        h4.Requests.Should().HaveCount(4, "the fourth redirect's target is never requested");
    }

    [Fact]
    public async Task A_redirect_without_a_location_is_refused()
    {
        var (fetcher, _) = Make(_ => Redirect(null));
        using (fetcher) (await fetcher.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().Be(OutboundImageFetcher.BadRedirect);
    }

    [Theory]
    [InlineData(HttpStatusCode.NotFound, "URL_HTTP_404")]
    [InlineData(HttpStatusCode.Forbidden, "URL_HTTP_403")]
    [InlineData(HttpStatusCode.InternalServerError, "URL_HTTP_500")]
    [InlineData(HttpStatusCode.NotModified, "URL_HTTP_304")]
    [InlineData(HttpStatusCode.NoContent, OutboundImageFetcher.NotImage)]
    public async Task Error_statuses_are_reported_by_number(HttpStatusCode code, string expected)
    {
        var (fetcher, _) = Make(_ => new HttpResponseMessage(code));
        using (fetcher) (await fetcher.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().Be(expected);
    }

    [Theory]
    [InlineData("text/html", OutboundImageFetcher.NotImage)]
    [InlineData("image/svg+xml", OutboundImageFetcher.NotImage)]
    [InlineData("image/gif", OutboundImageFetcher.NotImage)]
    [InlineData("application/octet-stream", OutboundImageFetcher.NotImage)]
    [InlineData("image/png", null)]
    [InlineData("image/webp", null)]
    [InlineData("IMAGE/JPEG", null)]
    public async Task Only_jpeg_png_and_webp_content_types_are_read(string type, string? expected)
    {
        var (fetcher, _) = Make(_ => Image(type: type));
        using (fetcher) (await fetcher.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().Be(expected);
    }

    [Fact]
    public async Task More_than_5_MB_is_refused_whether_declared_or_not()
    {
        var exact = new byte[OutboundImageFetcher.MaxBytes];
        var (ok, _) = Make(_ => Image(exact));
        using (ok) (await ok.FetchAsync("https://img.example.com/a.jpg")).Content.Should().HaveCount((int)OutboundImageFetcher.MaxBytes);

        var (declared, _) = Make(_ => Image(new byte[OutboundImageFetcher.MaxBytes + 1]));
        using (declared) (await declared.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().Be(OutboundImageFetcher.TooLarge);

        var (streamed, _) = Make(_ =>
        {
            var content = new StreamContent(new UnknownLengthStream(OutboundImageFetcher.MaxBytes + 1));
            content.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = content };
        });
        using (streamed) (await streamed.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().Be(OutboundImageFetcher.TooLarge);
    }

    [Fact]
    public async Task A_declared_length_over_5_MB_is_refused_before_the_body_is_read()
    {
        var (fetcher, _) = Make(_ =>
        {
            var content = new StreamContent(new UnreadableStream());
            content.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
            content.Headers.ContentLength = OutboundImageFetcher.MaxBytes + 1;
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = content };
        });
        using (fetcher) (await fetcher.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().Be(OutboundImageFetcher.TooLarge);
    }

    [Fact]
    public async Task A_slow_answer_is_cut_off_by_the_total_time_limit()
    {
        var handler = new StubHandler(async (_, ct) =>
        {
            await Task.Delay(TimeSpan.FromSeconds(30), ct);
            return Image();
        });
        using var fetcher = new OutboundImageFetcher(new OutboundImageFetchOptions([]), new OutboundFetchHooks { Handler = handler, TotalTimeout = TimeSpan.FromMilliseconds(300) });
        (await fetcher.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().Be(OutboundImageFetcher.Timeout);
    }

    [Theory]
    [InlineData("URL_PRIVATE_ADDRESS")]
    [InlineData("URL_DNS_FAILED")]
    [InlineData("URL_CONNECT_FAILED")]
    public async Task A_refusal_raised_while_connecting_comes_back_as_its_code(string code)
    {
        var handler = new StubHandler((_, _) => throw new HttpRequestException("connect", new OutboundFetchRefusedException(code)));
        using var fetcher = new OutboundImageFetcher(new OutboundImageFetchOptions([]), new OutboundFetchHooks { Handler = handler });
        (await fetcher.FetchAsync("https://img.example.com/a.jpg")).ReasonCode.Should().Be(code);
    }

    [Fact]
    public async Task One_download_per_host_and_at_most_four_at_once()
    {
        StubHandler Slow() => new(async (_, ct) =>
        {
            await Task.Delay(80, ct);
            return Image();
        });

        var sameHost = Slow();
        using (var fetcher = new OutboundImageFetcher(new OutboundImageFetchOptions([]), new OutboundFetchHooks { Handler = sameHost }))
            await Task.WhenAll(Enumerable.Range(0, 6).Select(i => fetcher.FetchAsync($"https://img.example.com/{i}.jpg")));
        sameHost.MaxActive.Should().Be(1);

        var manyHosts = Slow();
        using (var fetcher = new OutboundImageFetcher(new OutboundImageFetchOptions([]), new OutboundFetchHooks { Handler = manyHosts }))
            await Task.WhenAll(Enumerable.Range(0, 12).Select(i => fetcher.FetchAsync($"https://img{i}.example.com/a.jpg")));
        manyHosts.MaxActive.Should().Be(OutboundImageFetcher.MaxParallel);
    }

    [Fact]
    public async Task Dns_answers_are_refused_when_any_address_is_not_public()
    {
        async Task<string?> Resolve(params string[] answers)
        {
            using var fetcher = new OutboundImageFetcher(new OutboundImageFetchOptions([]),
                new OutboundFetchHooks { Resolve = (_, _) => Task.FromResult(answers.Select(IPAddress.Parse).ToArray()) });
            try
            {
                await fetcher.ResolveCheckedAsync("img.example.com", CancellationToken.None);
                return null;
            }
            catch (OutboundFetchRefusedException ex)
            {
                return ex.Code;
            }
        }

        (await Resolve("93.184.216.34")).Should().BeNull();
        (await Resolve("93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946")).Should().BeNull();
        (await Resolve("93.184.216.34", "10.0.0.7")).Should().Be(OutboundUrlPolicy.PrivateAddress);
        (await Resolve("2606:2800:220:1::1", "::ffff:127.0.0.1")).Should().Be(OutboundUrlPolicy.PrivateAddress);
        (await Resolve("169.254.169.254")).Should().Be(OutboundUrlPolicy.PrivateAddress);
        (await Resolve()).Should().Be(OutboundImageFetcher.DnsFailed);
    }

    [Fact]
    public async Task An_ip_literal_is_checked_without_asking_dns_and_a_failed_lookup_is_reported()
    {
        int asked = 0;
        using var literal = new OutboundImageFetcher(new OutboundImageFetchOptions([]),
            new OutboundFetchHooks { Resolve = (_, _) => { asked++; return Task.FromResult(new[] { IPAddress.Parse("8.8.8.8") }); } });
        var refused = await FluentActions.Awaiting(() => literal.ResolveCheckedAsync("127.0.0.1", CancellationToken.None)).Should().ThrowAsync<OutboundFetchRefusedException>();
        refused.Which.Code.Should().Be(OutboundUrlPolicy.PrivateAddress);
        (await literal.ResolveCheckedAsync("[2606:4700::1111]", CancellationToken.None)).Should().Equal(IPAddress.Parse("2606:4700::1111"));
        asked.Should().Be(0);

        using var broken = new OutboundImageFetcher(new OutboundImageFetchOptions([]),
            new OutboundFetchHooks { Resolve = (_, _) => throw new SocketException((int)SocketError.HostNotFound) });
        var failed = await FluentActions.Awaiting(() => broken.ResolveCheckedAsync("nowhere.example", CancellationToken.None)).Should().ThrowAsync<OutboundFetchRefusedException>();
        failed.Which.Code.Should().Be(OutboundImageFetcher.DnsFailed);
    }

    [Theory]
    [InlineData("/b.jpg", "https://img.example.com/b.jpg")]
    [InlineData("b.jpg", "https://img.example.com/p/b.jpg")]
    [InlineData("//cdn.example.org/b.jpg", "https://cdn.example.org/b.jpg")]
    [InlineData("https://cdn.example.org/b.jpg", "https://cdn.example.org/b.jpg")]
    [InlineData("http://cdn.example.org/b.jpg", "http://cdn.example.org/b.jpg")]
    [InlineData("?v=2", "https://img.example.com/p/a.jpg?v=2")]
    [InlineData("  ", null)]
    public void Redirect_targets_are_made_absolute_by_hand(string location, string? expected) =>
        OutboundImageFetcher.NextHop(new Uri("https://img.example.com/p/a.jpg"), location).Should().Be(expected);

    /// <summary>A body that must not be read.</summary>
    private sealed class UnreadableStream : Stream
    {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => throw new IOException("the body was read");
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    /// <summary>A body that does not say its length (chunked), of <paramref name="length"/> bytes.</summary>
    private sealed class UnknownLengthStream(long length) : Stream
    {
        private long _left = length;
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count)
        {
            int n = (int)Math.Min(count, _left);
            _left -= n;
            return n;
        }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
