using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Mechware.Domain.Identity;
using Mechware.Domain.Orders;
using Mechware.Domain.Payments;
using Mechware.Domain.Pricing.PriceLists;
using Mechware.Domain.Quotes;

namespace Mechware.Infrastructure.Persistence.Configurations;

internal sealed class OrderConfiguration : IEntityTypeConfiguration<Order>
{
    public void Configure(EntityTypeBuilder<Order> b)
    {
        b.ToTable("orders", t =>
        {
            t.HasCheckConstraint("ck_orders_money", "subtotal >= 0 AND discount_total >= 0 AND tax_total >= 0 AND shipping_total >= 0 AND grand_total >= 0");
            t.HasCheckConstraint("ck_orders_discount", "discount_total <= subtotal");
            // ADR-0011 §11: an order accepted from a quote names the quote and the version, both or neither, and is a company order.
            t.HasCheckConstraint("ck_orders_quote_link", "(quote_id IS NULL) = (quote_version_id IS NULL) AND (quote_id IS NULL OR company_id IS NOT NULL)");
        });
        b.MapAudit();
        b.IgnoreEvents();
        b.Property<uint>("xmin").HasColumnName("xmin").HasColumnType("xid").ValueGeneratedOnAddOrUpdate().IsConcurrencyToken();
        b.Property(o => o.OrderNumber).HasColumnName("order_number").HasMaxLength(16).IsRequired();
        b.Property(o => o.UserId).HasColumnName("user_id");
        b.Property(o => o.CompanyId).HasColumnName("company_id");
        b.Property(o => o.Status).HasColumnName("status").HasConversion<string>().HasMaxLength(30);
        b.Property(o => o.TaxMode).HasColumnName("tax_mode").HasConversion<string>().HasMaxLength(10);
        b.Property(o => o.Currency).HasColumnName("currency").HasMaxLength(3);
        b.Property(o => o.SubtotalMinor).HasColumnName("subtotal");
        b.Property(o => o.DiscountMinor).HasColumnName("discount_total");
        b.Property(o => o.TaxMinor).HasColumnName("tax_total");
        b.Property(o => o.ShippingMinor).HasColumnName("shipping_total");
        b.Property(o => o.GrandTotalMinor).HasColumnName("grand_total");
        b.Property(o => o.ShipToJson).HasColumnName("ship_to").HasColumnType("jsonb");
        b.Property(o => o.PlacedAtUtc).HasColumnName("placed_at");
        b.Property(o => o.PaysOnCredit).HasColumnName("pays_on_credit");
        b.Property(o => o.CostCentreId).HasColumnName("cost_centre_id");
        b.HasIndex(o => new { o.CostCentreId, o.PlacedAtUtc }).HasDatabaseName("ix_orders_cost_centre_placed");
        b.Property(o => o.PaymentDueAtUtc).HasColumnName("payment_due_at");
        b.Property(o => o.PaymentMethod).HasColumnName("payment_method").HasMaxLength(20).HasConversion(new SnakeCaseEnumConverter<OrderPaymentMethod>());
        // The staff queue of orders awaiting a bank transfer (E5.6).
        b.HasIndex(o => o.PaymentDueAtUtc).HasFilter("payment_method = 'bank_transfer' AND status = 'PendingPayment'").HasDatabaseName("ix_orders_awaiting_transfer");
        b.Property(o => o.EventSequence).HasColumnName("event_seq");
        b.Property(o => o.PurchaseOrderNumber).HasColumnName("purchase_order_number").HasMaxLength(Order.PurchaseOrderNumberMaxLength);
        // A company looks its orders up by its own PO number (E8.2, "searchable later").
        b.HasIndex(o => new { o.CompanyId, o.PurchaseOrderNumber }).HasFilter("purchase_order_number IS NOT NULL").HasDatabaseName("ix_orders_company_po");

        // Legal delivery deadlines (E8.3): set once at confirmation. The partial index serves the overdue query only.
        b.Property(o => o.ConfirmedAtUtc).HasColumnName("confirmed_at");
        b.Property(o => o.LegalDeliveryDeadlineUtc).HasColumnName("legal_delivery_deadline_at");
        b.Property(o => o.CourierHandoverDeadlineUtc).HasColumnName("courier_handover_deadline_at");
        b.Property(o => o.DeadlineSameCity).HasColumnName("deadline_same_city");
        b.HasIndex(o => o.LegalDeliveryDeadlineUtc).HasFilter("legal_delivery_deadline_at IS NOT NULL").HasDatabaseName("ix_orders_legal_deadline");

        // Accepted quotes (ADR-0011 §8.6, §11). One live order per version: the backstop of the check under the quote lock. A cancelled
        // order frees the version (it may be accepted again only if the order was never confirmed: domain and the quote_versions guard).
        b.Property(o => o.QuoteId).HasColumnName("quote_id");
        b.Property(o => o.QuoteVersionId).HasColumnName("quote_version_id");
        b.HasOne<Quote>().WithMany().HasForeignKey(o => o.QuoteId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<QuoteVersion>().WithMany().HasForeignKey(o => o.QuoteVersionId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(o => o.QuoteVersionId).IsUnique().HasFilter("quote_version_id IS NOT NULL AND status <> 'Cancelled'").HasDatabaseName("ux_orders_live_quote_version");
        b.HasIndex(o => o.QuoteId).HasFilter("quote_id IS NOT NULL").HasDatabaseName("ix_orders_quote");

        b.HasOne<User>().WithMany().HasForeignKey(o => o.UserId).OnDelete(DeleteBehavior.Restrict);
        b.HasMany(o => o.SubOrders).WithOne().HasForeignKey(s => s.OrderId).OnDelete(DeleteBehavior.Cascade);
        b.HasMany(o => o.Events).WithOne().HasForeignKey(e => e.OrderId).OnDelete(DeleteBehavior.Cascade);
        b.Navigation(o => o.SubOrders).UsePropertyAccessMode(PropertyAccessMode.Field);
        b.Navigation(o => o.Events).UsePropertyAccessMode(PropertyAccessMode.Field);

        b.HasIndex(o => o.OrderNumber).IsUnique().HasDatabaseName("ux_orders_number");
        b.HasIndex(o => new { o.UserId, o.PlacedAtUtc }).HasDatabaseName("ix_orders_user_placed");
        b.HasIndex(o => o.Status).HasDatabaseName("ix_orders_status");
    }
}

internal sealed class SubOrderConfiguration : IEntityTypeConfiguration<SubOrder>
{
    public void Configure(EntityTypeBuilder<SubOrder> b)
    {
        b.ToTable("sub_orders", t =>
        {
            t.HasCheckConstraint("ck_sub_orders_money", "goods_net >= 0 AND discount_total >= 0 AND tax_total >= 0 AND shipping_total >= 0 AND total >= 0");
            t.HasCheckConstraint("ck_sub_orders_commission", "commission_rate BETWEEN 0 AND 1 AND commission >= 0 AND seller_earning >= 0 AND commission + seller_earning = goods_net");
        });
        b.MapAudit();
        b.Property(s => s.OrderId).HasColumnName("order_id");
        b.Property(s => s.SellerId).HasColumnName("seller_id");
        b.Property(s => s.SubOrderNumber).HasColumnName("sub_order_number").HasMaxLength(20).IsRequired();
        b.Property(s => s.Status).HasColumnName("status").HasConversion<string>().HasMaxLength(30);
        b.Property(s => s.GoodsNetMinor).HasColumnName("goods_net");
        b.Property(s => s.DiscountMinor).HasColumnName("discount_total");
        b.Property(s => s.TaxMinor).HasColumnName("tax_total");
        b.Property(s => s.ShippingMinor).HasColumnName("shipping_total");
        b.Property(s => s.TotalMinor).HasColumnName("total");
        b.Property(s => s.CommissionRate).HasColumnName("commission_rate").HasPrecision(5, 4);
        b.Property(s => s.CommissionMinor).HasColumnName("commission");
        b.Property(s => s.SellerEarningMinor).HasColumnName("seller_earning");

        b.HasMany(s => s.Items).WithOne().HasForeignKey(i => i.SubOrderId).OnDelete(DeleteBehavior.Cascade);
        b.Navigation(s => s.Items).UsePropertyAccessMode(PropertyAccessMode.Field);
        b.HasIndex(s => s.SubOrderNumber).IsUnique().HasDatabaseName("ux_sub_orders_number");
        b.HasIndex(s => new { s.SellerId, s.Status }).HasDatabaseName("ix_sub_orders_seller_status");
    }
}

internal sealed class OrderItemConfiguration : IEntityTypeConfiguration<OrderItem>
{
    public void Configure(EntityTypeBuilder<OrderItem> b)
    {
        b.ToTable("order_items", t =>
        {
            t.HasCheckConstraint("ck_order_items_qty", "quantity > 0");
            t.HasCheckConstraint("ck_order_items_money", "unit_price >= 0 AND gross >= 0 AND discount >= 0 AND discount <= gross AND net >= 0 AND tax >= 0 AND total = net + tax");
            // Price snapshot (ADR-0008 §8). Lines placed before it have no source; every line placed since has source, basis
            // and public price, a list reference exactly when the source is a list, and a contract number only for a contract.
            t.HasCheckConstraint("ck_order_items_price_snapshot",
                "(price_basis IS NULL OR price_basis IN ('GrossInclVat', 'NetOfVat')) " +
                "AND (price_source IS NULL OR (price_source IN ('List', 'Sale', 'QuantityBreak', 'GroupList', 'Contract', 'Quote') " +
                "AND price_basis IS NOT NULL AND COALESCE(public_unit_price_minor, 0) > 0)) " +
                "AND (price_list_id IS NULL) = (price_list_version IS NULL) AND (price_list_id IS NULL) = (price_list_entry_id IS NULL) " +
                "AND (price_list_id IS NULL) = (price_source IS NULL OR price_source NOT IN ('QuantityBreak', 'GroupList', 'Contract')) " +
                "AND (contract_ref IS NULL) = (price_source IS DISTINCT FROM 'Contract') " +
                "AND (public_unit_price_minor IS NULL OR price_source IS NOT NULL) " +
                "AND (quote_line_id IS NULL) = (price_source IS DISTINCT FROM 'Quote')");
        });
        b.MapAudit(updated: false);
        b.Property(i => i.SubOrderId).HasColumnName("sub_order_id");
        b.Property(i => i.VariantId).HasColumnName("variant_id");
        b.Property(i => i.Sku).HasColumnName("sku").HasMaxLength(64).IsRequired();
        b.Property(i => i.Title).HasColumnName("title").HasMaxLength(255).IsRequired();
        b.Property(i => i.Quantity).HasColumnName("quantity");
        b.Property(i => i.UnitPriceMinor).HasColumnName("unit_price");
        b.Property(i => i.VatRate).HasColumnName("vat_rate").HasPrecision(5, 4);
        b.Property(i => i.GrossMinor).HasColumnName("gross");
        b.Property(i => i.DiscountMinor).HasColumnName("discount");
        b.Property(i => i.NetMinor).HasColumnName("net");
        b.Property(i => i.TaxMinor).HasColumnName("tax");
        b.Property(i => i.TotalMinor).HasColumnName("total");
        b.Property(i => i.PriceSource).HasColumnName("price_source").HasConversion<string>().HasMaxLength(20);
        b.Property(i => i.PriceBasis).HasColumnName("price_basis").HasConversion<string>().HasMaxLength(20);
        b.Property(i => i.PriceListId).HasColumnName("price_list_id");
        b.Property(i => i.PriceListVersion).HasColumnName("price_list_version");
        b.Property(i => i.PriceListEntryId).HasColumnName("price_list_entry_id");
        b.Property(i => i.ContractRef).HasColumnName("contract_ref").HasMaxLength(PriceList.MaxContractRefLength);
        b.Property(i => i.PublicUnitPriceMinor).HasColumnName("public_unit_price_minor");
        // Approved and withdrawn lists are never deleted; an order line keeps pointing at the version it was priced from.
        b.HasOne<PriceList>().WithMany().HasForeignKey(i => i.PriceListId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<PriceListEntry>().WithMany().HasForeignKey(i => i.PriceListEntryId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(i => i.VariantId).HasDatabaseName("ix_order_items_variant");
        b.HasIndex(i => i.PriceListId).HasDatabaseName("ix_order_items_price_list");
        b.HasIndex(i => i.PriceListEntryId).HasDatabaseName("ix_order_items_price_list_entry");
        // The accepted quote line (ADR-0011 §11); quote lines are never deleted once sent.
        b.Property(i => i.QuoteLineId).HasColumnName("quote_line_id");
        b.HasOne<QuoteLine>().WithMany().HasForeignKey(i => i.QuoteLineId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(i => i.QuoteLineId).HasFilter("quote_line_id IS NOT NULL").HasDatabaseName("ix_order_items_quote_line");
    }
}

internal sealed class OrderEventRecordConfiguration : IEntityTypeConfiguration<OrderEventRecord>
{
    public void Configure(EntityTypeBuilder<OrderEventRecord> b)
    {
        b.ToTable("order_events");
        b.MapAudit(updated: false);
        b.Property(e => e.OrderId).HasColumnName("order_id");
        b.Property(e => e.Sequence).HasColumnName("seq");
        b.Property(e => e.FromStatus).HasColumnName("from_status").HasConversion<string>().HasMaxLength(30);
        b.Property(e => e.ToStatus).HasColumnName("to_status").HasConversion<string>().HasMaxLength(30);
        b.Property(e => e.ActorId).HasColumnName("actor_id");
        b.Property(e => e.Reason).HasColumnName("reason").HasMaxLength(500);
        b.Property(e => e.AtUtc).HasColumnName("at");
        b.HasIndex(e => new { e.OrderId, e.Sequence }).IsUnique().HasDatabaseName("ux_order_events_order_seq");
    }
}

/// <summary>F1.1 manual shipments. The CHECKs repeat the domain's rules so no other writer can store a bad courier name, number or link.</summary>
internal sealed class ShipmentConfiguration : IEntityTypeConfiguration<Shipment>
{
    public void Configure(EntityTypeBuilder<Shipment> b)
    {
        b.ToTable("shipments", t =>
        {
            t.HasCheckConstraint("ck_shipments_courier_name", "char_length(courier_name) BETWEEN 2 AND 80 AND courier_name !~ '[[:cntrl:]]' AND courier_name = btrim(courier_name)");
            t.HasCheckConstraint("ck_shipments_tracking_number", "tracking_number ~ '^[A-Za-z0-9-]{1,60}$'");
            t.HasCheckConstraint("ck_shipments_tracking_url", "tracking_url IS NULL OR (tracking_url LIKE 'https://%' AND char_length(tracking_url) <= 500)");
            t.HasCheckConstraint("ck_shipments_delivered_after_shipped", "delivered_at IS NULL OR delivered_at >= shipped_at");
        });
        b.MapAudit();
        b.Property(s => s.OrderId).HasColumnName("order_id");
        b.Property(s => s.CourierName).HasColumnName("courier_name").HasMaxLength(Shipment.CourierNameMaxLength).IsRequired();
        b.Property(s => s.TrackingNumber).HasColumnName("tracking_number").HasMaxLength(Shipment.TrackingNumberMaxLength).IsRequired();
        b.Property(s => s.TrackingUrl).HasColumnName("tracking_url").HasMaxLength(Shipment.TrackingUrlMaxLength);
        b.Property(s => s.ShippedAtUtc).HasColumnName("shipped_at");
        b.Property(s => s.DeliveredAtUtc).HasColumnName("delivered_at");
        b.Property(s => s.CreatedBy).HasColumnName("created_by");
        b.HasOne<Order>().WithMany().HasForeignKey(s => s.OrderId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<User>().WithMany().HasForeignKey(s => s.CreatedBy).OnDelete(DeleteBehavior.Restrict);
        // One shipment per order until partial shipments (F1.4), which replaces this index (e.g. by sub-order) without a table change.
        b.HasIndex(s => s.OrderId).IsUnique().HasDatabaseName("ux_shipments_order");
    }
}

internal sealed class IdempotencyRecordConfiguration : IEntityTypeConfiguration<IdempotencyRecord>
{
    public void Configure(EntityTypeBuilder<IdempotencyRecord> b)
    {
        b.ToTable("idempotency_keys");
        b.MapAudit(updated: false);
        b.Property(r => r.UserId).HasColumnName("user_id");
        b.Property(r => r.Key).HasColumnName("key").HasMaxLength(100).IsRequired();
        b.Property(r => r.RequestHash).HasColumnName("request_hash").HasMaxLength(64).IsRequired();
        b.Property(r => r.OrderId).HasColumnName("order_id");
        b.HasOne<User>().WithMany().HasForeignKey(r => r.UserId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(r => new { r.UserId, r.Key }).IsUnique().HasDatabaseName("ux_idempotency_user_key");
    }
}

internal sealed class PaymentConfiguration : IEntityTypeConfiguration<Payment>
{
    public void Configure(EntityTypeBuilder<Payment> b)
    {
        b.ToTable("payments", t => t.HasCheckConstraint("ck_payments_amount", "amount > 0"));
        b.MapAudit();
        b.Property<uint>("xmin").HasColumnName("xmin").HasColumnType("xid").ValueGeneratedOnAddOrUpdate().IsConcurrencyToken();
        b.Property(p => p.OrderId).HasColumnName("order_id");
        b.Property(p => p.Provider).HasColumnName("provider").HasMaxLength(30).IsRequired();
        b.Property(p => p.ProviderRef).HasColumnName("provider_ref").HasMaxLength(150).IsRequired();
        b.Property(p => p.AmountMinor).HasColumnName("amount");
        b.Property(p => p.Currency).HasColumnName("currency").HasMaxLength(3);
        b.Property(p => p.Status).HasColumnName("status").HasConversion<string>().HasMaxLength(20);
        b.Property(p => p.Note).HasColumnName("note").HasMaxLength(500);
        b.Property(p => p.CapturedAtUtc).HasColumnName("captured_at");
        b.HasOne<Order>().WithMany().HasForeignKey(p => p.OrderId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(p => new { p.Provider, p.ProviderRef }).IsUnique().HasDatabaseName("ux_payments_provider_ref");
        b.HasIndex(p => p.OrderId).HasDatabaseName("ix_payments_order");
    }
}

/// <summary>
/// E5.6: the CHECKs repeat the domain's shape per status and the four-eyes rule; the partial unique indexes make a bank reference, and
/// an order, carry at most one live (recorded or verified) transfer, so a replayed reference can never confirm a second time.
/// </summary>
internal sealed class BankTransferReceiptConfiguration : IEntityTypeConfiguration<BankTransferReceipt>
{
    public void Configure(EntityTypeBuilder<BankTransferReceipt> b)
    {
        b.ToTable("bank_transfer_receipts", t =>
        {
            t.HasCheckConstraint("ck_bank_transfer_receipts_amount", "amount_minor > 0 AND currency = 'BDT' AND reference ~ '^[A-Z0-9]{4,40}$'");
            t.HasCheckConstraint("ck_bank_transfer_receipts_four_eyes",
                "(verified_by IS NULL OR verified_by <> recorded_by) AND (rejected_by IS NULL OR rejected_by <> recorded_by)");
            t.HasCheckConstraint("ck_bank_transfer_receipts_status", """
                CASE status
                WHEN 'recorded' THEN num_nonnulls(verified_by, verified_at, payment_id, rejected_by, rejected_at, decision_reason) = 0
                WHEN 'verified' THEN num_nonnulls(verified_by, verified_at, payment_id) = 3 AND num_nonnulls(rejected_by, rejected_at, decision_reason) = 0
                WHEN 'rejected' THEN num_nonnulls(rejected_by, rejected_at, decision_reason) = 3 AND num_nonnulls(verified_by, verified_at, payment_id) = 0
                ELSE false END
                """);
        });
        b.MapAudit();
        b.Property<uint>("xmin").HasColumnName("xmin").HasColumnType("xid").ValueGeneratedOnAddOrUpdate().IsConcurrencyToken();
        b.Property(r => r.OrderId).HasColumnName("order_id");
        b.Property(r => r.AmountMinor).HasColumnName("amount_minor");
        b.Property(r => r.Currency).HasColumnName("currency").HasMaxLength(3).IsFixedLength().IsRequired();
        b.Property(r => r.Reference).HasColumnName("reference").HasMaxLength(40).IsRequired();
        b.Property(r => r.ReceivedOn).HasColumnName("received_on");
        b.Property(r => r.Note).HasColumnName("note").HasMaxLength(BankTransferReceipt.MaxTextLength);
        b.Property(r => r.Status).HasColumnName("status").HasMaxLength(20).HasConversion(new SnakeCaseEnumConverter<BankTransferStatus>());
        b.Property(r => r.RecordedBy).HasColumnName("recorded_by");
        b.Property(r => r.VerifiedBy).HasColumnName("verified_by");
        b.Property(r => r.VerifiedAtUtc).HasColumnName("verified_at");
        b.Property(r => r.PaymentId).HasColumnName("payment_id");
        b.Property(r => r.RejectedBy).HasColumnName("rejected_by");
        b.Property(r => r.RejectedAtUtc).HasColumnName("rejected_at");
        b.Property(r => r.DecisionReason).HasColumnName("decision_reason").HasMaxLength(BankTransferReceipt.MaxTextLength);
        b.HasOne<Order>().WithMany().HasForeignKey(r => r.OrderId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Payment>().WithMany().HasForeignKey(r => r.PaymentId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<User>().WithMany().HasForeignKey(r => r.RecordedBy).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(r => r.Reference).IsUnique().HasFilter("status <> 'rejected'").HasDatabaseName("ux_bank_transfer_receipts_reference");
        b.HasIndex(r => r.OrderId).IsUnique().HasFilter("status <> 'rejected'").HasDatabaseName("ux_bank_transfer_receipts_live_order");
    }
}

internal sealed class RefundConfiguration : IEntityTypeConfiguration<Refund>
{
    public void Configure(EntityTypeBuilder<Refund> b)
    {
        b.ToTable("refunds", t => t.HasCheckConstraint("ck_refunds_amount", "amount > 0"));
        b.MapAudit();
        b.Property<uint>("xmin").HasColumnName("xmin").HasColumnType("xid").ValueGeneratedOnAddOrUpdate().IsConcurrencyToken();
        b.Property(r => r.PaymentId).HasColumnName("payment_id");
        b.Property(r => r.AmountMinor).HasColumnName("amount");
        b.Property(r => r.Currency).HasColumnName("currency").HasMaxLength(3);
        b.Property(r => r.Reason).HasColumnName("reason").HasMaxLength(Refund.MaxReasonLength).IsRequired();
        b.Property(r => r.RequestedBy).HasColumnName("requested_by");
        b.Property(r => r.DecidedBy).HasColumnName("decided_by");
        b.Property(r => r.DecidedAtUtc).HasColumnName("decided_at");
        b.Property(r => r.Status).HasColumnName("status").HasConversion<string>().HasMaxLength(20);
        b.Property(r => r.ProviderRefundRef).HasColumnName("provider_refund_ref").HasMaxLength(150);
        b.Property(r => r.Note).HasColumnName("note").HasMaxLength(Refund.MaxReasonLength);
        b.Ignore(r => r.HoldsAmount);
        b.HasOne<Payment>().WithMany().HasForeignKey(r => r.PaymentId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<User>().WithMany().HasForeignKey(r => r.RequestedBy).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(r => new { r.PaymentId, r.Status }).HasDatabaseName("ix_refunds_payment_status");
    }
}

internal sealed class PaymentEventConfiguration : IEntityTypeConfiguration<PaymentEvent>
{
    public void Configure(EntityTypeBuilder<PaymentEvent> b)
    {
        b.ToTable("payment_events");
        b.MapAudit(updated: false);
        b.Property(e => e.Provider).HasColumnName("provider").HasMaxLength(30).IsRequired();
        b.Property(e => e.EventId).HasColumnName("event_id").HasMaxLength(150).IsRequired();
        b.Property(e => e.ProviderRef).HasColumnName("provider_ref").HasMaxLength(150).IsRequired();
        b.Property(e => e.Outcome).HasColumnName("outcome").HasMaxLength(30);
        b.HasIndex(e => new { e.Provider, e.EventId }).IsUnique().HasDatabaseName("ux_payment_events_provider_event");
    }
}

internal sealed class PromotionDefinitionConfiguration : IEntityTypeConfiguration<Mechware.Domain.Pricing.PromotionDefinition>
{
    public void Configure(EntityTypeBuilder<Mechware.Domain.Pricing.PromotionDefinition> b)
    {
        b.ToTable("promotions", t =>
        {
            t.HasCheckConstraint("ck_promotions_percent", "percent BETWEEN 0 AND 100");
            t.HasCheckConstraint("ck_promotions_limits", "(global_limit IS NULL OR global_limit >= 1) AND (per_user_limit IS NULL OR per_user_limit >= 1)");
            t.HasCheckConstraint("ck_promotions_redeemed", "redeemed_count >= 0");
        });
        b.MapAudit();
        b.Property(p => p.Name).HasColumnName("name").HasMaxLength(150).IsRequired();
        b.Property(p => p.Code).HasColumnName("code").HasMaxLength(40);
        b.Property(p => p.Kind).HasColumnName("kind").HasConversion<string>().HasMaxLength(20);
        b.Property(p => p.ScopeKind).HasColumnName("scope_kind").HasConversion<string>().HasMaxLength(20);
        b.Property(p => p.ScopeTargetId).HasColumnName("scope_target_id");
        b.Property(p => p.Priority).HasColumnName("priority");
        b.Property(p => p.Exclusive).HasColumnName("exclusive");
        b.Property(p => p.Percent).HasColumnName("percent").HasPrecision(5, 2);
        b.Property(p => p.FixedMinor).HasColumnName("fixed_amount");
        b.Property(p => p.MaxDiscountMinor).HasColumnName("max_discount");
        b.Property(p => p.MinSubtotalMinor).HasColumnName("min_subtotal");
        b.Property(p => p.VolumeBreaksJson).HasColumnName("volume_breaks").HasColumnType("jsonb");
        b.Property(p => p.SpendBreaksJson).HasColumnName("spend_breaks").HasColumnType("jsonb");
        b.Property(p => p.StartsAtUtc).HasColumnName("starts_at");
        b.Property(p => p.EndsAtUtc).HasColumnName("ends_at");
        b.Property(p => p.GlobalLimit).HasColumnName("global_limit");
        b.Property(p => p.PerUserLimit).HasColumnName("per_user_limit");
        b.Property(p => p.IsActive).HasColumnName("is_active");
        b.Property(p => p.RedeemedCount).HasColumnName("redeemed_count");
        b.Ignore(p => p.IsAutomatic);
        b.HasIndex(p => p.Code).IsUnique().HasFilter("code IS NOT NULL").HasDatabaseName("ux_promotions_code");
        b.HasIndex(p => new { p.IsActive, p.Code }).HasDatabaseName("ix_promotions_active");
    }
}

internal sealed class CouponFailureWindowConfiguration : IEntityTypeConfiguration<Mechware.Domain.Pricing.CouponFailureWindow>
{
    public void Configure(EntityTypeBuilder<Mechware.Domain.Pricing.CouponFailureWindow> b)
    {
        b.ToTable("coupon_failure_windows", t => t.HasCheckConstraint("ck_coupon_failure_windows_failures", "failures >= 0"));
        b.HasKey(w => w.UserId);
        b.Property(w => w.UserId).HasColumnName("user_id");
        b.Property(w => w.WindowStartedAtUtc).HasColumnName("window_started_at");
        b.Property(w => w.Failures).HasColumnName("failures");
        b.HasOne<User>().WithMany().HasForeignKey(w => w.UserId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class PromotionUserUsageConfiguration : IEntityTypeConfiguration<Mechware.Domain.Pricing.PromotionUserUsage>
{
    public void Configure(EntityTypeBuilder<Mechware.Domain.Pricing.PromotionUserUsage> b)
    {
        b.ToTable("promotion_user_usage", t => t.HasCheckConstraint("ck_promotion_user_usage_uses", "uses >= 0"));
        b.HasKey(u => new { u.PromotionId, u.UserId });
        b.Property(u => u.PromotionId).HasColumnName("promotion_id");
        b.Property(u => u.UserId).HasColumnName("user_id");
        b.Property(u => u.Uses).HasColumnName("uses");
        b.HasOne<Mechware.Domain.Pricing.PromotionDefinition>().WithMany().HasForeignKey(u => u.PromotionId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(u => u.UserId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class PromotionRedemptionConfiguration : IEntityTypeConfiguration<Mechware.Domain.Pricing.PromotionRedemption>
{
    public void Configure(EntityTypeBuilder<Mechware.Domain.Pricing.PromotionRedemption> b)
    {
        b.ToTable("promotion_redemptions", t => t.HasCheckConstraint("ck_promotion_redemptions_discount", "discount > 0"));
        b.MapAudit(updated: false);
        b.Property(r => r.OrderId).HasColumnName("order_id");
        b.Property(r => r.PromotionId).HasColumnName("promotion_id");
        b.Property(r => r.UserId).HasColumnName("user_id");
        b.Property(r => r.DiscountMinor).HasColumnName("discount");
        b.HasOne<Order>().WithMany().HasForeignKey(r => r.OrderId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Mechware.Domain.Pricing.PromotionDefinition>().WithMany().HasForeignKey(r => r.PromotionId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(r => new { r.OrderId, r.PromotionId }).IsUnique().HasDatabaseName("ux_promotion_redemptions_order_promo");
    }
}
