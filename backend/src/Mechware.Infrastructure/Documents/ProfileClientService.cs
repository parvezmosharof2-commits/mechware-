using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Mechware.Application.Content;
using Mechware.Application.Identity;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Content;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Persistence;

namespace Mechware.Infrastructure.Documents;

/// <summary>
/// The company profile's client names: at most <see cref="ProfileClient.MaxClients"/>, unique ignoring case (409
/// <c>CLIENT_EXISTS</c>), in staff's order. Every change runs under one advisory lock and writes an audit row <c>content.client.*</c>.
/// </summary>
public sealed class ProfileClientService(MechwareDbContext db, ICurrentUserService user, TimeProvider clock) : IProfileClientService
{
    public const string CreatedAction = "content.client.created";
    public const string UpdatedAction = "content.client.updated";
    public const string DeletedAction = "content.client.deleted";
    public const string ReorderedAction = "content.client.reordered";
    private const string AuditEntity = "profile_clients";
    private const string ListId = "company-profile-clients";
    private const string LockKey = "content-profile-clients";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<IReadOnlyList<ProfileClientDto>> ListAsync(CancellationToken ct = default) =>
        [.. (await Ordered(db.ProfileClients.AsNoTracking()).ToListAsync(ct)).Select(ToDto)];

    public async Task<IReadOnlyList<string>> ListPublicAsync(CancellationToken ct = default) =>
        await Ordered(db.ProfileClients.AsNoTracking().Where(c => c.IsPublished)).Select(c => c.Name).ToListAsync(ct);

    public async Task<ProfileClientDto> CreateAsync(ProfileClientFields fields, CancellationToken ct = default)
    {
        ProfileClient? created = null;
        await ChangeAsync(async () =>
        {
            if (await db.ProfileClients.CountAsync(ct) >= ProfileClient.MaxClients)
                throw new ValidationException("name", $"The company profile can list at most {ProfileClient.MaxClients} clients. Remove one first.");
            int next = (await db.ProfileClients.MaxAsync(c => (int?)c.SortOrder, ct) ?? -1) + 1;
            created = new ProfileClient(Guid.NewGuid(), fields.Name, fields.IsPublished, next, Now());
            if (await db.ProfileClients.AnyAsync(c => c.NormalizedName == created.NormalizedName, ct)) throw Taken();
            db.ProfileClients.Add(created);
            return Audit(CreatedAction, created.Id, null, Snapshot(created));
        }, ct);
        return ToDto(created!);
    }

    public async Task<ProfileClientDto> UpdateAsync(Guid clientId, ProfileClientFields fields, CancellationToken ct = default)
    {
        ProfileClient? changed = null;
        await ChangeAsync(async () =>
        {
            changed = await db.ProfileClients.FirstOrDefaultAsync(c => c.Id == clientId, ct) ?? throw NotFound();
            var before = Snapshot(changed);
            changed.Update(fields.Name, fields.IsPublished, Now());
            if (await db.ProfileClients.AnyAsync(c => c.NormalizedName == changed.NormalizedName && c.Id != clientId, ct)) throw Taken();
            return Audit(UpdatedAction, clientId, before, Snapshot(changed));
        }, ct);
        return ToDto(changed!);
    }

    public async Task DeleteAsync(Guid clientId, CancellationToken ct = default) =>
        await ChangeAsync(async () =>
        {
            var clients = await Ordered(db.ProfileClients).ToListAsync(ct);
            var removed = clients.FirstOrDefault(c => c.Id == clientId) ?? throw NotFound();
            db.ProfileClients.Remove(removed);
            var rest = clients.Where(c => c.Id != clientId).ToList();
            for (int i = 0; i < rest.Count; i++) rest[i].MoveTo(i);   // the gap closes
            return Audit(DeletedAction, clientId, Snapshot(removed), null);
        }, ct);

    public async Task<IReadOnlyList<ProfileClientDto>> ReorderAsync(IReadOnlyList<Guid> orderedIds, CancellationToken ct = default)
    {
        await ChangeAsync(async () =>
        {
            var clients = await db.ProfileClients.ToListAsync(ct);
            var before = Order(clients);
            ProfileProjectRules.Reorder(clients, orderedIds, c => c.Id, (c, i) => c.MoveTo(i), "client");
            return Audit(ReorderedAction, null, before, Order(clients));
        }, ct);
        return await ListAsync(ct);
    }

    private static IQueryable<ProfileClient> Ordered(IQueryable<ProfileClient> q) => q.OrderBy(c => c.SortOrder).ThenBy(c => c.CreatedAtUtc).ThenBy(c => c.Id);

    private async Task ChangeAsync(Func<Task<AuditLog>> change, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({LockKey}, 0))", ct);
        db.AuditLogs.Add(await change());
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            throw Taken();
        }

        await tx.CommitAsync(ct);
    }

    private DateTime Now() => clock.GetUtcNow().UtcDateTime;

    private static KeyNotFoundException NotFound() => new("The client does not exist.");

    private static ConflictException Taken() => new("CLIENT_EXISTS", "This client is already in the list.");

    private static object Snapshot(ProfileClient c) => new { ClientId = c.Id, c.Name, c.SortOrder, c.IsPublished };

    private static object Order(List<ProfileClient> clients) => new { Order = clients.OrderBy(c => c.SortOrder).Select(c => c.Id).ToList() };

    private AuditLog Audit(string action, Guid? entityId, object? before, object? after) =>
        new(Guid.NewGuid(), user.UserId, user.IpAddress, action, AuditEntity, entityId?.ToString() ?? ListId,
            before is null ? null : JsonSerializer.Serialize(before, Json), after is null ? null : JsonSerializer.Serialize(after, Json),
            user.CorrelationId, clock.GetUtcNow().UtcDateTime);

    private static ProfileClientDto ToDto(ProfileClient c) => new(c.Id, c.Name, c.SortOrder, c.IsPublished, c.CreatedAtUtc, c.UpdatedAtUtc);
}
