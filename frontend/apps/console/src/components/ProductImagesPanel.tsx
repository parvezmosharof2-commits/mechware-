'use client';

import * as React from 'react';
import { Button, Input, Skeleton } from '@mechware/ui';
import {
  IMAGE_ACCEPT, MAX_PRODUCT_IMAGES, imageErrorText, moveImage, problemCode, problemFieldErrors, problemMessage, problemStatus, validateAlt, validateImageFile,
  type ProductImage
} from '@mechware/api-client';
import { createProductImagesApi } from '@mechware/api-client';
import { api } from '../lib/api';
import { useResource } from '../lib/useResource';
import { Modal, ModalFooter } from './Modal';
import { SECTION } from './ProductPanels';

// Created here, not in lib/api, so this panel's API code stays in the lazy chunk and out of every route's first load.
const productImagesApi = createProductImagesApi(api);

const errorText = (err: unknown) =>
  imageErrorText({ status: problemStatus(err), code: problemCode(err), message: problemMessage(err, ''), fields: problemFieldErrors(err) });

/** A small preview. Uploaded pictures are fetched with the staff sign-in (drafts are not public); others show a neutral box. */
function Preview({ productId, image }: { productId: string; image: ProductImage }) {
  const [src, setSrc] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    if (!image.uploaded) return;
    let url: string | null = null;
    let dead = false;
    productImagesApi.previewBytes(productId, image.id)
      .then((b) => { if (!dead) { url = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); setSrc(url); } })
      .catch(() => { if (!dead) setFailed(true); });
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [productId, image.id, image.uploaded]);
  const box = 'h-24 w-24 shrink-0 rounded-md border border-surface-border bg-bg-muted';
  // eslint-disable-next-line @next/next/no-img-element -- a blob URL from an authenticated fetch cannot go through next/image
  if (src) return <img src={src} alt={image.altEn} width={96} height={96} className={`${box} object-contain`} />;
  if (!image.uploaded || failed) {
    return <div className={`${box} flex items-center justify-center p-1 text-center text-xs text-text-muted`}>{image.uploaded ? 'Preview not available' : 'Picture from a web address'}</div>;
  }
  return <div role="status" className={`${box} animate-pulse`}><span className="sr-only">Loading preview</span></div>;
}

function AltForm({ image, busy, onSave }: { image: ProductImage; busy: boolean; onSave: (en: string, bn: string) => Promise<boolean> }) {
  const [en, setEn] = React.useState(image.altEn);
  const [bn, setBn] = React.useState(image.altBn ?? '');
  const [problem, setProblem] = React.useState<string | null>(null);
  React.useEffect(() => { setEn(image.altEn); setBn(image.altBn ?? ''); }, [image.altEn, image.altBn]);
  const changed = en !== image.altEn || bn !== (image.altBn ?? '');
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = validateAlt(en, bn);
    setProblem(bad);
    if (!bad) await onSave(en, bn);
  };
  const id = `alt-${image.id}`;
  return (
    <form onSubmit={save} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
      <div>
        <label htmlFor={`${id}-en`} className="mb-1 block text-xs font-medium">Description (English)</label>
        <Input id={`${id}-en`} value={en} maxLength={255} disabled={busy} onChange={(e) => { setEn(e.target.value); setProblem(null); }} aria-invalid={!!problem} aria-describedby={problem ? `${id}-problem` : undefined} />
      </div>
      <div>
        <label htmlFor={`${id}-bn`} className="mb-1 block text-xs font-medium">Description (Bangla, optional)</label>
        <Input id={`${id}-bn`} lang="bn" value={bn} maxLength={255} disabled={busy} onChange={(e) => { setBn(e.target.value); setProblem(null); }} />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={busy || !changed}>Save description</Button>
      {problem && <p id={`${id}-problem`} role="alert" className="text-sm font-medium text-fault sm:col-span-3">{problem}</p>}
    </form>
  );
}

/** Pictures of one product (`catalog.manage`, which the whole page already needs). The first one is the main picture buyers see. */
export default function ProductImagesPanel({ productId }: { productId: string }) {
  const res = useResource(() => productImagesApi.list(productId), productId);
  const [images, setImages] = React.useState<ProductImage[]>([]);
  React.useEffect(() => { if (res.data) setImages(res.data); }, [res.data]);
  const [file, setFile] = React.useState<File | null>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [asking, setAsking] = React.useState<ProductImage | null>(null);
  const [deleteProblem, setDeleteProblem] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const uploading = progress !== null;
  const locked = uploading || busy;

  const run = async (action: () => Promise<ProductImage[] | void>, success: string): Promise<boolean> => {
    setBusy(true); setProblem(null); setDone(null);
    try {
      const next = await action();
      if (next) setImages(next); else res.reload();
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
    if (!file) { setProblem('Choose a picture first.'); return; }
    const bad = validateImageFile(file.name, file.size, images.length);
    if (bad) { setProblem(bad); return; }
    setProblem(null);
    setProgress(0);
    try {
      await productImagesApi.upload(productId, file, setProgress);
      setDone(`${file.name} was checked and added.`);
      setFile(null);
      if (input.current) input.current.value = '';
      res.reload();
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setProgress(null);
    }
  };

  const move = (image: ProductImage, step: -1 | 1) =>
    run(() => productImagesApi.reorder(productId, moveImage(images.map((i) => i.id), image.id, step)), 'The order was saved.');

  const remove = async () => {
    if (!asking) return;
    setBusy(true); setDeleteProblem(null);
    try {
      await productImagesApi.remove(productId, asking.id);
      setAsking(null);
      setDone('The picture was removed.');
      res.reload();
    } catch (err) {
      setDeleteProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="images" className={SECTION} data-testid="images-panel">
      <h2 id="images" className="font-display text-lg font-bold">Pictures ({images.length})</h2>
      <p className="text-xs text-text-muted">The first picture is the main one buyers see in lists and search. JPG, PNG or WebP, up to 5 MB, at least 200 pixels on each side. Every picture is checked for viruses and saved without its hidden camera data. Up to {MAX_PRODUCT_IMAGES} per product.</p>
      {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid="image-problem">{problem}</p>}
      {done && <p role="status" className="text-sm font-medium text-text-muted" data-testid="image-done">{done}</p>}
      {res.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-medium text-fault">
          <span>{errorText(res.error)}</span>
          <Button type="button" variant="outline" size="sm" onClick={res.reload}>Try again</Button>
        </div>
      ) : res.loading && !res.data ? (
        <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-24 w-full" /></div>
      ) : images.length === 0 ? (
        <p role="status" className="text-sm text-text-muted" data-testid="images-empty">No pictures yet. Buyers see a plain grey box until you add one.</p>
      ) : (
        <ol className="space-y-3" aria-label="Pictures in the order buyers see them">
          {images.map((image, i) => (
            <li key={image.id} className="flex flex-col gap-3 border-t border-surface-border pt-3 sm:flex-row" data-testid="image-row">
              <Preview productId={productId} image={image} />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm font-medium">
                  {i === 0 ? <span className="rounded bg-accent/10 px-1.5 py-0.5 text-accent">Main picture</span> : `Picture ${i + 1}`}
                  <span className="ml-2 text-xs font-normal text-text-muted">{image.width} × {image.height} px</span>
                </p>
                <AltForm image={image} busy={locked} onSave={(en, bn) => run(async () => { await productImagesApi.setAlt(productId, image.id, en, bn); res.reload(); }, 'The description was saved.')} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={locked || i === 0} onClick={() => void move(image, -1)} aria-label={`Move picture ${i + 1} up`}>Move up</Button>
                  <Button type="button" size="sm" variant="outline" disabled={locked || i === images.length - 1} onClick={() => void move(image, 1)} aria-label={`Move picture ${i + 1} down`}>Move down</Button>
                  {i > 0 && <Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => void run(() => productImagesApi.setMain(productId, image.id), 'The main picture was changed.')} aria-label={`Make picture ${i + 1} the main picture`}>Make main</Button>}
                  <Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => { setDeleteProblem(null); setAsking(image); }} aria-label={`Remove picture ${i + 1}`}>Remove</Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      <form onSubmit={upload} className="space-y-3 border-t border-surface-border pt-3" noValidate>
        <div>
          <label htmlFor="image-file" className="mb-1 block text-sm font-medium">Add a picture</label>
          <input id="image-file" ref={input} type="file" accept={IMAGE_ACCEPT} disabled={locked} className="block w-full text-sm"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setProblem(null); setDone(null); }} />
        </div>
        {uploading && <progress value={Math.round(progress * 100)} max={100} aria-label="Upload progress" className="h-2 w-full" data-testid="image-progress" />}
        <Button type="submit" isLoading={uploading} disabled={locked || images.length >= MAX_PRODUCT_IMAGES}>{uploading ? `Uploading ${Math.round((progress ?? 0) * 100)}%` : 'Upload picture'}</Button>
      </form>
      <Modal open={!!asking} onOpenChange={(next) => { if (!next && !busy) setAsking(null); }} title="Remove this picture?" contentTestId="image-delete-confirm"
        description={<>Buyers will no longer see it. This cannot be undone; you can upload it again later.{deleteProblem && <span role="alert" className="mt-2 block font-medium text-fault">{deleteProblem}</span>}</>}>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={() => setAsking(null)} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={() => void remove()} isLoading={busy} disabled={busy}>Remove</Button>
        </ModalFooter>
      </Modal>
    </section>
  );
}
