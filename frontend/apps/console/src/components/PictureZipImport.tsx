'use client';

import * as React from 'react';
import { Button } from '@mechware/ui';
import {
  IMAGE_ZIP_MAX_FILES, ZIP_PROBLEM_TEXT, canImportPictures, checkZipFile, entryStatus, importSummary, nextZipKey, reportToCsv, zipImportErrorText,
  type ImageImportReport
} from '@mechware/api-client';
import { problemCode, problemMessage, problemStatus } from '../lib/api';
import { productImageImportApi } from '../lib/catalogApi';

const PAGE_SIZE = 50;
const freshKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `pz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
const TONE = { success: 'text-success', fault: 'text-fault', muted: 'text-text-muted' } as const;

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-surface-border bg-bg-subtle p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">{label}</div>
      <div className="mt-1 font-mono text-xl font-bold" data-testid={`pz-stat-${label.toLowerCase().replace(/\W+/g, '-')}`}>{value.toLocaleString('en')}</div>
    </div>
  );
}

function ReportTable({ report, title }: { report: ImageImportReport; title: string }) {
  const [page, setPage] = React.useState(1);
  const [onlyProblems, setOnlyProblems] = React.useState(false);
  React.useEffect(() => setPage(1), [report, onlyProblems]);
  const rows = onlyProblems ? report.entries.filter((e) => e.result === 'refused') : report.entries;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const slice = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const download = () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF' + reportToCsv(report.entries)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'picture-import.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section aria-label={title} className="space-y-4">
      <h3 className="font-display text-lg font-bold">{title}</h3>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={report.committed ? 'Added' : 'To add'} value={report.toAdd} />
        <Stat label="Products" value={report.productsChanged} />
        <Stat label="Not added" value={report.refused} />
        <Stat label="Ignored" value={report.ignored} />
      </div>
      <p role="status" className={`text-sm font-medium ${report.refused ? 'text-text' : 'text-success'}`} data-testid="pz-summary">{importSummary(report)}</p>
      {report.refused > 0 && <p className="text-xs text-text-muted">A product gets all of its pictures from the zip or none of them. Fix the files marked &quot;Not added&quot; and check again.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
          Show only files that were not added
        </label>
        <Button type="button" variant="outline" size="sm" onClick={download}>Download report (CSV)</Button>
      </div>
      <div className="relative overflow-x-auto rounded-md border border-surface-border">
        <table className="w-full text-left text-xs" data-testid="pz-table">
          <caption className="sr-only">{title}: one row per file in the zip</caption>
          <thead className="bg-bg-subtle text-text-muted">
            <tr>
              <th scope="col" className="px-3 py-2">File</th>
              <th scope="col" className="px-3 py-2">SKU</th>
              <th scope="col" className="px-3 py-2">Product</th>
              <th scope="col" className="px-3 py-2">Result</th>
            </tr>
          </thead>
          <tbody>
            {slice.map((e, i) => {
              const s = entryStatus(e, report.committed);
              return (
                <tr key={`${e.file}-${i}`} className="border-t border-surface-border align-top">
                  <td className="break-all px-3 py-2 font-mono">{e.file}</td>
                  <td className="px-3 py-2 font-mono">{e.sku ?? ''}</td>
                  <td className="px-3 py-2">{e.productTitle ?? ''}</td>
                  <td className="px-3 py-2"><span className={`font-semibold ${TONE[s.tone]}`}>{s.label}</span><span className="block text-text-muted">{s.text}</span></td>
                </tr>
              );
            })}
            {slice.length === 0 && <tr><td colSpan={4} className="px-3 py-3 text-text-muted">Nothing to show.</td></tr>}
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
    </section>
  );
}

/** "Pictures (ZIP)": check a zip of pictures named by SKU, then add them. A check writes nothing. */
export function PictureZipImport() {
  const [file, setFile] = React.useState<File | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [checked, setChecked] = React.useState<{ report: ImageImportReport; file: File } | null>(null);
  const [result, setResult] = React.useState<ImageImportReport | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<'check' | 'commit' | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const key = React.useRef<{ key: string; fingerprint: string } | null>(null);

  const fail = (err: unknown) => setError(zipImportErrorText({ status: problemStatus(err), code: problemCode(err), message: problemMessage(err, '') }));

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.files?.[0] ?? null;
    const problem = next ? checkZipFile(next) : null;
    setFileError(problem ? ZIP_PROBLEM_TEXT[problem] : null);
    setFile(problem ? null : next);
    setChecked(null);
    setResult(null);
    setError(null);
    if (problem && inputRef.current) inputRef.current.value = '';
  };

  const check = async () => {
    const problem = checkZipFile(file);
    if (problem || !file) return setFileError(ZIP_PROBLEM_TEXT[problem ?? 'zip.missing']);
    setBusy('check');
    setError(null);
    setResult(null);
    try {
      setChecked({ report: await productImageImportApi.dryRun(file), file });
    } catch (err) {
      setChecked(null);
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const canImport = busy === null && checked !== null && checked.file === file && canImportPictures(checked.report);

  const commit = async () => {
    if (!file || !canImport) return;
    setBusy('commit');
    setError(null);
    key.current = nextZipKey(key.current, file, freshKey);
    try {
      setResult(await productImageImportApi.commit(file, key.current.key));
      setChecked(null);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="pz-title" className="space-y-6" data-testid="picture-zip-import">
      <div className="space-y-4 rounded-xl border border-surface-border bg-surface p-6">
        <h2 id="pz-title" className="font-display text-lg font-bold">Pictures (ZIP)</h2>
        <p className="text-sm text-text-muted">
          Add product pictures in bulk. Put the pictures in one .zip (up to 50 MB and {IMAGE_ZIP_MAX_FILES} files; JPG, PNG or WebP, each up to 5 MB and 200 to 6000 pixels a side) and name each file after the product&apos;s SKU.
          Check the zip first: a check writes nothing.
        </p>
        <div className="rounded-md border border-surface-border bg-bg-subtle p-3 text-sm">
          <p className="font-semibold">How to name the files</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-text-muted">
            <li><span className="font-mono text-text">AB-100.jpg</span> is the first picture of SKU AB-100. If the product has no picture yet, it becomes the main picture.</li>
            <li><span className="font-mono text-text">AB-100_2.png</span> and <span className="font-mono text-text">AB-100-3.webp</span> are pictures 2 and 3. The number sets the order.</li>
            <li>Capital or small letters do not matter. Folders, hidden files and a zip inside the zip are not used.</li>
            <li>A product that already has pictures keeps them; new ones are added behind. A product holds up to 12.</li>
            <li>A product gets all of its pictures from the zip or none of them. One bad picture never stops other products.</li>
          </ul>
        </div>
        <div>
          <label htmlFor="pz-file" className="block text-xs font-semibold text-text-muted">ZIP file</label>
          <input id="pz-file" ref={inputRef} type="file" accept=".zip,application/zip" onChange={pick} disabled={busy !== null} className="mt-1 block w-full text-sm" />
          {fileError && <p role="alert" className="mt-1 text-xs font-medium text-fault">{fileError}</p>}
          {file && !fileError && <p className="mt-1 text-xs text-text-muted">{file.name} ({(file.size / (1024 * 1024)).toFixed(1)} MB)</p>}
        </div>
        <Button type="button" onClick={check} isLoading={busy === 'check'} disabled={busy !== null || !file}>Check zip</Button>
      </div>

      {error && <div role="alert" className="rounded-md border border-fault bg-bg-subtle p-3 text-sm font-medium text-fault">{error}</div>}

      {checked && (
        <div className="space-y-5 rounded-xl border border-surface-border bg-surface p-6">
          <ReportTable report={checked.report} title="Check result" />
          <div className="space-y-2 border-t border-surface-border pt-4">
            <Button type="button" onClick={() => void commit()} isLoading={busy === 'commit'} disabled={!canImport}>Import pictures</Button>
            {checked.report.toAdd === 0 && <p className="text-xs text-text-muted">Nothing can be added from this zip. Fix the files and check again.</p>}
            <p className="text-xs text-text-muted">Pressing Import again with the same zip does not add anything twice.</p>
          </div>
        </div>
      )}

      {result && (
        <div className="space-y-3 rounded-xl border border-surface-border bg-surface p-6">
          <ReportTable report={result} title="Import result" />
          {result.replayed && <p className="text-xs text-text-muted">This zip was already imported; this is the report of that import.</p>}
        </div>
      )}
    </section>
  );
}
