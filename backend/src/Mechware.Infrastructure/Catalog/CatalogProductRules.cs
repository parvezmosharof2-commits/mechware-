using System.Globalization;
using System.Text;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common;
using Mechware.Domain.Common.Enums;
using Mechware.Domain.Common.ValueObjects;

namespace Mechware.Infrastructure.Catalog;

/// <summary>One refusal of a product field: the import column it belongs to, a stable code and a message for people.</summary>
public readonly record struct ProductRuleError(string Column, string Code, string Message);

/// <summary>
/// The product and first-SKU rules shared by the bulk import (C10.1/C10.2) and the single "New product" form (C1.9): text
/// cleaning, slug, titles, SKU, part number, price, order units, supply status, and how a draft and its SKU are built. One
/// implementation, so what the form accepts the import accepts too. Columns are the import's names (docs/catalog/IMPORT_FORMAT.md);
/// the form maps them to its own field names.
/// </summary>
public static class CatalogProductRules
{
    public const string FormulaStarts = "=+-@\t\r";
    public const int MaxTitleLength = 255;
    public const int MaxSkuLength = 100;
    public const decimal DefaultWeightKg = 0.5m;
    public const string SellerNotApproved = "The seller does not exist or is not approved.";

    /// <summary>NFC-normalises and trims; flags a text value that starts like a spreadsheet formula.</summary>
    public static string Clean(string column, string? raw, bool numeric, Action<ProductRuleError> report)
    {
        raw ??= string.Empty;
        if (raw.Length > 0 && FormulaStarts.Contains(raw[0]) && !numeric)
            report(new(column, "FORMULA_INJECTION", "A value may not start with = + - @ or a tab or carriage return (spreadsheet formula risk)."));
        try
        {
            return raw.Trim().Normalize(NormalizationForm.FormC);
        }
        catch (ArgumentException)
        {
            report(new(column, "INVALID_TEXT", "The text contains invalid Unicode."));
            return string.Empty;
        }
    }

    public static void Required(string column, string value, string label, Action<ProductRuleError> report)
    {
        if (value.Length == 0) report(new(column, "REQUIRED", $"{label} is required."));
    }

    public static void CheckSlug(string slug, Action<ProductRuleError> report)
    {
        if (slug.Length > 0 && !Slug.IsValid(slug))
            report(new("product_slug", "INVALID_SLUG", "The slug must be lower-case letters, digits and single hyphens (at most 255 characters)."));
    }

    public static void CheckTitle(string column, string title, Action<ProductRuleError> report)
    {
        if (title.Length > MaxTitleLength) report(new(column, "TOO_LONG", $"The title is at most {MaxTitleLength} characters."));
    }

    /// <summary>SKUs are stored in capitals, so "ab-1" and "AB-1" are one SKU.</summary>
    public static string NormaliseSku(string sku) => sku.ToUpperInvariant();

    public static void CheckSku(string sku, Action<ProductRuleError> report)
    {
        if (sku.Length > MaxSkuLength || sku.Any(c => char.IsWhiteSpace(c) || char.IsControl(c)))
            report(new("sku", "INVALID_SKU", $"A SKU is at most {MaxSkuLength} characters, without spaces or control characters."));
    }

    /// <summary>The form of a non-empty part number; its comparison key is <see cref="PartNumbers.Normalise"/>. Returns whether it is usable.</summary>
    public static bool CheckPartNumber(string pn, Action<ProductRuleError> report)
    {
        if (pn.Length > PartNumbers.MaxLength)
        {
            report(new("manufacturer_part_number", "TOO_LONG", $"A part number is at most {PartNumbers.MaxLength} characters."));
            return false;
        }

        if (pn.Any(c => char.IsControl(c) || char.GetUnicodeCategory(c) == UnicodeCategory.Format) || PartNumbers.Normalise(pn).Length < 2)
        {
            report(new("manufacturer_part_number", "INVALID_PART_NUMBER", "A part number needs at least two letters or digits and no control or invisible characters."));
            return false;
        }

        return true;
    }

    public static bool TryParsePrice(string text, out decimal price) =>
        decimal.TryParse(text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out price);

    /// <summary>The VAT-inclusive catalogue price in taka: above zero, at most 2 decimals, in range.</summary>
    public static void CheckPrice(decimal price, Action<ProductRuleError> report)
    {
        if (price <= 0) report(new("price_bdt", "PRICE_NOT_POSITIVE", "The price must be greater than zero."));
        else if (price != decimal.Round(price, 2)) report(new("price_bdt", "PRICE_PRECISION", "The price has at most 2 decimals."));
        else if (price > UnitCatalog.MaxValue) report(new("price_bdt", "PRICE_TOO_LARGE", "The price is out of range."));
    }

    /// <summary>Taka to poisha; call only for a price <see cref="CheckPrice"/> accepted.</summary>
    public static long ToMinor(decimal price) => (long)(price * 100m);

    /// <summary>A whole-number cell: null when empty, 0 (always refused) when it is not a plain whole number.</summary>
    public static int? ParseCount(string text) =>
        text.Length == 0 ? null : int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out int value) ? value : 0;

    /// <summary>Minimum order quantity 1..<see cref="OrderLimits.MaxQuantityPerLine"/>, pack size at least 1, and a whole number of packs.</summary>
    public static void CheckOrderUnits(int? moq, int? pack, Action<ProductRuleError> report)
    {
        bool ok = true;
        if (moq is { } m && (m < 1 || m > OrderLimits.MaxQuantityPerLine))
        {
            report(new("min_order_qty", "INVALID_MOQ", $"The minimum order quantity is a whole number from 1 to {OrderLimits.MaxQuantityPerLine}."));
            ok = false;
        }

        if (pack is < 1)
        {
            report(new("pack_size", "INVALID_PACK_SIZE", "The pack size is a whole number of at least 1."));
            ok = false;
        }

        if (ok && (moq ?? 1) % (pack ?? 1) != 0)
            report(new("min_order_qty", "MOQ_NOT_PACK_MULTIPLE", "The minimum order quantity must be a whole number of packs."));
    }

    /// <summary>active, nrnd or obsolete (any case); null for an empty value or a refused one.</summary>
    public static SupplyStatus? CheckSupplyStatus(string text, Action<ProductRuleError> report)
    {
        if (text.Length == 0) return null;
        if (text.All(char.IsLetter) && Enum.TryParse<SupplyStatus>(text, true, out var status)) return status;
        report(new("supply_status", "INVALID_SUPPLY_STATUS", "Use active, nrnd or obsolete."));
        return null;
    }

    /// <summary>A new draft product as the import and the form create it (no SKU yet; see <see cref="AddSku"/>).</summary>
    public static Product NewDraft(Guid id, Guid sellerId, Guid categoryId, Guid? brandId, string titleEn, string titleBn, string slug,
        SupplyStatus? supply, string? datasheetUrl)
    {
        var product = new Product(id, sellerId, categoryId, brandId, titleEn, titleBn, slug, "", "", "");
        if (datasheetUrl is not null) product.SetContent("[]", "{}", datasheetUrl, null);
        if (supply is { } s && s != SupplyStatus.Active) product.SetSupply(s, null);
        return product;
    }

    /// <summary>Adds a SKU with its part number, price (poisha) and order units; raises the product's update event (search, page cache).</summary>
    public static ProductVariant AddSku(Product product, string sku, string partNumber, long priceMinor, int? moq, int? pack)
    {
        var variant = product.AddVariant(Guid.NewGuid(), sku, null, new Dictionary<string, string> { ["Model"] = partNumber },
            Money.FromMinorUnits(priceMinor, Currency.BDT), null, null, DefaultWeightKg, false);
        variant.SetManufacturerPartNumber(partNumber);
        if (moq is not null || pack is not null) product.SetOrderUnits(variant.Id, moq ?? 1, pack ?? 1);
        return variant;
    }
}
