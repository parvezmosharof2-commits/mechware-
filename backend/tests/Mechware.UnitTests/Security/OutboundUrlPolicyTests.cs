using System.Net;
using FluentAssertions;
using Mechware.Infrastructure.Security;
using Xunit;

namespace Mechware.UnitTests.Security;

/// <summary>
/// C10.4c SSRF rules without network: which addresses count as public (IPv4/IPv6 special ranges at their edges, mapped and
/// embedded forms) and which URLs may be fetched at all (scheme, port, credentials, IP literals in other notations, names that
/// only exist inside a network, the allow-list).
/// </summary>
public class OutboundUrlPolicyTests
{
    [Theory]
    // IPv4: this network, private, CGNAT, loopback, link-local (cloud metadata), IETF, documentation, 6to4 relay, benchmarking,
    // multicast, reserved, broadcast. First and last address of each range where it matters.
    [InlineData("0.0.0.0")]
    [InlineData("0.255.255.255")]
    [InlineData("10.0.0.0")]
    [InlineData("10.255.255.255")]
    [InlineData("100.64.0.0")]
    [InlineData("100.127.255.255")]
    [InlineData("127.0.0.1")]
    [InlineData("127.255.255.255")]
    [InlineData("169.254.0.0")]
    [InlineData("169.254.169.254")]
    [InlineData("169.254.255.255")]
    [InlineData("172.16.0.0")]
    [InlineData("172.31.255.255")]
    [InlineData("192.0.0.0")]
    [InlineData("192.0.0.255")]
    [InlineData("192.0.2.1")]
    [InlineData("192.88.99.1")]
    [InlineData("192.168.0.0")]
    [InlineData("192.168.255.255")]
    [InlineData("198.18.0.0")]
    [InlineData("198.19.255.255")]
    [InlineData("198.51.100.7")]
    [InlineData("203.0.113.9")]
    [InlineData("224.0.0.1")]
    [InlineData("239.255.255.250")]
    [InlineData("240.0.0.1")]
    [InlineData("255.255.255.255")]
    // IPv6: unspecified, loopback, IPv4-mapped private, IPv4-compatible, NAT64 (even of a public address), discard, unique-local,
    // link-local, site-local, multicast, Teredo/IETF, documentation (both), 6to4.
    [InlineData("::")]
    [InlineData("::1")]
    [InlineData("::ffff:127.0.0.1")]
    [InlineData("::ffff:10.0.0.1")]
    [InlineData("::ffff:169.254.169.254")]
    [InlineData("::ffff:7f00:1")]
    [InlineData("::127.0.0.1")]
    [InlineData("::8.8.8.8")]
    [InlineData("64:ff9b::a00:1")]
    [InlineData("64:ff9b::808:808")]
    [InlineData("64:ff9b:1::1")]
    [InlineData("100::1")]
    [InlineData("fc00::1")]
    [InlineData("fd12:3456:789a::1")]
    [InlineData("fdff:ffff:ffff::1")]
    [InlineData("fe80::1")]
    [InlineData("febf:ffff::1")]
    [InlineData("fec0::1")]
    [InlineData("ff02::1")]
    [InlineData("ff0e::1")]
    [InlineData("2001::1")]
    [InlineData("2001:1ff:ffff::1")]
    [InlineData("2001:db8::1")]
    [InlineData("2001:db8:ffff::1")]
    [InlineData("2002:a00:1::1")]
    [InlineData("2002:808:808::1")]
    [InlineData("3fff::1")]
    [InlineData("3fff:fff::1")]
    [InlineData("1fff:ffff::1")]
    [InlineData("4000::1")]
    [InlineData("e000::1")]
    public void Special_purpose_addresses_are_not_public(string text) =>
        OutboundUrlPolicy.IsPublic(IPAddress.Parse(text)).Should().BeFalse(text);

    [Theory]
    [InlineData("1.1.1.1")]
    [InlineData("8.8.8.8")]
    [InlineData("1.0.0.0")]
    [InlineData("9.255.255.255")]
    [InlineData("11.0.0.0")]
    [InlineData("100.63.255.255")]
    [InlineData("100.128.0.0")]
    [InlineData("126.255.255.255")]
    [InlineData("128.0.0.0")]
    [InlineData("169.253.255.255")]
    [InlineData("169.255.0.0")]
    [InlineData("172.15.255.255")]
    [InlineData("172.32.0.0")]
    [InlineData("192.0.1.0")]
    [InlineData("192.0.3.0")]
    [InlineData("192.88.98.255")]
    [InlineData("192.88.100.0")]
    [InlineData("192.167.255.255")]
    [InlineData("192.169.0.0")]
    [InlineData("198.17.255.255")]
    [InlineData("198.20.0.0")]
    [InlineData("198.51.99.255")]
    [InlineData("198.51.101.0")]
    [InlineData("203.0.112.255")]
    [InlineData("203.0.114.0")]
    [InlineData("223.255.255.255")]
    [InlineData("::ffff:8.8.8.8")]
    [InlineData("2000::1")]
    [InlineData("2001:200::1")]
    [InlineData("2001:db7:ffff::1")]
    [InlineData("2001:db9::1")]
    [InlineData("2001:4860:4860::8888")]
    [InlineData("2003::1")]
    [InlineData("2606:4700:4700::1111")]
    [InlineData("2a00:1450:4001::1")]
    [InlineData("3ffe:ffff::1")]
    [InlineData("3fff:1000::1")]
    public void Global_unicast_addresses_are_public(string text) =>
        OutboundUrlPolicy.IsPublic(IPAddress.Parse(text)).Should().BeTrue(text);

    [Theory]
    [InlineData("https://example.com/a.jpg")]
    [InlineData("https://example.com:443/a.jpg")]
    [InlineData("HTTPS://EXAMPLE.COM/A.JPG")]
    [InlineData("https://cdn.example.co.uk/p/1.png?w=800")]
    [InlineData("https://8.8.8.8/x.jpg")]
    [InlineData("https://[2606:4700:4700::1111]/x.jpg")]
    [InlineData("https://xn--bcher-kva.example/a.jpg")]
    public void Public_https_urls_on_port_443_are_allowed(string url) =>
        OutboundUrlPolicy.Check(url, []).ReasonCode.Should().BeNull(url);

    [Theory]
    [InlineData("http://example.com/a.jpg", OutboundUrlPolicy.NotHttps)]
    [InlineData("ftp://example.com/a.jpg", OutboundUrlPolicy.NotHttps)]
    [InlineData("file:///etc/passwd", OutboundUrlPolicy.NotHttps)]
    [InlineData("gopher://example.com/", OutboundUrlPolicy.NotHttps)]
    [InlineData("https://example.com:8443/a.jpg", OutboundUrlPolicy.BadPort)]
    [InlineData("https://example.com:80/a.jpg", OutboundUrlPolicy.BadPort)]
    [InlineData("https://example.com:0443/a.jpg", null)]
    [InlineData("https://user:pass@example.com/a.jpg", OutboundUrlPolicy.Credentials)]
    [InlineData("https://user@example.com/a.jpg", OutboundUrlPolicy.Credentials)]
    [InlineData("https://127.0.0.1/a.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://10.1.2.3/a.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://169.254.169.254/latest/meta-data/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://0.0.0.0/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://2130706433/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://0x7f.1/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://0x7f000001/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://017700000001/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://0177.0.0.1/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://127.1/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://0/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://[::1]/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://[::]/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://[::ffff:127.0.0.1]/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://[::ffff:7f00:1]/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://[::ffff:a9fe:a9fe]/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://[fd00::1]/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://[fe80::1]/", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://localhost/a.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://LOCALHOST./a.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://intranet/a.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://img.localhost/a.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://example.123/a.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://example.0x1f/a.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://1.2.3.4.5/a.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("https://exa mple.com/a.jpg", OutboundUrlPolicy.Invalid)]
    [InlineData("https://-img.example.com/a.jpg", OutboundUrlPolicy.Invalid)]
    [InlineData("https://example.com/a\\b.jpg", OutboundUrlPolicy.Invalid)]
    [InlineData("https://bücher.example/a.jpg", OutboundUrlPolicy.Invalid)]
    [InlineData("https://example.com/‮gpj.exe", OutboundUrlPolicy.Invalid)]
    [InlineData("", OutboundUrlPolicy.Invalid)]
    [InlineData("   ", OutboundUrlPolicy.Invalid)]
    [InlineData(null, OutboundUrlPolicy.Invalid)]
    [InlineData("not-a-url", OutboundUrlPolicy.Invalid)]
    [InlineData("https:///a.jpg", OutboundUrlPolicy.Invalid)]
    public void Url_rules(string? url, string? expected) =>
        OutboundUrlPolicy.Check(url, []).ReasonCode.Should().Be(expected, url);

    [Theory]
    [InlineData("https://[fe80::1%25eth0]/a.jpg")]
    [InlineData("/relative/a.jpg")]   // invalid on Windows, a file: URL on Linux; refused either way
    public void Other_forms_are_refused_too(string url) =>
        OutboundUrlPolicy.Check(url, []).Allowed.Should().BeFalse(url);

    [Fact]
    public void Urls_longer_than_2048_characters_are_refused()
    {
        string head = "https://example.com/";
        OutboundUrlPolicy.Check(head + new string('a', 2048 - head.Length), []).ReasonCode.Should().BeNull();
        OutboundUrlPolicy.Check(head + new string('a', 2049 - head.Length), []).ReasonCode.Should().Be(OutboundUrlPolicy.TooLong);
    }

    [Theory]
    [InlineData("https://img.example.com/a.jpg", null)]
    [InlineData("https://IMG.example.com./a.jpg", null)]
    [InlineData("https://cdn.example.net/a.jpg", null)]
    [InlineData("https://a.b.example.net/a.jpg", null)]
    [InlineData("https://example.net/a.jpg", OutboundUrlPolicy.HostNotAllowed)]
    [InlineData("https://badexample.net/a.jpg", OutboundUrlPolicy.HostNotAllowed)]
    [InlineData("https://www.example.com/a.jpg", OutboundUrlPolicy.HostNotAllowed)]
    [InlineData("https://img.example.com.evil.test/a.jpg", OutboundUrlPolicy.HostNotAllowed)]
    [InlineData("https://8.8.8.8/a.jpg", OutboundUrlPolicy.HostNotAllowed)]
    [InlineData("https://127.0.0.1/a.jpg", OutboundUrlPolicy.PrivateAddress)]
    [InlineData("http://img.example.com/a.jpg", OutboundUrlPolicy.NotHttps)]
    public void The_allow_list_limits_hosts_but_never_lifts_the_other_rules(string url, string? expected) =>
        OutboundUrlPolicy.Check(url, ["img.example.com", "*.example.net"]).ReasonCode.Should().Be(expected, url);

    [Fact]
    public void Allow_list_entries_are_normalised_and_bad_ones_stop_start_up()
    {
        OutboundUrlPolicy.NormaliseAllowList(["IMG.Example.com", " *.cdn.example.net. ", null, "", "a.example.org, b.example.org"])
            .Should().Equal("img.example.com", "*.cdn.example.net", "a.example.org", "b.example.org");
        foreach (var bad in new[] { "127.0.0.1", "*", "*.", "https://example.com", "example.com/path", "ex*ample.com", "[::1]", "a..b" })
            FluentActions.Invoking(() => OutboundUrlPolicy.NormaliseAllowList([bad])).Should().Throw<InvalidOperationException>(bad);
    }

    [Fact]
    public void The_host_is_given_to_dns_in_lower_case_punycode_without_brackets()
    {
        OutboundUrlPolicy.HostOf(new Uri("https://IMG.Example.COM/a.jpg")).Should().Be("img.example.com");
        OutboundUrlPolicy.HostOf(new Uri("https://[2606:4700::1111]/a.jpg")).Should().Be("2606:4700::1111");
    }
}
