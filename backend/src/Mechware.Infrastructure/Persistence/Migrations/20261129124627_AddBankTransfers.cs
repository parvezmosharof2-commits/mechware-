using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Mechware.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddBankTransfers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "payment_method",
                table: "orders",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "bank_transfer_receipts",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    order_id = table.Column<Guid>(type: "uuid", nullable: false),
                    amount_minor = table.Column<long>(type: "bigint", nullable: false),
                    currency = table.Column<string>(type: "character(3)", fixedLength: true, maxLength: 3, nullable: false),
                    reference = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    received_on = table.Column<DateOnly>(type: "date", nullable: false),
                    note = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    recorded_by = table.Column<Guid>(type: "uuid", nullable: false),
                    verified_by = table.Column<Guid>(type: "uuid", nullable: true),
                    verified_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    payment_id = table.Column<Guid>(type: "uuid", nullable: true),
                    rejected_by = table.Column<Guid>(type: "uuid", nullable: true),
                    rejected_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    decision_reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false),
                    created_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bank_transfer_receipts", x => x.id);
                    table.CheckConstraint("ck_bank_transfer_receipts_amount", "amount_minor > 0 AND currency = 'BDT' AND reference ~ '^[A-Z0-9]{4,40}$'");
                    table.CheckConstraint("ck_bank_transfer_receipts_four_eyes", "(verified_by IS NULL OR verified_by <> recorded_by) AND (rejected_by IS NULL OR rejected_by <> recorded_by)");
                    table.CheckConstraint("ck_bank_transfer_receipts_status", "CASE status\r\nWHEN 'recorded' THEN num_nonnulls(verified_by, verified_at, payment_id, rejected_by, rejected_at, decision_reason) = 0\r\nWHEN 'verified' THEN num_nonnulls(verified_by, verified_at, payment_id) = 3 AND num_nonnulls(rejected_by, rejected_at, decision_reason) = 0\r\nWHEN 'rejected' THEN num_nonnulls(rejected_by, rejected_at, decision_reason) = 3 AND num_nonnulls(verified_by, verified_at, payment_id) = 0\r\nELSE false END");
                    table.ForeignKey(
                        name: "FK_bank_transfer_receipts_orders_order_id",
                        column: x => x.order_id,
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_bank_transfer_receipts_payments_payment_id",
                        column: x => x.payment_id,
                        principalTable: "payments",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_bank_transfer_receipts_users_recorded_by",
                        column: x => x.recorded_by,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_orders_awaiting_transfer",
                table: "orders",
                column: "payment_due_at",
                filter: "payment_method = 'bank_transfer' AND status = 'PendingPayment'");

            migrationBuilder.CreateIndex(
                name: "IX_bank_transfer_receipts_payment_id",
                table: "bank_transfer_receipts",
                column: "payment_id");

            migrationBuilder.CreateIndex(
                name: "IX_bank_transfer_receipts_recorded_by",
                table: "bank_transfer_receipts",
                column: "recorded_by");

            migrationBuilder.CreateIndex(
                name: "ux_bank_transfer_receipts_live_order",
                table: "bank_transfer_receipts",
                column: "order_id",
                unique: true,
                filter: "status <> 'rejected'");

            migrationBuilder.CreateIndex(
                name: "ux_bank_transfer_receipts_reference",
                table: "bank_transfer_receipts",
                column: "reference",
                unique: true,
                filter: "status <> 'rejected'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "bank_transfer_receipts");

            migrationBuilder.DropIndex(
                name: "ix_orders_awaiting_transfer",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "payment_method",
                table: "orders");
        }
    }
}
