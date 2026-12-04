using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mechware.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCompanyProfileProjects : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "profile_clients",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    normalized_name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    is_published = table.Column<bool>(type: "boolean", nullable: false),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_profile_clients", x => x.id);
                    table.CheckConstraint("ck_profile_clients_name", "length(btrim(name)) > 0");
                    table.CheckConstraint("ck_profile_clients_sort_order", "sort_order >= 0");
                });

            migrationBuilder.CreateTable(
                name: "profile_projects",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    key = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    is_published = table.Column<bool>(type: "boolean", nullable: false),
                    is_featured = table.Column<bool>(type: "boolean", nullable: false),
                    featured_order = table.Column<int>(type: "integer", nullable: true),
                    year = table.Column<int>(type: "integer", nullable: true),
                    tech = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    sector = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: true),
                    made_in_bd = table.Column<bool>(type: "boolean", nullable: false),
                    title_en = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    title_bn = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    summary_en = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    summary_bn = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    client_en = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: true),
                    client_bn = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: true),
                    industry_en = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    industry_bn = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    technology_en = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    technology_bn = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    story_en = table.Column<string>(type: "character varying(1500)", maxLength: 1500, nullable: false),
                    story_bn = table.Column<string>(type: "character varying(1500)", maxLength: 1500, nullable: true),
                    did_en = table.Column<string>(type: "character varying(1500)", maxLength: 1500, nullable: false),
                    did_bn = table.Column<string>(type: "character varying(1500)", maxLength: 1500, nullable: true),
                    created_by = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_profile_projects", x => x.id);
                    table.CheckConstraint("ck_profile_projects_featured", "(is_featured AND featured_order IS NOT NULL AND featured_order >= 0) OR (NOT is_featured AND featured_order IS NULL)");
                    table.CheckConstraint("ck_profile_projects_key", "key ~ '^[a-z0-9-]{2,40}$'");
                    table.CheckConstraint("ck_profile_projects_sector", "sector IS NULL OR sector IN ('textile', 'food', 'pharma', 'paper', 'electronics', 'chemicals', 'steel', 'water')");
                    table.CheckConstraint("ck_profile_projects_sort_order", "sort_order >= 0");
                    table.CheckConstraint("ck_profile_projects_tech", "tech IN ('siemens', 'mitsubishi', 'delta', 'yaskawa', 'omron', 'schneider', 'other')");
                    table.CheckConstraint("ck_profile_projects_text", "length(btrim(title_en)) > 0 AND length(btrim(summary_en)) > 0 AND length(btrim(industry_en)) > 0 AND length(btrim(technology_en)) > 0 AND length(btrim(story_en)) > 0 AND length(btrim(did_en)) > 0");
                    table.CheckConstraint("ck_profile_projects_year", "year IS NULL OR year BETWEEN 2000 AND 2100");
                    table.ForeignKey(
                        name: "FK_profile_projects_users_created_by",
                        column: x => x.created_by,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateTable(
                name: "profile_project_photos",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    project_id = table.Column<Guid>(type: "uuid", nullable: false),
                    sha256 = table.Column<string>(type: "character(64)", fixedLength: true, maxLength: 64, nullable: false),
                    full_key = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    thumb_key = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    width = table.Column<int>(type: "integer", nullable: false),
                    height = table.Column<int>(type: "integer", nullable: false),
                    caption_en = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    caption_bn = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_profile_project_photos", x => x.id);
                    table.CheckConstraint("ck_profile_project_photos_caption", "length(btrim(caption_en)) > 0");
                    table.CheckConstraint("ck_profile_project_photos_file", "width > 0 AND height > 0 AND sha256 ~ '^[0-9a-f]{64}$'");
                    table.CheckConstraint("ck_profile_project_photos_keys", "full_key = 'content/company-profile/projects/' || replace(id::text, '-', '') || '.jpg' AND thumb_key = 'content/company-profile/projects/' || replace(id::text, '-', '') || '-thumb.jpg'");
                    table.CheckConstraint("ck_profile_project_photos_sort_order", "sort_order >= 0");
                    table.ForeignKey(
                        name: "FK_profile_project_photos_profile_projects_project_id",
                        column: x => x.project_id,
                        principalTable: "profile_projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "profile_project_videos",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    project_id = table.Column<Guid>(type: "uuid", nullable: false),
                    key = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    bytes = table.Column<long>(type: "bigint", nullable: false),
                    sha256 = table.Column<string>(type: "character(64)", fixedLength: true, maxLength: 64, nullable: false),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_profile_project_videos", x => x.id);
                    table.CheckConstraint("ck_profile_project_videos_file", "bytes > 0 AND bytes <= 12582912 AND sha256 ~ '^[0-9a-f]{64}$'");
                    table.CheckConstraint("ck_profile_project_videos_key", "key = 'content/company-profile/projects/' || replace(id::text, '-', '') || '.mp4'");
                    table.ForeignKey(
                        name: "FK_profile_project_videos_profile_projects_project_id",
                        column: x => x.project_id,
                        principalTable: "profile_projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_profile_clients_sort_order",
                table: "profile_clients",
                column: "sort_order");

            migrationBuilder.CreateIndex(
                name: "ux_profile_clients_normalized_name",
                table: "profile_clients",
                column: "normalized_name",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_profile_project_photos_project_sha256",
                table: "profile_project_photos",
                columns: new[] { "project_id", "sha256" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_profile_project_videos_project_id",
                table: "profile_project_videos",
                column: "project_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_profile_projects_created_by",
                table: "profile_projects",
                column: "created_by");

            migrationBuilder.CreateIndex(
                name: "ix_profile_projects_sort_order",
                table: "profile_projects",
                column: "sort_order");

            migrationBuilder.CreateIndex(
                name: "ux_profile_projects_key",
                table: "profile_projects",
                column: "key",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "profile_clients");

            migrationBuilder.DropTable(
                name: "profile_project_photos");

            migrationBuilder.DropTable(
                name: "profile_project_videos");

            migrationBuilder.DropTable(
                name: "profile_projects");
        }
    }
}
