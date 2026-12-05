using System.Text;
using FluentAssertions;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Enums;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Common.ValueObjects;

namespace Mechware.UnitTests.Catalog;

/// <summary>C10.4a product picture rules (security gate): what a file is, which names agree, which sizes pass, keys, and the gallery operations.</summary>
public class ProductImageRulesTests
{
    private static byte[] Bytes(string text) => Encoding.Latin1.GetBytes(text);

    [Theory]
    [InlineData("\xFF\xD8\xFF\xE0\0\x10JFIF\0", ProductImageType.Jpeg)]
    [InlineData("\x89PNG\r\n\x1A\n\0\0\0\x0D", ProductImageType.Png)]
    [InlineData("RIFF\x10\0\0\0WEBPVP8 ", ProductImageType.WebP)]
    [InlineData("RIFF\x10\0\0\0WAVEfmt ", ProductImageType.Unknown)]                   // RIFF but not WebP
    [InlineData("RIFF\x10\0\0\0WEB", ProductImageType.Unknown)]                         // cut short
    [InlineData("<svg xmlns=\"http://www.w3.org/2000/svg\">", ProductImageType.Unknown)]
    [InlineData("<?xml version=\"1.0\"?><svg>", ProductImageType.Unknown)]
    [InlineData("GIF89a\x01\0\x01\0\0\0", ProductImageType.Unknown)]
    [InlineData("%PDF-1.7\n%\xE2\xE3", ProductImageType.Unknown)]
    [InlineData("MZ\x90\0\x03\0\0\0\x04\0\0\0", ProductImageType.Unknown)]
    [InlineData(" \xFF\xD8\xFF\xE0", ProductImageType.Unknown)]                         // the signature must be the first bytes
    [InlineData("\xFF\xD8", ProductImageType.Unknown)]
    [InlineData("", ProductImageType.Unknown)]
    public void TheTypeIsReadFromTheFirstBytes(string head, ProductImageType expected) =>
        ProductImageRules.Detect(Bytes(head)).Should().Be(expected);

    [Theory]
    [InlineData("photo.jpg", ProductImageType.Jpeg, true)]
    [InlineData("PHOTO.JPEG", ProductImageType.Jpeg, true)]
    [InlineData("a.png", ProductImageType.Png, true)]
    [InlineData("a.webp", ProductImageType.WebP, true)]
    [InlineData("image", ProductImageType.Png, true)]                 // no extension (pasted picture)
    [InlineData("a.png", ProductImageType.Jpeg, false)]               // the name says another type
    [InlineData("a.jpg", ProductImageType.Png, false)]
    [InlineData("a.svg", ProductImageType.Png, false)]
    [InlineData("a.jpg.exe", ProductImageType.Jpeg, false)]
    [InlineData("a.", ProductImageType.Jpeg, false)]
    [InlineData("a.jpg", ProductImageType.Unknown, false)]
    public void ANameWithAnExtension_MustAgreeWithTheContent(string name, ProductImageType type, bool ok) =>
        ProductImageRules.NameAgrees(name, type).Should().Be(ok);

    [Theory]
    [InlineData(200, 200, true)]
    [InlineData(6000, 6000, true)]
    [InlineData(199, 800, false)]
    [InlineData(800, 199, false)]
    [InlineData(6001, 800, false)]
    [InlineData(800, 6001, false)]
    public void EachSide_IsBetween200And6000Pixels(int w, int h, bool ok) =>
        (ProductImageRules.SizeProblem(w, h) is null).Should().Be(ok);

    [Fact]
    public void Keys_AreBuiltFromIds_AndMatchTheDatabaseCheck()
    {
        Guid product = Guid.NewGuid(), image = Guid.NewGuid();
        string key = ProductImageRules.KeyFor(product, image);
        key.Should().Be($"products/{product:N}/images/{image:N}.jpg").And.MatchRegex(ProductImageRules.KeyPattern().ToString());
        ProductImageRules.ThumbKeyOf(key).Should().Be($"products/{product:N}/images/{image:N}-thumb.jpg");
        ProductImageRules.KeyPattern().IsMatch("products/../images/x.jpg").Should().BeFalse();
        ProductImageRules.PublicUrl(image).Should().Be($"/api/v1/storefront/product-images/{image:N}");
    }

    [Fact]
    public void AltText_IsCleanedAndCapped()
    {
        ProductImageRules.CleanAlt("  Front ‮ view\r\n of   the drive ").Should().Be("Front view of the drive");
        ProductImageRules.CleanAlt(new string('a', 400)).Should().HaveLength(ProductImageRules.MaxAltLength);
        ProductImageRules.CleanAlt(null).Should().BeEmpty();
    }

    // ----- on the product -----

    private static Product NewProduct()
    {
        var p = new Product(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), null, "Drive", "ড্রাইভ", "drive-" + Guid.NewGuid().ToString("N")[..6], "s", "s", "<p>d</p>");
        p.AddVariant(Guid.NewGuid(), "SKU-" + Guid.NewGuid().ToString("N")[..6], null, new Dictionary<string, string>(), new Money(1000, Currency.BDT), null, null, 0.4m, true);
        return p;
    }

    private static string Hash(int n) => n.ToString("x").PadLeft(64, '0');

    private static ProductMedia Add(Product p, int n)
    {
        var id = Guid.NewGuid();
        return p.AddUploadedImage(id, 800, 600, ProductImageRules.KeyFor(p.Id, id), Hash(n), 1000, null);
    }

    [Fact]
    public void AnUpload_StartsWithTheTitleAsAltText_GoesLast_AndIsServedByOurUrl()
    {
        var p = NewProduct();
        p.AddMedia(Guid.NewGuid(), null, "/seed-media/a.svg", "front view", 1200, 1200);
        var m = Add(p, 1);
        m.Position.Should().Be(1);
        (m.AltText, m.AltTextBn).Should().Be(("Drive", "ড্রাইভ"));
        m.Url.Should().Be(ProductImageRules.PublicUrl(m.Id));
        m.IsUploaded.Should().BeTrue();
    }

    [Fact]
    public void TheSamePicture_IsRefused_AndAtMostTwelveFit()
    {
        var p = NewProduct();
        Add(p, 1);
        FluentActions.Invoking(() => Add(p, 1)).Should().Throw<ConflictException>();
        for (int i = 2; i <= Product.MaxImages; i++) Add(p, i);
        FluentActions.Invoking(() => Add(p, 99)).Should().Throw<ValidationException>().WithMessage("*at most 12*");
    }

    [Fact]
    public void AKeyThatIsNotOurs_IsRefused()
    {
        var p = NewProduct();
        var id = Guid.NewGuid();
        FluentActions.Invoking(() => p.AddUploadedImage(id, 800, 600, ProductImageRules.KeyFor(Guid.NewGuid(), id), Hash(1), 10, null))
            .Should().Throw<ValidationException>();
        FluentActions.Invoking(() => p.AddUploadedImage(id, 800, 600, "products/../../etc/passwd", Hash(1), 10, null))
            .Should().Throw<ValidationException>();
    }

    [Fact]
    public void Reorder_SetMain_Alt_AndRemove_KeepAGaplessOrder()
    {
        var p = NewProduct();
        var a = Add(p, 1);
        var b = Add(p, 2);
        var c = Add(p, 3);

        p.SetMainMedia(c.Id);
        p.Media.OrderBy(m => m.Position).Select(m => m.Id).Should().Equal(c.Id, a.Id, b.Id);

        p.ReorderMedia([b.Id, c.Id, a.Id]);
        p.Media.OrderBy(m => m.Position).Select(m => m.Id).Should().Equal(b.Id, c.Id, a.Id);
        FluentActions.Invoking(() => p.ReorderMedia([b.Id, c.Id])).Should().Throw<ValidationException>("every picture must be listed");
        FluentActions.Invoking(() => p.ReorderMedia([b.Id, b.Id, a.Id])).Should().Throw<ValidationException>("no repeats");
        FluentActions.Invoking(() => p.ReorderMedia([b.Id, c.Id, Guid.NewGuid()])).Should().Throw<ValidationException>("no strangers");

        p.SetMediaAltText(a.Id, "  Side view ", " পাশ থেকে ");
        (a.AltText, a.AltTextBn).Should().Be(("Side view", "পাশ থেকে"));
        p.SetMediaAltText(a.Id, "Side", "  ");
        a.AltTextBn.Should().BeNull();
        FluentActions.Invoking(() => p.SetMediaAltText(a.Id, "   ", "x")).Should().Throw<ValidationException>();

        p.RemoveMedia(c.Id).Should().BeSameAs(c);
        p.Media.OrderBy(m => m.Position).Select(m => (m.Id, m.Position)).Should().Equal((b.Id, 0), (a.Id, 1));
        FluentActions.Invoking(() => p.RemoveMedia(Guid.NewGuid())).Should().Throw<KeyNotFoundException>();
    }
}
