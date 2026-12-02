using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mechware.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddProductImageUploads : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "alt_text_bn",
                table: "product_media",
                type: "character varying(255)",
                maxLength: 255,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "sha256",
                table: "product_media",
                type: "character(64)",
                fixedLength: true,
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "size_bytes",
                table: "product_media",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "storage_key",
                table: "product_media",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "uploaded_by",
                table: "product_media",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ux_product_media_product_sha256",
                table: "product_media",
                columns: new[] { "product_id", "sha256" },
                unique: true,
                filter: "sha256 IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ux_product_media_storage_key",
                table: "product_media",
                column: "storage_key",
                unique: true,
                filter: "storage_key IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_product_media_storage_key",
                table: "product_media",
                sql: "storage_key IS NULL OR storage_key ~ '^products/[0-9a-f]{32}/images/[0-9a-f]{32}\\.jpg$'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_product_media_upload_complete",
                table: "product_media",
                sql: "(storage_key IS NULL AND sha256 IS NULL AND size_bytes IS NULL) OR (storage_key IS NOT NULL AND sha256 IS NOT NULL AND size_bytes > 0)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ux_product_media_product_sha256",
                table: "product_media");

            migrationBuilder.DropIndex(
                name: "ux_product_media_storage_key",
                table: "product_media");

            migrationBuilder.DropCheckConstraint(
                name: "ck_product_media_storage_key",
                table: "product_media");

            migrationBuilder.DropCheckConstraint(
                name: "ck_product_media_upload_complete",
                table: "product_media");

            migrationBuilder.DropColumn(
                name: "alt_text_bn",
                table: "product_media");

            migrationBuilder.DropColumn(
                name: "sha256",
                table: "product_media");

            migrationBuilder.DropColumn(
                name: "size_bytes",
                table: "product_media");

            migrationBuilder.DropColumn(
                name: "storage_key",
                table: "product_media");

            migrationBuilder.DropColumn(
                name: "uploaded_by",
                table: "product_media");
        }
    }
}
