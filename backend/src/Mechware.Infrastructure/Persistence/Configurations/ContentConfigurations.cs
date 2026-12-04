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

/// <summary>The company profile's projects. The CHECKs repeat the domain's rules (key format, the two lists, the year, the carousel).</summary>
internal sealed class ProfileProjectConfiguration : IEntityTypeConfiguration<ProfileProject>
{
    public void Configure(EntityTypeBuilder<ProfileProject> b)
    {
        b.ToTable("profile_projects", t =>
        {
            t.HasCheckConstraint("ck_profile_projects_key", "key ~ '^[a-z0-9-]{2,40}$'");
            t.HasCheckConstraint("ck_profile_projects_tech", "tech IN ('siemens', 'mitsubishi', 'delta', 'yaskawa', 'omron', 'schneider', 'other')");
            t.HasCheckConstraint("ck_profile_projects_sector",
                "sector IS NULL OR sector IN ('textile', 'food', 'pharma', 'paper', 'electronics', 'chemicals', 'steel', 'water')");
            t.HasCheckConstraint("ck_profile_projects_year", "year IS NULL OR year BETWEEN 2000 AND 2100");
            t.HasCheckConstraint("ck_profile_projects_featured",
                "(is_featured AND featured_order IS NOT NULL AND featured_order >= 0) OR (NOT is_featured AND featured_order IS NULL)");
            t.HasCheckConstraint("ck_profile_projects_sort_order", "sort_order >= 0");
            t.HasCheckConstraint("ck_profile_projects_text",
                "length(btrim(title_en)) > 0 AND length(btrim(summary_en)) > 0 AND length(btrim(industry_en)) > 0 " +
                "AND length(btrim(technology_en)) > 0 AND length(btrim(story_en)) > 0 AND length(btrim(did_en)) > 0");
        });
        b.MapAudit();
        b.Property(p => p.Key).HasColumnName("key").HasMaxLength(ProfileProjectRules.MaxKeyLength).IsRequired();
        b.Property(p => p.SortOrder).HasColumnName("sort_order");
        b.Property(p => p.IsPublished).HasColumnName("is_published");
        b.Property(p => p.IsFeatured).HasColumnName("is_featured");
        b.Property(p => p.FeaturedOrder).HasColumnName("featured_order");
        b.Property(p => p.Year).HasColumnName("year");
        b.Property(p => p.Tech).HasColumnName("tech").HasMaxLength(20).IsRequired();
        b.Property(p => p.Sector).HasColumnName("sector").HasMaxLength(20);
        b.Property(p => p.MadeInBd).HasColumnName("made_in_bd");
        b.Property(p => p.TitleEn).HasColumnName("title_en").HasMaxLength(ProfileProjectRules.MaxTitle).IsRequired();
        b.Property(p => p.TitleBn).HasColumnName("title_bn").HasMaxLength(ProfileProjectRules.MaxTitle);
        b.Property(p => p.SummaryEn).HasColumnName("summary_en").HasMaxLength(ProfileProjectRules.MaxSummary).IsRequired();
        b.Property(p => p.SummaryBn).HasColumnName("summary_bn").HasMaxLength(ProfileProjectRules.MaxSummary);
        b.Property(p => p.ClientEn).HasColumnName("client_en").HasMaxLength(ProfileProjectRules.MaxClient);
        b.Property(p => p.ClientBn).HasColumnName("client_bn").HasMaxLength(ProfileProjectRules.MaxClient);
        b.Property(p => p.IndustryEn).HasColumnName("industry_en").HasMaxLength(ProfileProjectRules.MaxIndustry).IsRequired();
        b.Property(p => p.IndustryBn).HasColumnName("industry_bn").HasMaxLength(ProfileProjectRules.MaxIndustry);
        b.Property(p => p.TechnologyEn).HasColumnName("technology_en").HasMaxLength(ProfileProjectRules.MaxTechnology).IsRequired();
        b.Property(p => p.TechnologyBn).HasColumnName("technology_bn").HasMaxLength(ProfileProjectRules.MaxTechnology);
        b.Property(p => p.StoryEn).HasColumnName("story_en").HasMaxLength(ProfileProjectRules.MaxStory).IsRequired();
        b.Property(p => p.StoryBn).HasColumnName("story_bn").HasMaxLength(ProfileProjectRules.MaxStory);
        b.Property(p => p.DidEn).HasColumnName("did_en").HasMaxLength(ProfileProjectRules.MaxDid).IsRequired();
        b.Property(p => p.DidBn).HasColumnName("did_bn").HasMaxLength(ProfileProjectRules.MaxDid);
        b.Property(p => p.CreatedBy).HasColumnName("created_by");
        b.HasOne<User>().WithMany().HasForeignKey(p => p.CreatedBy).OnDelete(DeleteBehavior.SetNull);
        b.HasMany(p => p.Photos).WithOne().HasForeignKey(p => p.ProjectId).OnDelete(DeleteBehavior.Cascade);
        b.Navigation(p => p.Photos).UsePropertyAccessMode(PropertyAccessMode.Field);
        b.HasOne(p => p.Video).WithOne().HasForeignKey<ProfileProjectVideo>(v => v.ProjectId).OnDelete(DeleteBehavior.Cascade);
        b.HasIndex(p => p.Key).IsUnique().HasDatabaseName("ux_profile_projects_key");
        b.HasIndex(p => p.SortOrder).HasDatabaseName("ix_profile_projects_sort_order");
        b.HasIndex(p => p.CreatedBy).HasDatabaseName("ix_profile_projects_created_by");
    }
}

internal sealed class ProfileProjectPhotoConfiguration : IEntityTypeConfiguration<ProfileProjectPhoto>
{
    public void Configure(EntityTypeBuilder<ProfileProjectPhoto> b)
    {
        b.ToTable("profile_project_photos", t =>
        {
            t.HasCheckConstraint("ck_profile_project_photos_keys",
                "full_key = 'content/company-profile/projects/' || replace(id::text, '-', '') || '.jpg' AND " +
                "thumb_key = 'content/company-profile/projects/' || replace(id::text, '-', '') || '-thumb.jpg'");
            t.HasCheckConstraint("ck_profile_project_photos_file", "width > 0 AND height > 0 AND sha256 ~ '^[0-9a-f]{64}$'");
            t.HasCheckConstraint("ck_profile_project_photos_caption", "length(btrim(caption_en)) > 0");
            t.HasCheckConstraint("ck_profile_project_photos_sort_order", "sort_order >= 0");
        });
        b.MapAudit(updated: false);
        b.Property(p => p.ProjectId).HasColumnName("project_id");
        b.Property(p => p.Sha256).HasColumnName("sha256").HasMaxLength(64).IsFixedLength().IsRequired();
        b.Property(p => p.FullKey).HasColumnName("full_key").HasMaxLength(120).IsRequired();
        b.Property(p => p.ThumbKey).HasColumnName("thumb_key").HasMaxLength(120).IsRequired();
        b.Property(p => p.Width).HasColumnName("width");
        b.Property(p => p.Height).HasColumnName("height");
        b.Property(p => p.CaptionEn).HasColumnName("caption_en").HasMaxLength(ProfileProjectRules.MaxCaption).IsRequired();
        b.Property(p => p.CaptionBn).HasColumnName("caption_bn").HasMaxLength(ProfileProjectRules.MaxCaption);
        b.Property(p => p.SortOrder).HasColumnName("sort_order");
        b.HasIndex(p => new { p.ProjectId, p.Sha256 }).IsUnique().HasDatabaseName("ux_profile_project_photos_project_sha256");
    }
}

internal sealed class ProfileProjectVideoConfiguration : IEntityTypeConfiguration<ProfileProjectVideo>
{
    public void Configure(EntityTypeBuilder<ProfileProjectVideo> b)
    {
        b.ToTable("profile_project_videos", t =>
        {
            t.HasCheckConstraint("ck_profile_project_videos_key", "key = 'content/company-profile/projects/' || replace(id::text, '-', '') || '.mp4'");
            t.HasCheckConstraint("ck_profile_project_videos_file", $"bytes > 0 AND bytes <= {ProfileProjectRules.MaxVideoBytes} AND sha256 ~ '^[0-9a-f]{{64}}$'");
        });
        b.MapAudit(updated: false);
        b.Property(v => v.ProjectId).HasColumnName("project_id");
        b.Property(v => v.Key).HasColumnName("key").HasMaxLength(120).IsRequired();
        b.Property(v => v.Bytes).HasColumnName("bytes");
        b.Property(v => v.Sha256).HasColumnName("sha256").HasMaxLength(64).IsFixedLength().IsRequired();
        b.HasIndex(v => v.ProjectId).IsUnique().HasDatabaseName("ux_profile_project_videos_project_id");
    }
}

/// <summary>
/// The company profile's hero: one row (a CHECK pins the id). Each media slot is wholly empty or wholly filled, with our key, our
/// content type and a size within the slot's limit.
/// </summary>
internal sealed class ProfileHeroConfiguration : IEntityTypeConfiguration<ProfileHero>
{
    public void Configure(EntityTypeBuilder<ProfileHero> b)
    {
        b.ToTable("profile_hero", t =>
        {
            t.HasCheckConstraint("ck_profile_hero_singleton", $"id = '{ProfileHeroRules.SingletonId}'");
            t.HasCheckConstraint("ck_profile_hero_version", "version >= 0");
            t.HasCheckConstraint("ck_profile_hero_poster", Slot("poster", "\\.jpg", ProfileHeroRules.PosterContentType, ProfileHeroRules.MaxPosterBytes));
            t.HasCheckConstraint("ck_profile_hero_video", Slot("video", "-video\\.mp4", ProfileHeroRules.VideoContentType, ProfileHeroRules.MaxVideoBytes));
            t.HasCheckConstraint("ck_profile_hero_video_mobile",
                Slot("video_mobile", "-video-mobile\\.mp4", ProfileHeroRules.VideoContentType, ProfileHeroRules.MaxVideoMobileBytes));
        });
        b.MapAudit();
        b.Property(h => h.EyebrowEn).HasColumnName("eyebrow_en").HasMaxLength(ProfileHeroRules.MaxEyebrow);
        b.Property(h => h.EyebrowBn).HasColumnName("eyebrow_bn").HasMaxLength(ProfileHeroRules.MaxEyebrow);
        b.Property(h => h.TaglineEn).HasColumnName("tagline_en").HasMaxLength(ProfileHeroRules.MaxTagline);
        b.Property(h => h.TaglineBn).HasColumnName("tagline_bn").HasMaxLength(ProfileHeroRules.MaxTagline);
        b.Property(h => h.LeadEn).HasColumnName("lead_en").HasMaxLength(ProfileHeroRules.MaxLead);
        b.Property(h => h.LeadBn).HasColumnName("lead_bn").HasMaxLength(ProfileHeroRules.MaxLead);
        b.Property(h => h.CtaProjectsEn).HasColumnName("cta_projects_en").HasMaxLength(ProfileHeroRules.MaxCta);
        b.Property(h => h.CtaProjectsBn).HasColumnName("cta_projects_bn").HasMaxLength(ProfileHeroRules.MaxCta);
        b.Property(h => h.CtaContactEn).HasColumnName("cta_contact_en").HasMaxLength(ProfileHeroRules.MaxCta);
        b.Property(h => h.CtaContactBn).HasColumnName("cta_contact_bn").HasMaxLength(ProfileHeroRules.MaxCta);
        b.Property(h => h.PosterKey).HasColumnName("poster_key").HasMaxLength(120);
        b.Property(h => h.PosterContentType).HasColumnName("poster_content_type").HasMaxLength(40);
        b.Property(h => h.PosterBytes).HasColumnName("poster_bytes");
        b.Property(h => h.PosterUploadedAtUtc).HasColumnName("poster_uploaded_at");
        b.Property(h => h.VideoKey).HasColumnName("video_key").HasMaxLength(120);
        b.Property(h => h.VideoContentType).HasColumnName("video_content_type").HasMaxLength(40);
        b.Property(h => h.VideoBytes).HasColumnName("video_bytes");
        b.Property(h => h.VideoUploadedAtUtc).HasColumnName("video_uploaded_at");
        b.Property(h => h.VideoMobileKey).HasColumnName("video_mobile_key").HasMaxLength(120);
        b.Property(h => h.VideoMobileContentType).HasColumnName("video_mobile_content_type").HasMaxLength(40);
        b.Property(h => h.VideoMobileBytes).HasColumnName("video_mobile_bytes");
        b.Property(h => h.VideoMobileUploadedAtUtc).HasColumnName("video_mobile_uploaded_at");
        b.Property(h => h.Version).HasColumnName("version");
    }

    /// <summary>All four columns empty, or our key, type, a size in range and a time.</summary>
    private static string Slot(string column, string keySuffix, string contentType, long maxBytes) =>
        $"({column}_key IS NULL AND {column}_content_type IS NULL AND {column}_bytes IS NULL AND {column}_uploaded_at IS NULL) OR " +
        $"({column}_key ~ '^content/company-profile/hero/[0-9a-f]{{32}}{keySuffix}$' AND {column}_content_type = '{contentType}' " +
        $"AND {column}_bytes > 0 AND {column}_bytes <= {maxBytes} AND {column}_uploaded_at IS NOT NULL)";
}

/// <summary>The company profile's client names; unique ignoring case through the folded name.</summary>
internal sealed class ProfileClientConfiguration : IEntityTypeConfiguration<ProfileClient>
{
    public void Configure(EntityTypeBuilder<ProfileClient> b)
    {
        b.ToTable("profile_clients", t =>
        {
            t.HasCheckConstraint("ck_profile_clients_name", "length(btrim(name)) > 0");
            t.HasCheckConstraint("ck_profile_clients_sort_order", "sort_order >= 0");
        });
        b.MapAudit();
        b.Property(c => c.Name).HasColumnName("name").HasMaxLength(ProfileClient.MaxNameLength).IsRequired();
        b.Property(c => c.NormalizedName).HasColumnName("normalized_name").HasMaxLength(ProfileClient.MaxNameLength * 2).IsRequired();
        b.Property(c => c.SortOrder).HasColumnName("sort_order");
        b.Property(c => c.IsPublished).HasColumnName("is_published");
        b.HasIndex(c => c.NormalizedName).IsUnique().HasDatabaseName("ux_profile_clients_normalized_name");
        b.HasIndex(c => c.SortOrder).HasDatabaseName("ix_profile_clients_sort_order");
    }
}
