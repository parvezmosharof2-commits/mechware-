'use client';

import * as React from 'react';
import { Button, Input, Skeleton } from '@mechware/ui';
import { MAX_CLIENTS, MAX_CLIENT_NAME, moveImage, validateClientName, type CompanyProfileClient } from '@mechware/api-client';
import { useAuth } from '../lib/auth';
import { useResource } from '../lib/useResource';
import { ConsoleShell } from './ConsoleShell';
import { Modal, ModalFooter } from './Modal';
import { NoAccess } from './NoAccess';
import { SECTION, clientError, clientsApi } from './CompanyProfileShared';

function ClientRow({ client, index, count, busy, others, onSave, onMove, onDelete }: {
  client: CompanyProfileClient; index: number; count: number; busy: boolean; others: string[];
  onSave: (name: string, published: boolean) => Promise<boolean>; onMove: (step: -1 | 1) => void; onDelete: () => void;
}) {
  const [name, setName] = React.useState(client.name);
  const [problem, setProblem] = React.useState<string | null>(null);
  React.useEffect(() => setName(client.name), [client.name]);
  const id = `client-${client.id}`;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = validateClientName(name, others);
    setProblem(bad);
    if (!bad) await onSave(name, client.isPublished);
  };
  return (
    <li className="flex flex-col gap-2 border-t border-surface-border pt-3 lg:flex-row lg:items-end" data-testid="client-row">
      <form onSubmit={submit} className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-end" noValidate>
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="mb-1 block text-xs font-medium">Client {index + 1}</label>
          <Input id={id} value={name} maxLength={MAX_CLIENT_NAME} disabled={busy} onChange={(e) => { setName(e.target.value); setProblem(null); }} aria-invalid={!!problem} aria-describedby={problem ? `${id}-problem` : undefined} />
        </div>
        <Button type="submit" size="sm" variant="outline" disabled={busy || name.trim() === client.name} aria-label={`Rename ${client.name}`}>Rename</Button>
      </form>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" className="h-5 w-5" checked={client.isPublished} disabled={busy} onChange={(e) => void onSave(client.name, e.target.checked)} />
        Show on website
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy || index === 0} onClick={() => onMove(-1)} aria-label={`Move up: ${client.name}`}>Move up</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy || index === count - 1} onClick={() => onMove(1)} aria-label={`Move down: ${client.name}`}>Move down</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onDelete} aria-label={`Delete ${client.name}`}>Delete</Button>
      </div>
      {problem && <p id={`${id}-problem`} role="alert" className="text-sm font-medium text-fault">{problem}</p>}
    </li>
  );
}

function Clients() {
  const res = useResource(() => clientsApi.list(), 'company-profile-clients');
  const [clients, setClients] = React.useState<CompanyProfileClient[]>([]);
  React.useEffect(() => { if (res.data) setClients(res.data); }, [res.data]);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [newName, setNewName] = React.useState('');
  const [newPublished, setNewPublished] = React.useState(true);
  const [addProblem, setAddProblem] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState<CompanyProfileClient | null>(null);
  const [deleteProblem, setDeleteProblem] = React.useState<string | null>(null);

  const run = async (action: () => Promise<CompanyProfileClient[] | void>, success: string): Promise<boolean> => {
    setBusy(true); setProblem(null); setDone(null);
    try {
      const next = await action();
      if (next) setClients(next); else res.reload();
      setDone(success);
      return true;
    } catch (err) { setProblem(clientError(err)); return false; }
    finally { setBusy(false); }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = validateClientName(newName, clients.map((c) => c.name)) ?? (clients.length >= MAX_CLIENTS ? `The list can hold up to ${MAX_CLIENTS} clients.` : null);
    setAddProblem(bad);
    if (bad) return;
    if (await run(async () => { await clientsApi.create(newName, newPublished); }, 'The client was added to the end of the list.')) setNewName('');
  };

  const remove = async () => {
    if (!asking) return;
    setBusy(true); setDeleteProblem(null);
    try { await clientsApi.remove(asking.id); setAsking(null); setDone('The client was deleted.'); res.reload(); }
    catch (err) { setDeleteProblem(clientError(err)); }
    finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="clients-title" className={SECTION} data-testid="clients-panel">
      <h2 id="clients-title" className="font-display text-lg font-bold">Clients ({clients.length} of {MAX_CLIENTS})</h2>
      <p className="text-xs text-text-muted">The client names on the public company profile, in the order below. Names that are not shown stay here but visitors do not see them. Changes show on the website within about a minute.</p>
      {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid="clients-problem">{problem}</p>}
      {done && <p role="status" className="text-sm font-medium text-text-muted" data-testid="clients-done">{done}</p>}
      {res.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-medium text-fault">
          <span>{clientError(res.error)}</span>
          <Button type="button" variant="outline" size="sm" onClick={res.reload}>Try again</Button>
        </div>
      ) : res.loading && !res.data ? (
        <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-24 w-full" /></div>
      ) : clients.length === 0 ? (
        <p role="status" className="text-sm text-text-muted">No clients yet.</p>
      ) : (
        <ol className="space-y-3" aria-label="Clients in the order visitors see them">
          {clients.map((c, i) => (
            <ClientRow key={c.id} client={c} index={i} count={clients.length} busy={busy} others={clients.filter((x) => x.id !== c.id).map((x) => x.name)}
              onSave={(name, published) => run(async () => { await clientsApi.update(c.id, name, published); }, 'The client was saved.')}
              onMove={(step) => void run(() => clientsApi.reorder(moveImage(clients.map((x) => x.id), c.id, step)), 'The order was saved.')}
              onDelete={() => { setDeleteProblem(null); setAsking(c); }} />
          ))}
        </ol>
      )}
      <form onSubmit={add} className="space-y-3 border-t border-surface-border pt-3" noValidate>
        <Input label="Add a client" value={newName} maxLength={MAX_CLIENT_NAME} disabled={busy} error={addProblem ?? undefined} onChange={(e) => { setNewName(e.target.value); setAddProblem(null); }} />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={newPublished} disabled={busy} onChange={(e) => setNewPublished(e.target.checked)} />
          Show on website
        </label>
        <Button type="submit" disabled={busy}>Add client</Button>
      </form>
      <Modal open={!!asking} onOpenChange={(next) => { if (!next && !busy) setAsking(null); }} title="Delete this client?" contentTestId="client-delete-confirm"
        description={<>{asking?.name} will be removed from the list. This cannot be undone; you can add the name again later.{deleteProblem && <span role="alert" className="mt-2 block font-medium text-fault">{deleteProblem}</span>}</>}>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={() => setAsking(null)} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={() => void remove()} isLoading={busy} disabled={busy}>Delete</Button>
        </ModalFooter>
      </Modal>
    </section>
  );
}

export function CompanyProfileClientsView() {
  const { user } = useAuth();
  const held = new Set((user?.permissions ?? []).map((p) => p.toLowerCase()));
  return (
    <ConsoleShell activeItemId="profile-clients" title="Company profile clients">
      {held.has('content.manage') ? <Clients /> : <NoAccess permission="content.manage" />}
    </ConsoleShell>
  );
}
