using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Mechware.Domain.Content;
using Mechware.Domain.Identity;

namespace Mechware.Infrastructure.Persistence.Configurations;

/// <summary>The company-profile photo ribbon. The CHECKs repeat the domain's rules: our keys only, a real digest, a described photo.</summary>
internal sealed class ShowcasePhotoConfiguration : IEntityTypeConfiguration<ShowcasePhoto>
{
    public void Configure(EntityTypeBuilder<ShowcasePhoto> b)
    {
        b.ToTable("showcase_photos", t =>
        {
            t.HasCheckConstraint("ck_showcase_photos_keys",
                "full_key = 'content/company-profile/' || replace(id::text, '-', '') || '.jpg' AND " +
                "thumb_key = 'content/company-profile/' || replace(id::text, '-', '') || '-thumb.jpg'");
            t.HasCheckConstraint("ck_showcase_photos_file", "width > 0 AND height > 0 AND sha256 ~ '^[0-9a-f]{64}$'");
            t.HasCheckConstraint("ck_showcase_photos_alt", "length(btrim(alt_en)) > 0");
            t.HasCheckConstraint("ck_showcase_photos_sort_order", "sort_order >= 0");
        });
        b.MapAudit(updated: false);
        b.Property(p => p.Sha256).HasColumnName("sha256").HasMaxLength(64).IsFixedLength().IsRequired();
        b.Property(p => p.FullKey).HasColumnName("full_key").HasMaxLength(100).IsRequired();
        b.Property(p => p.ThumbKey).HasColumnName("thumb_key").HasMaxLength(100).IsRequired();
        b.Property(p => p.Width).HasColumnName("width");
        b.Property(p => p.Height).HasColumnName("height");
        b.Property(p => p.AltEn).HasColumnName("alt_en").HasMaxLength(ShowcasePhotoRules.MaxAltLength).IsRequired();
        b.Property(p => p.AltBn).HasColumnName("alt_bn").HasMaxLength(ShowcasePhotoRules.MaxAltLength);
        b.Property(p => p.SortOrder).HasColumnName("sort_order");
        b.Property(p => p.CreatedBy).HasColumnName("created_by");
        b.HasOne<User>().WithMany().HasForeignKey(p => p.CreatedBy).OnDelete(DeleteBehavior.SetNull);
        b.HasIndex(p => p.Sha256).IsUnique().HasDatabaseName("ux_showcase_photos_sha256");
        b.HasIndex(p => p.SortOrder).HasDatabaseName("ix_showcase_photos_sort_order");
        b.HasIndex(p => p.CreatedBy).HasDatabaseName("ix_showcase_photos_created_by");
    }
}
