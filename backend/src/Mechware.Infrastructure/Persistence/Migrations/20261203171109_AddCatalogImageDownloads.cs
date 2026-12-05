using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mechware.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCatalogImageDownloads : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "catalog_image_downloads",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    import_id = table.Column<Guid>(type: "uuid", nullable: false),
                    row_number = table.Column<int>(type: "integer", nullable: false),
                    product_id = table.Column<Guid>(type: "uuid", nullable: false),
                    sku = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    url = table.Column<string>(type: "character varying(2048)", maxLength: 2048, nullable: false),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    reason_code = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    media_id = table.Column<Guid>(type: "uuid", nullable: true),
                    requested_by = table.Column<Guid>(type: "uuid", nullable: true),
                    attempts = table.Column<int>(type: "integer", nullable: false),
                    available_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_catalog_image_downloads", x => x.id);
                    table.CheckConstraint("ck_catalog_image_downloads_outcome", "(status = 'added' AND media_id IS NOT NULL AND reason_code IS NULL) OR (status = 'refused' AND reason_code IS NOT NULL AND media_id IS NULL) OR (status IN ('queued', 'downloading') AND media_id IS NULL AND reason_code IS NULL)");
                    table.CheckConstraint("ck_catalog_image_downloads_status", "status IN ('queued', 'downloading', 'added', 'refused')");
                    table.CheckConstraint("ck_catalog_image_downloads_url", "char_length(url) BETWEEN 1 AND 2048");
                    table.ForeignKey(
                        name: "FK_catalog_image_downloads_products_product_id",
                        column: x => x.product_id,
                        principalTable: "products",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_catalog_image_downloads_import_row",
                table: "catalog_image_downloads",
                columns: new[] { "import_id", "row_number" });

            migrationBuilder.CreateIndex(
                name: "ix_catalog_image_downloads_pending",
                table: "catalog_image_downloads",
                column: "available_at",
                filter: "status IN ('queued', 'downloading')");

            migrationBuilder.CreateIndex(
                name: "ix_catalog_image_downloads_product_url",
                table: "catalog_image_downloads",
                columns: new[] { "product_id", "url" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "catalog_image_downloads");
        }
    }
}
