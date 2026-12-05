using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mechware.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddShowcasePhotos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "showcase_photos",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    sha256 = table.Column<string>(type: "character(64)", fixedLength: true, maxLength: 64, nullable: false),
                    full_key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    thumb_key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    width = table.Column<int>(type: "integer", nullable: false),
                    height = table.Column<int>(type: "integer", nullable: false),
                    alt_en = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    alt_bn = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    created_by = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_showcase_photos", x => x.id);
                    table.CheckConstraint("ck_showcase_photos_alt", "length(btrim(alt_en)) > 0");
                    table.CheckConstraint("ck_showcase_photos_file", "width > 0 AND height > 0 AND sha256 ~ '^[0-9a-f]{64}$'");
                    table.CheckConstraint("ck_showcase_photos_keys", "full_key = 'content/company-profile/' || replace(id::text, '-', '') || '.jpg' AND thumb_key = 'content/company-profile/' || replace(id::text, '-', '') || '-thumb.jpg'");
                    table.CheckConstraint("ck_showcase_photos_sort_order", "sort_order >= 0");
                    table.ForeignKey(
                        name: "FK_showcase_photos_users_created_by",
                        column: x => x.created_by,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateIndex(
                name: "ix_showcase_photos_created_by",
                table: "showcase_photos",
                column: "created_by");

            migrationBuilder.CreateIndex(
                name: "ix_showcase_photos_sort_order",
                table: "showcase_photos",
                column: "sort_order");

            migrationBuilder.CreateIndex(
                name: "ux_showcase_photos_sha256",
                table: "showcase_photos",
                column: "sha256",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "showcase_photos");
        }
    }
}
