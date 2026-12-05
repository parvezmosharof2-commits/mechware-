'use client';

import * as React from 'react';
import {
  clientErrorText, createCompanyProfileClientsApi, createCompanyProfileHeroApi, heroErrorText, createCompanyProfileProjectsApi, problemCode, problemFieldErrors, problemMessage, problemStatus,
  projectErrorText
} from '@mechware/api-client';
import { api } from '../lib/api';

export const projectsApi = createCompanyProfileProjectsApi(api);
export const clientsApi = createCompanyProfileClientsApi(api);
export const heroApi = createCompanyProfileHeroApi(api);

const parts = (err: unknown) => ({ status: problemStatus(err), code: problemCode(err), message: problemMessage(err, ''), fields: problemFieldErrors(err) });
export const projectError = (err: unknown) => projectErrorText(parts(err));
export const clientError = (err: unknown) => clientErrorText(parts(err));
/** `limitMb` is the size limit of the file being uploaded, for the 413 message. */
export const heroError = (err: unknown, limitMb?: number) => heroErrorText(parts(err), limitMb);
export const errorFields = (err: unknown) => problemFieldErrors(err);

export const SECTION = 'space-y-4 rounded-xl border border-surface-border bg-surface p-4';

/** Loads bytes with the staff sign-in and shows them as a blob URL; revoked on unmount. */
export function useBlobUrl(load: () => Promise<ArrayBuffer>, type: string, key: string): { src: string | null; failed: boolean } {
  const [state, setState] = React.useState<{ src: string | null; failed: boolean }>({ src: null, failed: false });
  const loadRef = React.useRef(load);
  loadRef.current = load;
  React.useEffect(() => {
    let url: string | null = null;
    let dead = false;
    setState({ src: null, failed: false });
    loadRef.current()
      .then((b) => { if (!dead) { url = URL.createObjectURL(new Blob([b], { type })); setState({ src: url, failed: false }); } })
      .catch(() => { if (!dead) setState({ src: null, failed: true }); });
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [key, type]);
  return state;
}

/** A small photo preview fetched with the staff sign-in. */
export function PhotoPreview({ projectId, photoId, alt, className = 'h-16 w-24' }: { projectId: string; photoId: string | null; alt: string; className?: string }) {
  const { src, failed } = useBlobUrl(() => (photoId ? projectsApi.photoBytes(projectId, photoId) : Promise.reject(new Error('none'))), 'image/jpeg', `${projectId}/${photoId}`);
  const box = `${className} shrink-0 rounded-md border border-surface-border bg-bg-muted`;
  // eslint-disable-next-line @next/next/no-img-element -- a blob URL from an authenticated fetch cannot go through next/image
  if (src) return <img src={src} alt={alt} className={`${box} object-cover`} />;
  if (failed || !photoId) return <div className={`${box} flex items-center justify-center p-1 text-center text-xs text-text-muted`}>{photoId ? 'No preview' : 'No photo'}</div>;
  return <div role="status" className={`${box} animate-pulse`}><span className="sr-only">Loading preview</span></div>;
}

export const FIELD_CLASS = 'block h-11 w-full rounded-md border border-surface-border-strong bg-bg-muted px-3 text-sm text-text focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent';
