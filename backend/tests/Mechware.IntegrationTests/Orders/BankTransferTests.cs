using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Mechware.Application.Identity;
using Mechware.Application.Orders;
using Mechware.Application.Payments;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Identity;
using Mechware.Domain.Inventory;
using Mechware.Domain.Orders;
using Mechware.Domain.Payments;
using Mechware.Infrastructure.Identity;
using Mechware.Infrastructure.Inventory;
using Mechware.Infrastructure.Orders;
using Mechware.Infrastructure.Payments;
using Mechware.Infrastructure.Persistence;
using Mechware.IntegrationTests.Identity;
using Mechware.IntegrationTests.Support;

namespace Mechware.IntegrationTests.Orders;

/// <summary>E5.6 core: bank transfer / PO payment, four eyes, one transaction for capture + confirmation + stock, never twice.</summary>
public sealed class BankTransferTests(PostgresDatabaseFixture fixture) : IClassFixture<PostgresDatabaseFixture>
{
    internal static BankTransferOptions Options() => new()
    {
        AccountName = "Test Account",
        AccountNumber = "0000000000000",
        BankName = "Test Bank",
        Branch = "Test Branch",
        RoutingNumber = "000000000"
    };

    private sealed class Staff(Guid? id) : ICurrentUserService
    {
        public Guid? UserId => id;
        public string? Email => null;
        public Guid? SellerId => null;
        public string? IpAddress => "127.0.0.1";
        public string? UserAgent => null;
        public string? CorrelationId => "bt-test";
        public bool HasPermission(string permission) => true;
    }

    private sealed class At(DateTime utc) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(DateTime.SpecifyKind(utc, DateTimeKind.Utc));
    }

    private (BankTransferService Service, MechwareDbContext Db) Open(Guid? actor, DateTime? now = null)
    {
        var db = fixture.CreateContext();
        var inventory = new InventoryService(db, new NoopLockProvider(), TimeProvider.System);
        return (new BankTransferService(db, new Staff(actor), inventory, ShippingTestKit.Deadlines(db), Options(),
            now is null ? TimeProvider.System : new At(now.Value)), db);
    }

    private async Task<T> RunAsync<T>(Guid? actor, Func<BankTransferService, Task<T>> act, DateTime? now = null)
    {
        var (service, db) = Open(actor, now);
        await using (db) return await act(service);
    }

    /// <summary>A placed order (2 x 1,000.00, stock 10) for which the buyer chose bank transfer.</summary>
    private async Task<(Guid Buyer, Guid Order, Guid Variant, long Total)> BankTransferOrderAsync()
    {
        var buyer = await TestUsers.CreateAsync(fixture);
        await using var db = fixture.CreateContext();
        var v = await CatalogTestData.SeedVariantAsync(db, onHand: 10, priceMinor: 100_000);
        var orders = new OrderService(db, new InventoryService(db, new NoopLockProvider(), TimeProvider.System), TimeProvider.System,
            ShippingTestKit.DevelopmentQuoter(db), new Mechware.Infrastructure.Pricing.PriceListResolver(db));
        var placed = await orders.PlaceAsync(new PlaceOrderRequest(buyer, "key-" + Guid.NewGuid().ToString("N"), [new PlaceOrderLine(v.VariantId, 2)]));
        var chosen = await RunAsync(null, s => s.ChooseAsync(buyer, placed.OrderId));
        chosen.Status.Should().Be("awaiting_bank_transfer");
        return (buyer, placed.OrderId, v.VariantId, placed.GrandTotalMinor);
    }

    private static RecordBankTransferRequest Transfer(long amount, string reference) =>
        new(amount, reference, DateOnly.FromDateTime(DateTime.UtcNow.AddHours(6)), "seen in the bank statement");

    private async Task<(OrderStatus Status, int Reserved, int OnHand, int Captured)> StateAsync(Guid order, Guid variant)
    {
        await using var db = fixture.CreateContext();
        var status = (await db.Orders.AsNoTracking().SingleAsync(o => o.Id == order)).Status;
        var item = await db.InventoryItems.AsNoTracking().SingleAsync(i => i.VariantId == variant);
        var captured = await db.Payments.CountAsync(p => p.OrderId == order && p.Status == PaymentStatus.Captured);
        return (status, item.Reserved, item.OnHand, captured);
    }

    private static string Ref() => "TT" + Guid.NewGuid().ToString("N")[..12].ToUpperInvariant();

    [PostgresFact]
    public async Task Choosing_KeepsTheOrderPendingForTheBankWindow_AndHoldsItsStockJustAsLong()
    {
        var o = await BankTransferOrderAsync();
        await using var db = fixture.CreateContext();
        var order = await db.Orders.AsNoTracking().SingleAsync(x => x.Id == o.Order);
        (order.Status, order.PaymentMethod).Should().Be((OrderStatus.PendingPayment, OrderPaymentMethod.BankTransfer));
        order.PaymentDueAtUtc.Should().BeAfter(DateTime.UtcNow.AddDays(3), "three Dhaka working days, not the 30-minute gateway hold");
        (await db.StockReservations.AsNoTracking().Where(r => r.ReferenceId == o.Order).Select(r => r.ExpiresAtUtc).ToListAsync())
            .Should().OnlyContain(e => e == order.PaymentDueAtUtc);
        (await new InventoryService(db, new NoopLockProvider(), TimeProvider.System).ReleaseExpiredAsync(DateTime.UtcNow.AddHours(2))).Should().Be(0);
        (await StateAsync(o.Order, o.Variant)).Should().Be((OrderStatus.PendingPayment, 2, 10, 0));
    }

    [PostgresFact]
    public async Task TheDoubleMark_IsIdempotent_OneCapture_OneConfirmation_OneDeduction()
    {
        var o = await BankTransferOrderAsync();
        var (recorder, verifier) = (await TestUsers.CreateAsync(fixture), await TestUsers.CreateAsync(fixture));
        var reference = Ref();

        var first = await RunAsync(recorder, s => s.RecordAsync(o.Order, Transfer(o.Total, reference)));
        var again = await RunAsync(recorder, s => s.RecordAsync(o.Order, Transfer(o.Total, reference.ToLowerInvariant().Insert(2, "-"))));
        (first.Replayed, again.Replayed, again.Transfer.Id).Should().Be((false, true, first.Transfer.Id), "the same bank reference is one key");

        // Two verifiers at once and a late third: one capture; the others get the verified transfer back unchanged.
        var racing = await Task.WhenAll(
            RunAsync(verifier, s => s.VerifyAsync(first.Transfer.Id)), RunAsync(verifier, s => s.VerifyAsync(first.Transfer.Id)));
        var late = await RunAsync(verifier, s => s.VerifyAsync(first.Transfer.Id));
        racing.Append(late).Select(t => (t.Status, t.PaymentId)).Distinct().Should().ContainSingle().Which.Status.Should().Be("verified");
        (await StateAsync(o.Order, o.Variant)).Should().Be((OrderStatus.Confirmed, 0, 8, 1));

        // The same reference on another order (or after the order is paid) never makes a second payment.
        var other = await BankTransferOrderAsync();
        var duplicate = () => RunAsync(recorder, s => s.RecordAsync(other.Order, Transfer(other.Total, reference)));
        (await duplicate.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("BANK_TRANSFER_DUPLICATE_REFERENCE");
        (await StateAsync(other.Order, other.Variant)).Should().Be((OrderStatus.PendingPayment, 2, 10, 0));
    }

    [PostgresFact]
    public async Task TheRecorder_CannotVerify_OrReject_TheirOwnEntry()
    {
        var o = await BankTransferOrderAsync();
        var recorder = await TestUsers.CreateAsync(fixture);
        var recorded = await RunAsync(recorder, s => s.RecordAsync(o.Order, Transfer(o.Total, Ref())));

        var verify = () => RunAsync(recorder, s => s.VerifyAsync(recorded.Transfer.Id));
        (await verify.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("BANK_TRANSFER_FOUR_EYES");
        var reject = () => RunAsync(recorder, s => s.RejectAsync(recorded.Transfer.Id, new RejectBankTransferRequest("my own mistake")));
        (await reject.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("BANK_TRANSFER_FOUR_EYES");

        (await StateAsync(o.Order, o.Variant)).Should().Be((OrderStatus.PendingPayment, 2, 10, 0));
        await using var db = fixture.CreateContext();
        (await db.BankTransferReceipts.AsNoTracking().SingleAsync(r => r.Id == recorded.Transfer.Id)).Status.Should().Be(BankTransferStatus.Recorded);
    }

    [PostgresFact]
    public async Task TheQueue_ShowsTheLastRejectedReceipt_UntilANewOneIsRecorded()
    {
        var o = await BankTransferOrderAsync();
        var recorder = await TestUsers.CreateAsync(fixture);
        var checker = await TestUsers.CreateAsync(fixture);
        var first = await RunAsync(recorder, s => s.RecordAsync(o.Order, Transfer(o.Total, Ref())));
        await RunAsync(checker, s => s.RejectAsync(first.Transfer.Id, new RejectBankTransferRequest("wrong reference")));

        var afterReject = (await RunAsync(checker, s => s.QueueAsync())).Single(i => i.OrderId == o.Order);
        afterReject.Recorded!.Id.Should().Be(first.Transfer.Id);
        afterReject.Recorded.Status.Should().Be("rejected");
        afterReject.Recorded.DecisionReason.Should().Be("wrong reference");

        var second = await RunAsync(recorder, s => s.RecordAsync(o.Order, Transfer(o.Total, Ref())));
        var afterNew = (await RunAsync(checker, s => s.QueueAsync())).Single(i => i.OrderId == o.Order);
        afterNew.Recorded!.Id.Should().Be(second.Transfer.Id);
        afterNew.Recorded.Status.Should().Be("recorded");
    }

    [PostgresFact]
    public async Task AWrongAmount_IsRefused_ShortOrOver_AndNothingIsStored()
    {
        var o = await BankTransferOrderAsync();
        var recorder = await TestUsers.CreateAsync(fixture);
        foreach (var amount in new[] { o.Total - 1, o.Total + 1 })
        {
            var record = () => RunAsync(recorder, s => s.RecordAsync(o.Order, Transfer(amount, Ref())));
            (await record.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("BANK_TRANSFER_AMOUNT_MISMATCH");
        }
        await using var db = fixture.CreateContext();
        (await db.BankTransferReceipts.CountAsync(r => r.OrderId == o.Order)).Should().Be(0);
    }

    [PostgresFact]
    public async Task Verifying_CapturesConfirmsAndCommitsTheStock_InOneTransaction()
    {
        var o = await BankTransferOrderAsync();
        var (recorder, verifier) = (await TestUsers.CreateAsync(fixture), await TestUsers.CreateAsync(fixture));
        var recorded = await RunAsync(recorder, s => s.RecordAsync(o.Order, Transfer(o.Total, Ref())));
        var verified = await RunAsync(verifier, s => s.VerifyAsync(recorded.Transfer.Id));

        (await StateAsync(o.Order, o.Variant)).Should().Be((OrderStatus.Confirmed, 0, 8, 1));
        await using (var db = fixture.CreateContext())
        {
            var payment = await db.Payments.AsNoTracking().SingleAsync(p => p.OrderId == o.Order);
            (payment.Id, payment.Provider, payment.AmountMinor).Should().Be((verified.PaymentId!.Value, "bank_transfer", o.Total));
            (await db.StockReservations.Where(r => r.ReferenceId == o.Order).Select(r => r.Status).ToListAsync()).Should().OnlyContain(s => s == ReservationStatus.Fulfilled);
            (await db.AuditLogs.CountAsync(a => a.Action == BankTransferService.VerifiedAction && a.EntityId == recorded.Transfer.Id.ToString())).Should().Be(1);
            (await db.OutboxMessages.CountAsync(m => m.EventType == BankTransferService.VerifiedAction && m.AggregateId == o.Order)).Should().Be(1);
            (await db.Orders.AsNoTracking().SingleAsync(x => x.Id == o.Order)).LegalDeliveryDeadlineUtc.Should().NotBeNull();
        }

        // The same step with the hold gone: the deduction fails, so the capture and the confirmation roll back with it.
        var lost = await BankTransferOrderAsync();
        var second = await RunAsync(recorder, s => s.RecordAsync(lost.Order, Transfer(lost.Total, Ref())));
        await using (var db = fixture.CreateContext())
            await new InventoryService(db, new NoopLockProvider(), TimeProvider.System).CancelAsync(lost.Order);
        var verify = () => RunAsync(verifier, s => s.VerifyAsync(second.Transfer.Id));
        (await verify.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("STOCK_HOLD_LOST");
        (await StateAsync(lost.Order, lost.Variant)).Should().Be((OrderStatus.PendingPayment, 0, 10, 0));
        await using (var db = fixture.CreateContext())
        {
            (await db.Payments.CountAsync(p => p.OrderId == lost.Order)).Should().Be(0);
            (await db.BankTransferReceipts.AsNoTracking().SingleAsync(r => r.Id == second.Transfer.Id)).Status.Should().Be(BankTransferStatus.Recorded);
            (await db.AuditLogs.CountAsync(a => a.Action == BankTransferService.VerifiedAction && a.EntityId == second.Transfer.Id.ToString())).Should().Be(0);
        }
    }

    [PostgresFact]
    public async Task AnExpiredOrder_CannotBeConfirmed_BeforeOrAfterTheSweep()
    {
        var o = await BankTransferOrderAsync();
        var (recorder, verifier) = (await TestUsers.CreateAsync(fixture), await TestUsers.CreateAsync(fixture));
        var recorded = await RunAsync(recorder, s => s.RecordAsync(o.Order, Transfer(o.Total, Ref())));
        DateTime due;
        await using (var db = fixture.CreateContext()) due = (await db.Orders.AsNoTracking().SingleAsync(x => x.Id == o.Order)).PaymentDueAtUtc!.Value;

        var late = () => RunAsync(verifier, s => s.VerifyAsync(recorded.Transfer.Id), now: due.AddMinutes(1));
        (await late.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("ORDER_PAYMENT_EXPIRED");

        await using (var db = fixture.CreateContext())
        {
            var orders = new OrderService(db, new InventoryService(db, new NoopLockProvider(), TimeProvider.System), TimeProvider.System,
                ShippingTestKit.DevelopmentQuoter(db), new Mechware.Infrastructure.Pricing.PriceListResolver(db));
            (await orders.ExpireUnpaidAsync(due.AddMinutes(1))).Should().BeGreaterThanOrEqualTo(1);
        }
        var afterSweep = () => RunAsync(verifier, s => s.VerifyAsync(recorded.Transfer.Id));
        (await afterSweep.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("ORDER_NOT_PAYABLE");
        (await StateAsync(o.Order, o.Variant)).Should().Be((OrderStatus.Cancelled, 0, 10, 0));
    }
}

/// <summary>E5.6 permission matrix over HTTP: roles, step-up, four eyes, the buyer's own instructions (dummy bank values), no-store.</summary>
public sealed class BankTransferEndpointsTests(BankTransferEndpointsTests.Factory factory) : IClassFixture<BankTransferEndpointsTests.Factory>
{
    public sealed class Factory() : DbBackedFactory(null, new Dictionary<string, string>
    {
        ["Payments:BankTransfer:AccountName"] = "Dummy Account",
        ["Payments:BankTransfer:AccountNumber"] = "0000000000000",
        ["Payments:BankTransfer:BankName"] = "Dummy Bank",
        ["Payments:BankTransfer:Branch"] = "Dummy Branch",
        ["Payments:BankTransfer:RoutingNumber"] = "000000000"
    });

    private const string Totp = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    private const string Password = "BankTransfer#2026!";

    private MechwareDbContext Db() => new(new DbContextOptionsBuilder<MechwareDbContext>().UseNpgsql(factory.ConnectionString).Options);

    private sealed record Person(HttpClient Client, Guid UserId);

    [Theory]
    [InlineData(Permissions.Roles.Finance, true, true)]
    [InlineData(Permissions.Roles.Admin, true, true)]
    [InlineData(Permissions.Roles.Support, false, false)]
    [InlineData(Permissions.Roles.Moderator, false, false)]
    [InlineData(Permissions.Roles.Buyer, false, false)]
    [InlineData(Permissions.Roles.Seller, false, false)]
    public void TransferPermissions_PerRole(string role, bool record, bool verify)
    {
        var granted = Permissions.GetDefaultPermissionsForRole(role);
        (granted.Contains(Permissions.PaymentsRecordTransfer), granted.Contains(Permissions.PaymentsVerifyTransfer)).Should().Be((record, verify));
    }

    private async Task<Person> PersonAsync(string role)
    {
        var email = $"bt.{Guid.NewGuid():N}"[..22] + "@mechware.com.bd";
        var staff = role != Permissions.Roles.Buyer;
        Guid id;
        await using (var db = Db())
        {
            var user = User.Create(email, null, IdentityTestKit.Hasher.HashPassword(Password), "Transfer " + role, "en");
            user.VerifyEmail(DateTime.UtcNow);
            user.AssignRole(Guid.NewGuid(), role);
            if (staff)
            {
                user.ConfigureTwoFactorSecret(TwoFactorSecrets.SealSecret(user.Id, Totp), TwoFactorSecrets.SealRecoveryCodes(user.Id, "[]"), DateTime.UtcNow);
                user.EnableTwoFactor(DateTime.UtcNow);
            }
            db.Users.Add(user);
            if (!staff) db.Addresses.Add(TestUsers.DefaultAddress(user.Id));
            await db.SaveChangesAsync();
            id = user.Id;
        }

        var client = factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/v1/auth/login", staff
            ? new { identifier = email, password = Password, totpCode = IdentityTestKit.Totp.ComputeTotpCode(Totp, DateTimeOffset.UtcNow) }
            : (object)new { identifier = email, password = Password });
        login.StatusCode.Should().Be(HttpStatusCode.OK, await login.Content.ReadAsStringAsync());
        using var doc = JsonDocument.Parse(await login.Content.ReadAsStringAsync());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", doc.RootElement.GetProperty("data").GetProperty("accessToken").GetString());
        return new Person(client, id);
    }

    private async Task<string> CodeAsync(Person who)
    {
        await using var db = Db();
        await db.Users.Where(u => u.Id == who.UserId).ExecuteUpdateAsync(s => s.SetProperty(u => u.LastUsedTotpTimeStep, (long?)null));
        return IdentityTestKit.Totp.ComputeTotpCode(Totp, DateTimeOffset.UtcNow);
    }

    private static Task<HttpResponseMessage> PostAsync(Person who, string url, object? body = null, string? code = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(body ?? new { }) };
        if (code is not null) request.Headers.Add("X-Step-Up-Code", code);
        return who.Client.SendAsync(request);
    }

    private static async Task<JsonElement> DataAsync(HttpResponseMessage r, HttpStatusCode expected)
    {
        var text = await r.Content.ReadAsStringAsync();
        r.StatusCode.Should().Be(expected, text);
        using var doc = JsonDocument.Parse(text);
        return doc.RootElement.GetProperty("data").Clone();
    }

    private static async Task<string> ErrorAsync(HttpResponseMessage r, HttpStatusCode expected)
    {
        var text = await r.Content.ReadAsStringAsync();
        r.StatusCode.Should().Be(expected, text);
        using var doc = JsonDocument.Parse(text);
        return doc.RootElement.GetProperty("error").GetProperty("code").GetString()!;
    }

    [PostgresFact]
    public async Task OverHttp_BuyerChoosesAtPlacement_FinanceRecords_AnotherVerifiesWithACode()
    {
        factory.CreateClient().Dispose();
        var (buyer, support, financeA, financeB) = (await PersonAsync(Permissions.Roles.Buyer), await PersonAsync(Permissions.Roles.Support),
            await PersonAsync(Permissions.Roles.Finance), await PersonAsync(Permissions.Roles.Finance));
        Guid variant;
        await using (var db = Db()) variant = (await CatalogTestData.SeedVariantAsync(db, onHand: 5, priceMinor: 100_000)).VariantId;

        var place = new HttpRequestMessage(HttpMethod.Post, "/api/v1/orders")
        {
            Content = JsonContent.Create(new { lines = new[] { new { variantId = variant, quantity = 1 } }, paymentMethod = "bank_transfer" })
        };
        place.Headers.Add("Idempotency-Key", "bt-" + Guid.NewGuid().ToString("N"));
        var placed = await DataAsync(await buyer.Client.SendAsync(place), HttpStatusCode.Created);
        var orderId = placed.GetProperty("orderId").GetGuid();
        var total = placed.GetProperty("grandTotalMinor").GetInt64();

        var read = await buyer.Client.GetAsync($"/api/v1/orders/{orderId}/payment/bank-transfer");
        (read.Headers.CacheControl is { NoStore: true, Private: true }).Should().BeTrue();
        var instructions = await DataAsync(read, HttpStatusCode.OK);
        (instructions.GetProperty("status").GetString(), instructions.GetProperty("paymentReference").GetString(), instructions.GetProperty("bankName").GetString())
            .Should().Be(("awaiting_bank_transfer", placed.GetProperty("orderNumber").GetString(), "Dummy Bank"));
        (await DataAsync(await buyer.Client.GetAsync($"/api/v1/orders/{orderId}"), HttpStatusCode.OK)).GetProperty("paymentMethod").GetString().Should().Be("bank_transfer");

        var body = new { amountMinor = total, reference = "TT" + Guid.NewGuid().ToString("N")[..10], receivedOn = DateOnly.FromDateTime(DateTime.UtcNow.AddHours(6)).ToString("yyyy-MM-dd") };
        var url = $"/api/v1/admin/orders/{orderId}/bank-transfers";
        (await PostAsync(buyer, url, body)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await PostAsync(support, url, body)).StatusCode.Should().Be(HttpStatusCode.Forbidden, "Support never records money");
        (await buyer.Client.GetAsync("/api/v1/admin/bank-transfers")).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        var id = (await DataAsync(await PostAsync(financeA, url, body), HttpStatusCode.Created)).GetProperty("id").GetGuid();
        (await DataAsync(await PostAsync(financeA, url, body), HttpStatusCode.OK)).GetProperty("id").GetGuid().Should().Be(id, "a replay");
        var queue = await DataAsync(await financeB.Client.GetAsync("/api/v1/admin/bank-transfers"), HttpStatusCode.OK);
        queue.GetProperty("items").EnumerateArray().Should().Contain(i => i.GetProperty("orderId").GetGuid() == orderId);

        var verify = $"/api/v1/admin/bank-transfers/{id}/verify";
        (await PostAsync(support, verify, code: await CodeAsync(support))).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await ErrorAsync(await PostAsync(financeB, verify), HttpStatusCode.Forbidden)).Should().Be("STEP_UP_REQUIRED");
        (await ErrorAsync(await PostAsync(financeA, verify, code: await CodeAsync(financeA)), HttpStatusCode.Conflict)).Should().Be("BANK_TRANSFER_FOUR_EYES");
        (await DataAsync(await PostAsync(financeB, verify, code: await CodeAsync(financeB)), HttpStatusCode.OK)).GetProperty("status").GetString().Should().Be("verified");

        (await DataAsync(await buyer.Client.GetAsync($"/api/v1/orders/{orderId}/payment/bank-transfer"), HttpStatusCode.OK))
            .GetProperty("status").GetString().Should().Be("paid");
        await using var check = Db();
        (await check.Orders.AsNoTracking().SingleAsync(o => o.Id == orderId)).Status.Should().Be(OrderStatus.Confirmed);
    }
}
