using Mechware.Domain.Catalog;
using Mechware.Infrastructure.Persistence;

namespace Mechware.Infrastructure.Catalog;

/// <summary>Shared by the bulk import and the staff attribute setter: finds or creates the attribute value for a text.</summary>
internal static class AttributeValueResolver
{
    /// <summary>Boolean text as the stored "true" / "false", or null when it is neither.</summary>
    public static string? NormalizeBoolean(string text) => text.Trim().ToLowerInvariant() switch
    {
        "true" or "yes" or "1" => "true",
        "false" or "no" or "0" => "false",
        _ => null
    };

    /// <summary>The attribute's existing value for this text (a number by its converted value, so "6 kA" finds "6000 A"), or a new one.</summary>
    public static AttributeValue FindOrCreate(MechwareDbContext db, AttributeDefinition definition, string text)
    {
        string value = definition.DataType == AttributeDataType.Boolean ? (NormalizeBoolean(text) ?? "false") : text.Trim();

        AttributeValue? found;
        if (definition.DataType is AttributeDataType.Number or AttributeDataType.Range)
        {
            var (min, max) = UnitCatalog.Parse(text, definition.Unit!, allowRange: definition.DataType == AttributeDataType.Range);
            found = definition.Values.FirstOrDefault(v => v.NumericValue == min && v.NumericMax == max);
        }
        else found = definition.Values.FirstOrDefault(v => string.Equals(v.ValueEn, value, StringComparison.OrdinalIgnoreCase));

        if (found is not null) return found;
        var created = definition.AddValue(Guid.NewGuid(), value, value, definition.Values.Count == 0 ? 0 : definition.Values.Max(v => v.SortOrder) + 1);
        db.AttributeValues.Add(created);
        return created;
    }
}
