'use client';

import * as React from 'react';
import { Button } from '@mechware/ui';
import {
  PICTURE_DOWNLOAD_PAGE_SIZE, PICTURE_STATE_LABEL, pictureDownloadSummary, picturesFinished,
  type PictureDownloadState, type PictureDownloadStatus
} from '@mechware/api-client';
import { problemStatus } from '../lib/api';
import { pictureDownloadsApi } from '../lib/catalogApi';

const POLL_MS = 3000;
const TONE: Record<PictureDownloadState, string> = { queued: 'text-text-muted', downloading: 'text-text', added: 'text-success', refused: 'text-fault' };

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-surface-border bg-bg-subtle p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">{label}</div>
      <div className="mt-1 font-mono text-xl font-bold" data-testid={`pd-${label.toLowerCase().replace(/\W+/g, '-')}`}>{value.toLocaleString('en')}</div>
    </div>
  );
}

function loadError(err: unknown): string {
  const status = problemStatus(err);
  if (status === 401) return 'Your session has ended. Sign in again to see the picture downloads.';
  if (status === 403) return 'Your role does not allow this (catalog.manage).';
  if (status === 404) return 'No picture downloads were found for this import.';
  if (status !== null && status >= 500) return 'The server had a problem reading the picture downloads.';
  return 'Could not reach the server to check the picture downloads.';
}

/**
 * C10.4c "Picture downloads": after an import with image_url values the server downloads the pictures in the background. This
 * panel asks for their progress every few seconds until none is waiting, then stops. Only the summary line is a live region.
 */
export function PictureDownloadsPanel({ importId, queued }: { importId: string; queued: number }) {
  const [status, setStatus] = React.useState<PictureDownloadStatus | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [page, setPage] = React.useState(1);
  const [onlyRefused, setOnlyRefused] = React.useState(false);
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => setPage(1), [onlyRefused]);

  React.useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const next = await pictureDownloadsApi.get(importId, page, onlyRefused);
        if (stopped) return;
        setStatus(next);
        setError(null);
        if (!picturesFinished(next)) timer = setTimeout(load, POLL_MS);
      } catch (err) {
        if (!stopped) setError(loadError(err));
      }
    };
    void load();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [importId, page, onlyRefused, tick]);

  const shownTotal = status ? (onlyRefused ? status.refused : status.total) : 0;
  const pages = Math.max(1, Math.ceil(shownTotal / PICTURE_DOWNLOAD_PAGE_SIZE));

  return (
    <section aria-labelledby="pd-title" className="space-y-4 border-t border-surface-border pt-4" data-testid="picture-downloads">
      <h3 id="pd-title" className="font-display text-base font-bold">Picture downloads</h3>
      <p className="text-xs text-text-muted">
        The file had {queued.toLocaleString('en')} picture address{queued === 1 ? '' : 'es'}. The server downloads them now, one website at a time; you can leave this page.
        Each picture gets the same checks as an upload (type, size, virus check). Only public https:// websites are used.
      </p>
      <p role="status" aria-live="polite" className="text-sm font-medium" data-testid="pd-summary">
        {status ? pictureDownloadSummary(status) : error ? '' : 'Checking the picture downloads...'}
      </p>
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-medium text-fault">
          {error}
          <Button type="button" variant="outline" size="sm" onClick={() => setTick((t) => t + 1)}>Try again</Button>
        </div>
      )}
      {status && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Count label="Waiting" value={status.queued + status.downloading} />
            <Count label="Added" value={status.added} />
            <Count label="Not added" value={status.refused} />
            <Count label="Total" value={status.total} />
          </div>
          <label className="flex min-h-[44px] items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyRefused} onChange={(e) => setOnlyRefused(e.target.checked)} />
            Show only pictures that were not added
          </label>
          <div className="relative overflow-x-auto rounded-md border border-surface-border">
            <table className="w-full text-left text-xs" data-testid="pd-table">
              <caption className="sr-only">Picture downloads of this import, one row per picture address</caption>
              <thead className="bg-bg-subtle text-text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">Row</th>
                  <th scope="col" className="px-3 py-2">SKU</th>
                  <th scope="col" className="px-3 py-2">Picture address</th>
                  <th scope="col" className="px-3 py-2">Result</th>
                </tr>
              </thead>
              <tbody>
                {status.items.map((item) => (
                  <tr key={`${item.row}-${item.url}`} className="border-t border-surface-border align-top">
                    <td className="px-3 py-2 font-mono">{item.row}</td>
                    <td className="px-3 py-2 font-mono">{item.sku}</td>
                    <td className="max-w-[24rem] break-all px-3 py-2 font-mono">{item.url}</td>
                    <td className="px-3 py-2">
                      <span className={`font-semibold ${TONE[item.status]}`}>{PICTURE_STATE_LABEL[item.status]}</span>
                      {item.reason && <span className="block text-text-muted">{item.reason}</span>}
                    </td>
                  </tr>
                ))}
                {status.items.length === 0 && <tr><td colSpan={4} className="px-3 py-3 text-text-muted">Nothing to show.</td></tr>}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="flex items-center gap-3 text-xs">
              <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span>Page {page} of {pages}</span>
              <Button type="button" variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
          {picturesFinished(status) && status.refused > 0 && (
            <p className="text-xs text-text-muted">To try a refused picture again, fix its address (or the website) and import the file again: only refused and new addresses are downloaded again.</p>
          )}
        </>
      )}
    </section>
  );
}
