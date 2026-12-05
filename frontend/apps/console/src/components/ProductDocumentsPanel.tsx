'use client';

import * as React from 'react';
import { Button, Skeleton } from '@mechware/ui';
import {
  DOCUMENT_KINDS, MAX_PRODUCT_DOCUMENTS, documentErrorText, documentKindLabel, formatFileSize, problemCode, problemFieldErrors, problemMessage, problemStatus, validateDocumentFile,
  type DocumentKind, type ProductDocument
} from '@mechware/api-client';
import { createProductDocumentsApi } from '@mechware/api-client';
import { api } from '../lib/api';

import { useResource } from '../lib/useResource';
import { Modal, ModalFooter } from './Modal';
import { SECTION } from './ProductPanels';

// Created here, not in lib/api, so this panel's API code stays in the lazy chunk and out of every route's first load.
const productDocumentsApi = createProductDocumentsApi(api);

const SELECT = 'block w-full rounded-md border border-surface-border bg-surface p-2 text-sm';
const errorText = (err: unknown) =>
  documentErrorText({ status: problemStatus(err), code: problemCode(err), message: problemMessage(err, ''), fields: problemFieldErrors(err) });
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** Datasheets, CAD models and certificates of one product (`catalog.manage`, which the whole page already needs). Files are scanned before they are stored, so every listed file is clean. */
export default function ProductDocumentsPanel({ productId }: { productId: string }) {
  const res = useResource(() => productDocumentsApi.list(productId), productId);
  const docs: ProductDocument[] = res.data ?? [];
  const [kind, setKind] = React.useState<DocumentKind>('datasheet');
  const [file, setFile] = React.useState<File | null>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState<ProductDocument | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [deleteProblem, setDeleteProblem] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const uploading = progress !== null;
  const rule = DOCUMENT_KINDS.find((k) => k.value === kind)!;

  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone(null);
    if (!file) { setProblem('Choose a file first.'); return; }
    const bad = validateDocumentFile(kind, file.name, file.size, docs.length);
    if (bad) { setProblem(bad); return; }
    setProblem(null);
    setProgress(0);
    try {
      await productDocumentsApi.upload(productId, kind, file, setProgress);
      setDone(`${file.name} was scanned and added.`);
      setFile(null);
      if (input.current) input.current.value = '';
      res.reload();
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setProgress(null);
    }
  };

  const remove = async () => {
    if (!asking) return;
    setDeleting(true);
    setDeleteProblem(null);
    try {
      await productDocumentsApi.remove(productId, asking.id);
      setAsking(null);
      setDone('The document was deleted.');
      res.reload();
    } catch (err) {
      setDeleteProblem(errorText(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section aria-labelledby="documents" className={SECTION} data-testid="documents-panel">
      <h2 id="documents" className="font-display text-lg font-bold">Documents ({docs.length})</h2>
      <p className="text-xs text-text-muted">Datasheets, CAD models and certificates buyers can download. Every file is checked and scanned for malware before it is stored; a product holds up to {MAX_PRODUCT_DOCUMENTS}.</p>
      {res.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-medium text-fault">
          <span>{errorText(res.error)}</span>
          <Button type="button" variant="outline" size="sm" onClick={res.reload}>Try again</Button>
        </div>
      ) : res.loading && !res.data ? (
        <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-16 w-full" /></div>
      ) : docs.length === 0 ? (
        <p role="status" className="text-sm text-text-muted" data-testid="documents-empty">No documents yet.</p>
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-text-muted"><tr><th className="py-1 pr-3 font-medium">File</th><th className="pr-3 font-medium">Kind</th><th className="pr-3 font-medium">Size</th><th className="pr-3 font-medium">Scan</th><th className="pr-3 font-medium">Uploaded</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="border-t border-surface-border" data-testid="document-row">
                  <td className="py-2 pr-3 font-medium [overflow-wrap:anywhere]">{d.fileName}</td>
                  <td className="pr-3">{documentKindLabel(d.kind)}</td>
                  <td className="pr-3 whitespace-nowrap">{formatFileSize(d.sizeBytes)}</td>
                  <td className="pr-3">Clean</td>
                  <td className="pr-3 whitespace-nowrap">{when(d.createdAtUtc)}</td>
                  <td className="text-right"><Button type="button" size="sm" variant="outline" onClick={() => { setDeleteProblem(null); setAsking(d); }} aria-label={`Delete ${d.fileName}`}>Delete</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form onSubmit={upload} className="space-y-3 border-t border-surface-border pt-3" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="doc-kind" className="mb-1 block text-sm font-medium">Kind</label>
            <select id="doc-kind" className={SELECT} value={kind} disabled={uploading} onChange={(e) => { setKind(e.target.value as DocumentKind); setProblem(null); }}>
              {DOCUMENT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="doc-file" className="mb-1 block text-sm font-medium">File</label>
            <input id="doc-file" ref={input} type="file" accept={rule.extensions.map((x) => '.' + x).join(',')} disabled={uploading} aria-describedby="doc-hint" className="block w-full text-sm" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setProblem(null); setDone(null); }} />
          </div>
        </div>
        <p id="doc-hint" className="text-xs text-text-muted">{rule.label}, up to {rule.maxBytes / (1024 * 1024)} MB.</p>
        {uploading && <progress value={Math.round(progress * 100)} max={100} aria-label="Upload progress" className="h-2 w-full" data-testid="doc-progress" />}
        {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid="doc-problem">{problem}</p>}
        {done && <p role="status" className="text-sm font-medium text-text-muted" data-testid="doc-done">{done}</p>}
        <Button type="submit" isLoading={uploading} disabled={uploading || docs.length >= MAX_PRODUCT_DOCUMENTS}>{uploading ? `Uploading ${Math.round((progress ?? 0) * 100)}%` : 'Upload document'}</Button>
      </form>
      <Modal open={!!asking} onOpenChange={(next) => { if (!next && !deleting) setAsking(null); }} title="Delete this document?" contentTestId="document-delete-confirm"
        description={<>{asking?.fileName} will be removed from the product and buyers can no longer download it.{deleteProblem && <span role="alert" className="mt-2 block font-medium text-fault">{deleteProblem}</span>}</>}>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={() => setAsking(null)} disabled={deleting}>Cancel</Button>
          <Button type="button" onClick={() => void remove()} isLoading={deleting} disabled={deleting}>Delete</Button>
        </ModalFooter>
      </Modal>
    </section>
  );
}
