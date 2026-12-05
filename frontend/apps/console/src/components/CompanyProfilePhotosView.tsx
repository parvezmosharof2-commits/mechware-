'use client';

import * as React from 'react';
import { Button, Input, Skeleton } from '@mechware/ui';
import {
  IMAGE_ACCEPT, MAX_PROFILE_PHOTOS, createCompanyProfilePhotosApi, moveImage, problemCode, problemFieldErrors, problemMessage, problemStatus,
  profilePhotoErrorText, validateProfileAlt, validateProfilePhoto, type CompanyProfilePhoto
} from '@mechware/api-client';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useResource } from '../lib/useResource';
import { ConsoleShell } from './ConsoleShell';
import { Modal, ModalFooter } from './Modal';
import { NoAccess } from './NoAccess';

const photosApi = createCompanyProfilePhotosApi(api);

const errorText = (err: unknown) =>
  profilePhotoErrorText({ status: problemStatus(err), code: problemCode(err), message: problemMessage(err, ''), fields: problemFieldErrors(err) });

const SECTION = 'space-y-4 rounded-xl border border-surface-border bg-surface p-4';

/** Small preview, fetched with the staff sign-in. */
function Preview({ photo }: { photo: CompanyProfilePhoto }) {
  const [src, setSrc] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let url: string | null = null;
    let dead = false;
    photosApi.previewBytes(photo.id)
      .then((b) => { if (!dead) { url = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); setSrc(url); } })
      .catch(() => { if (!dead) setFailed(true); });
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [photo.id]);
  const box = 'h-24 w-36 shrink-0 rounded-md border border-surface-border bg-bg-muted';
  // eslint-disable-next-line @next/next/no-img-element -- a blob URL from an authenticated fetch cannot go through next/image
  if (src) return <img src={src} alt={photo.altEn} width={144} height={96} className={`${box} object-cover`} />;
  if (failed) return <div className={`${box} flex items-center justify-center p-1 text-center text-xs text-text-muted`}>Preview not available</div>;
  return <div role="status" className={`${box} animate-pulse`}><span className="sr-only">Loading preview</span></div>;
}

function AltForm({ photo, busy, onSave }: { photo: CompanyProfilePhoto; busy: boolean; onSave: (en: string, bn: string) => Promise<boolean> }) {
  const [en, setEn] = React.useState(photo.altEn);
  const [bn, setBn] = React.useState(photo.altBn ?? '');
  const [problem, setProblem] = React.useState<string | null>(null);
  React.useEffect(() => { setEn(photo.altEn); setBn(photo.altBn ?? ''); }, [photo.altEn, photo.altBn]);
  const changed = en !== photo.altEn || bn !== (photo.altBn ?? '');
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = validateProfileAlt(en, bn);
    setProblem(bad);
    if (!bad) await onSave(en, bn);
  };
  const id = `alt-${photo.id}`;
  return (
    <form onSubmit={save} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
      <div>
        <label htmlFor={`${id}-en`} className="mb-1 block text-xs font-medium">Description (English)</label>
        <Input id={`${id}-en`} value={en} maxLength={200} disabled={busy} onChange={(e) => { setEn(e.target.value); setProblem(null); }} aria-invalid={!!problem} aria-describedby={problem ? `${id}-problem` : undefined} />
      </div>
      <div>
        <label htmlFor={`${id}-bn`} className="mb-1 block text-xs font-medium">Description (Bangla, optional)</label>
        <Input id={`${id}-bn`} lang="bn" value={bn} maxLength={200} disabled={busy} onChange={(e) => { setBn(e.target.value); setProblem(null); }} />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={busy || !changed}>Save description</Button>
      {problem && <p id={`${id}-problem`} role="alert" className="text-sm font-medium text-fault sm:col-span-3">{problem}</p>}
    </form>
  );
}

function Photos() {
  const res = useResource(() => photosApi.list(), 'company-profile-photos');
  const [photos, setPhotos] = React.useState<CompanyProfilePhoto[]>([]);
  React.useEffect(() => { if (res.data) setPhotos(res.data); }, [res.data]);
  const [file, setFile] = React.useState<File | null>(null);
  const [altEn, setAltEn] = React.useState('');
  const [altBn, setAltBn] = React.useState('');
  const [progress, setProgress] = React.useState<number | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [asking, setAsking] = React.useState<CompanyProfilePhoto | null>(null);
  const [deleteProblem, setDeleteProblem] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const uploading = progress !== null;
  const locked = uploading || busy;

  const run = async (action: () => Promise<CompanyProfilePhoto[] | void>, success: string): Promise<boolean> => {
    setBusy(true); setProblem(null); setDone(null);
    try {
      const next = await action();
      if (next) setPhotos(next); else res.reload();
      setDone(success);
      return true;
    } catch (err) {
      setProblem(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone(null);
    if (!file) { setProblem('Choose a photo first.'); return; }
    const bad = validateProfilePhoto(file.name, file.size, altEn, altBn, photos.length);
    if (bad) { setProblem(bad); return; }
    setProblem(null);
    setProgress(0);
    try {
      await photosApi.upload(file, altEn, altBn, setProgress);
      setDone(`${file.name} was checked and added to the end of the ribbon.`);
      setFile(null); setAltEn(''); setAltBn('');
      if (input.current) input.current.value = '';
      res.reload();
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setProgress(null);
    }
  };

  const move = (photo: CompanyProfilePhoto, step: -1 | 1) =>
    run(() => photosApi.reorder(moveImage(photos.map((p) => p.id), photo.id, step)), 'The order was saved.');

  const remove = async () => {
    if (!asking) return;
    setBusy(true); setDeleteProblem(null);
    try {
      await photosApi.remove(asking.id);
      setAsking(null);
      setDone('The photo was removed.');
      res.reload();
    } catch (err) {
      setDeleteProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="profile-photos" className={SECTION} data-testid="profile-photos-panel">
      <h2 id="profile-photos" className="font-display text-lg font-bold">Ribbon photos ({photos.length} of {MAX_PROFILE_PHOTOS})</h2>
      <p className="text-xs text-text-muted">These photos appear first in the &quot;Real machines, real screens&quot; ribbon on the public company profile, in the order below, followed by the built-in photos. JPG, PNG or WebP, up to 5 MB, up to {MAX_PROFILE_PHOTOS} photos. Every photo is checked for viruses and saved without its hidden camera data. Changes show on the website within about a minute.</p>
      {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid="photo-problem">{problem}</p>}
      {done && <p role="status" className="text-sm font-medium text-text-muted" data-testid="photo-done">{done}</p>}
      {res.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-medium text-fault">
          <span>{errorText(res.error)}</span>
          <Button type="button" variant="outline" size="sm" onClick={res.reload}>Try again</Button>
        </div>
      ) : res.loading && !res.data ? (
        <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-24 w-full" /></div>
      ) : photos.length === 0 ? (
        <p role="status" className="text-sm text-text-muted" data-testid="photos-empty">No photos yet. The website shows only the built-in photos.</p>
      ) : (
        <ol className="space-y-3" aria-label="Photos in the order visitors see them">
          {photos.map((photo, i) => (
            <li key={photo.id} className="flex flex-col gap-3 border-t border-surface-border pt-3 sm:flex-row" data-testid="photo-row">
              <Preview photo={photo} />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm font-medium">Photo {i + 1}<span className="ml-2 text-xs font-normal text-text-muted">{photo.width} × {photo.height} px</span></p>
                <AltForm photo={photo} busy={locked} onSave={(en, bn) => run(async () => { await photosApi.setAlt(photo.id, en, bn); res.reload(); }, 'The description was saved.')} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={locked || i === 0} onClick={() => void move(photo, -1)} aria-label={`Move up: photo ${i + 1}`}>Move up</Button>
                  <Button type="button" size="sm" variant="outline" disabled={locked || i === photos.length - 1} onClick={() => void move(photo, 1)} aria-label={`Move down: photo ${i + 1}`}>Move down</Button>
                  <Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => { setDeleteProblem(null); setAsking(photo); }} aria-label={`Remove photo ${i + 1}`}>Remove</Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      <form onSubmit={upload} className="space-y-3 border-t border-surface-border pt-3" noValidate>
        <div>
          <label htmlFor="profile-photo-file" className="mb-1 block text-sm font-medium">Add a photo</label>
          <input id="profile-photo-file" ref={input} type="file" accept={IMAGE_ACCEPT} disabled={locked} className="block w-full text-sm"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setProblem(null); setDone(null); }} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="profile-photo-en" className="mb-1 block text-sm font-medium">Description (English, required)</label>
            <Input id="profile-photo-en" value={altEn} maxLength={200} disabled={locked} onChange={(e) => { setAltEn(e.target.value); setProblem(null); }} />
          </div>
          <div>
            <label htmlFor="profile-photo-bn" className="mb-1 block text-sm font-medium">Description (Bangla, optional)</label>
            <Input id="profile-photo-bn" lang="bn" value={altBn} maxLength={200} disabled={locked} onChange={(e) => { setAltBn(e.target.value); setProblem(null); }} />
          </div>
        </div>
        <p className="text-xs text-text-muted">The description is read aloud to visitors who cannot see the photo. Say what it shows, for example &quot;Siemens PLC panel on a packaging line&quot;.</p>
        {uploading && <progress value={Math.round(progress * 100)} max={100} aria-label="Upload progress" className="h-2 w-full" data-testid="photo-progress" />}
        <Button type="submit" isLoading={uploading} disabled={locked || photos.length >= MAX_PROFILE_PHOTOS}>{uploading ? `Uploading ${Math.round((progress ?? 0) * 100)}%` : 'Upload photo'}</Button>
      </form>
      <Modal open={!!asking} onOpenChange={(next) => { if (!next && !busy) setAsking(null); }} title="Remove this photo?" contentTestId="photo-delete-confirm"
        description={<>Visitors will no longer see it in the ribbon. This cannot be undone; you can upload it again later.{deleteProblem && <span role="alert" className="mt-2 block font-medium text-fault">{deleteProblem}</span>}</>}>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={() => setAsking(null)} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={() => void remove()} isLoading={busy} disabled={busy}>Remove</Button>
        </ModalFooter>
      </Modal>
    </section>
  );
}

export function CompanyProfilePhotosView() {
  const { user } = useAuth();
  const held = new Set((user?.permissions ?? []).map((p) => p.toLowerCase()));
  return (
    <ConsoleShell activeItemId="profile-photos" title="Company profile photos">
      {held.has('content.manage') ? <Photos /> : <NoAccess permission="content.manage" />}
    </ConsoleShell>
  );
}
