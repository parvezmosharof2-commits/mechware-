using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mechware.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCategoryBrandManagement : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "description_bn",
                table: "categories",
                type: "character varying(2000)",
                maxLength: 2000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "description_en",
                table: "categories",
                type: "character varying(2000)",
                maxLength: 2000,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "is_hidden",
                table: "categories",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "description_bn",
                table: "brands",
                type: "character varying(1000)",
                maxLength: 1000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "description_en",
                table: "brands",
                type: "character varying(1000)",
                maxLength: 1000,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "is_hidden",
                table: "brands",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTime>(
                name: "updated_at",
                table: "brands",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "website_url",
                table: "brands",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<uint>(
                name: "xmin",
                table: "brands",
                type: "xid",
                rowVersion: true,
                nullable: false,
                defaultValue: 0u);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "description_bn",
                table: "categories");

            migrationBuilder.DropColumn(
                name: "description_en",
                table: "categories");

            migrationBuilder.DropColumn(
                name: "is_hidden",
                table: "categories");

            migrationBuilder.DropColumn(
                name: "description_bn",
                table: "brands");

            migrationBuilder.DropColumn(
                name: "description_en",
                table: "brands");

            migrationBuilder.DropColumn(
                name: "is_hidden",
                table: "brands");

            migrationBuilder.DropColumn(
                name: "updated_at",
                table: "brands");

            migrationBuilder.DropColumn(
                name: "website_url",
                table: "brands");

            migrationBuilder.DropColumn(
                name: "xmin",
                table: "brands");
        }
    }
}
