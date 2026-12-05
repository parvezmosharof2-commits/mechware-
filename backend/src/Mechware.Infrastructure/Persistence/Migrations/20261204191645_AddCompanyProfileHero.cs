using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mechware.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCompanyProfileHero : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "profile_hero",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    eyebrow_en = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    eyebrow_bn = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    tagline_en = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    tagline_bn = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    lead_en = table.Column<string>(type: "character varying(400)", maxLength: 400, nullable: true),
                    lead_bn = table.Column<string>(type: "character varying(400)", maxLength: 400, nullable: true),
                    cta_projects_en = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    cta_projects_bn = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    cta_contact_en = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    cta_contact_bn = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    poster_key = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    poster_content_type = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    poster_bytes = table.Column<long>(type: "bigint", nullable: true),
                    poster_uploaded_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    video_key = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    video_content_type = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    video_bytes = table.Column<long>(type: "bigint", nullable: true),
                    video_uploaded_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    video_mobile_key = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    video_mobile_content_type = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    video_mobile_bytes = table.Column<long>(type: "bigint", nullable: true),
                    video_mobile_uploaded_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    version = table.Column<int>(type: "integer", nullable: false),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_profile_hero", x => x.id);
                    table.CheckConstraint("ck_profile_hero_poster", "(poster_key IS NULL AND poster_content_type IS NULL AND poster_bytes IS NULL AND poster_uploaded_at IS NULL) OR (poster_key ~ '^content/company-profile/hero/[0-9a-f]{32}\\.jpg$' AND poster_content_type = 'image/jpeg' AND poster_bytes > 0 AND poster_bytes <= 16777216 AND poster_uploaded_at IS NOT NULL)");
                    table.CheckConstraint("ck_profile_hero_singleton", "id = '6d1f3c2a-8b4e-4f7a-9c5d-0e2b1a3c4d5e'");
                    table.CheckConstraint("ck_profile_hero_version", "version >= 0");
                    table.CheckConstraint("ck_profile_hero_video", "(video_key IS NULL AND video_content_type IS NULL AND video_bytes IS NULL AND video_uploaded_at IS NULL) OR (video_key ~ '^content/company-profile/hero/[0-9a-f]{32}-video\\.mp4$' AND video_content_type = 'video/mp4' AND video_bytes > 0 AND video_bytes <= 26214400 AND video_uploaded_at IS NOT NULL)");
                    table.CheckConstraint("ck_profile_hero_video_mobile", "(video_mobile_key IS NULL AND video_mobile_content_type IS NULL AND video_mobile_bytes IS NULL AND video_mobile_uploaded_at IS NULL) OR (video_mobile_key ~ '^content/company-profile/hero/[0-9a-f]{32}-video-mobile\\.mp4$' AND video_mobile_content_type = 'video/mp4' AND video_mobile_bytes > 0 AND video_mobile_bytes <= 10485760 AND video_mobile_uploaded_at IS NOT NULL)");
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "profile_hero");
        }
    }
}
