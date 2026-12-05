'use client';

import * as React from 'react';
import Link from 'next/link';
import { Button, Skeleton } from '@mechware/ui';
import { MAX_FEATURED_PROJECTS, moveImage, type CompanyProfileProject } from '@mechware/api-client';
import { useAuth } from '../lib/auth';
import { useResource } from '../lib/useResource';
import { ConsoleShell } from './ConsoleShell';
import { NoAccess } from './NoAccess';
import { FIELD_CLASS, PhotoPreview, SECTION, projectError, projectsApi } from './CompanyProfileShared';

const pill = 'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium';

function Projects() {
  const res = useResource(() => projectsApi.list(), 'company-profile-projects');
  const [projects, setProjects] = React.useState<CompanyProfileProject[]>([]);
  React.useEffect(() => { if (res.data) setProjects(res.data); }, [res.data]);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [pick, setPick] = React.useState('');

  const featured = projects.filter((p) => p.isFeatured).sort((a, b) => (a.featuredOrder ?? 0) - (b.featuredOrder ?? 0));
  const candidates = projects.filter((p) => p.isPublished && !p.isFeatured);

  const run = async (action: () => Promise<CompanyProfileProject[]>, success: string) => {
    setBusy(true); setProblem(null); setDone(null);
    try { setProjects(await action()); setDone(success); return true; }
    catch (err) { setProblem(projectError(err)); return false; }
    finally { setBusy(false); }
  };
  const move = (id: string, step: -1 | 1) => run(() => projectsApi.reorder(moveImage(projects.map((p) => p.id), id, step)), 'The order was saved.');
  const featuredIds = featured.map((p) => p.id);
  const moveFeatured = (id: string, step: -1 | 1) => run(() => projectsApi.setFeatured(moveImage(featuredIds, id, step)), 'The carousel order was saved.');
  const removeFeatured = (id: string) => run(() => projectsApi.setFeatured(featuredIds.filter((x) => x !== id)), 'The project was taken out of the carousel.');
  const addFeatured = async () => {
    if (!pick) return;
    if (await run(() => projectsApi.setFeatured([...featuredIds, pick]), 'The project was added to the carousel.')) setPick('');
  };

  return (
    <div className="space-y-6">
      <section aria-labelledby="projects-title" className={SECTION} data-testid="projects-panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="projects-title" className="font-display text-lg font-bold">Projects ({projects.length})</h2>
          <Link href="/company-profile/projects/new" className="inline-flex h-11 items-center rounded-md bg-accent px-4 text-sm font-semibold text-accent-fg hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2">New project</Link>
        </div>
        <p className="text-xs text-text-muted">These are the cards under &quot;Projects we are proud of&quot; on the public company profile, in the order below. Hidden projects are not shown. Changes show on the website within about a minute.</p>
        {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid="projects-problem">{problem}</p>}
        {done && <p role="status" className="text-sm font-medium text-text-muted" data-testid="projects-done">{done}</p>}
        {res.error ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-medium text-fault">
            <span>{projectError(res.error)}</span>
            <Button type="button" variant="outline" size="sm" onClick={res.reload}>Try again</Button>
          </div>
        ) : res.loading && !res.data ? (
          <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-24 w-full" /></div>
        ) : projects.length === 0 ? (
          <p role="status" className="text-sm text-text-muted">No projects yet.</p>
        ) : (
          <ol className="space-y-3" aria-label="Projects in list order">
            {projects.map((p, i) => (
              <li key={p.id} className="flex flex-col gap-3 border-t border-surface-border pt-3 sm:flex-row sm:items-center" data-testid="project-row">
                <PhotoPreview projectId={p.id} photoId={p.photos[0]?.id ?? null} alt="" />
                <div className="min-w-0 flex-1 space-y-1">
                  <Link href={`/company-profile/projects/${encodeURIComponent(p.id)}`} className="block break-words font-medium text-accent underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-accent">{p.titleEn}</Link>
                  <p className="break-words text-xs text-text-muted">{p.key}{p.year ? ` · ${p.year}` : ''}</p>
                  <p className="flex flex-wrap gap-1.5">
                    <span className={`${pill} ${p.isPublished ? 'border-surface-border bg-bg-muted' : 'border-fault text-fault'}`}>{p.isPublished ? 'Published' : 'Hidden'}</span>
                    {p.isFeatured && <span className={`${pill} border-accent text-accent`}>In carousel #{featured.findIndex((f) => f.id === p.id) + 1}</span>}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={busy || i === 0} onClick={() => void move(p.id, -1)} aria-label={`Move up: ${p.titleEn}`}>Move up</Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy || i === projects.length - 1} onClick={() => void move(p.id, 1)} aria-label={`Move down: ${p.titleEn}`}>Move down</Button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="carousel-title" className={SECTION} data-testid="carousel-panel">
        <h2 id="carousel-title" className="font-display text-lg font-bold">Carousel &quot;One project, up close&quot; ({featured.length} of {MAX_FEATURED_PROJECTS})</h2>
        <p className="text-xs text-text-muted">The projects shown one by one in the carousel, in this order. Only published projects can be added.</p>
        {featured.length === 0 ? <p role="status" className="text-sm text-text-muted">No project is in the carousel.</p> : (
          <ol className="space-y-2" aria-label="Carousel order">
            {featured.map((p, i) => (
              <li key={p.id} className="flex flex-col gap-2 border-t border-surface-border pt-2 sm:flex-row sm:items-center" data-testid="carousel-row">
                <span className="min-w-0 flex-1 break-words text-sm font-medium">{i + 1}. {p.titleEn}</span>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={busy || i === 0} onClick={() => void moveFeatured(p.id, -1)} aria-label={`Move up in carousel: ${p.titleEn}`}>Move up</Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy || i === featured.length - 1} onClick={() => void moveFeatured(p.id, 1)} aria-label={`Move down in carousel: ${p.titleEn}`}>Move down</Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void removeFeatured(p.id)} aria-label={`Remove from carousel: ${p.titleEn}`}>Remove</Button>
                </div>
              </li>
            ))}
          </ol>
        )}
        <div className="flex flex-col gap-2 border-t border-surface-border pt-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="carousel-add" className="mb-1 block text-sm font-medium">Add to carousel</label>
            <select id="carousel-add" className={FIELD_CLASS} value={pick} disabled={busy || featured.length >= MAX_FEATURED_PROJECTS} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose a published project</option>
              {candidates.map((p) => <option key={p.id} value={p.id}>{p.titleEn}</option>)}
            </select>
          </div>
          <Button type="button" disabled={busy || !pick || featured.length >= MAX_FEATURED_PROJECTS} onClick={() => void addFeatured()}>Add to carousel</Button>
        </div>
        {featured.length >= MAX_FEATURED_PROJECTS && <p className="text-xs text-text-muted">The carousel is full. Remove a project to add another.</p>}
      </section>
    </div>
  );
}

export function CompanyProfileProjectsView() {
  const { user } = useAuth();
  const held = new Set((user?.permissions ?? []).map((p) => p.toLowerCase()));
  return (
    <ConsoleShell activeItemId="profile-projects" title="Company profile projects">
      {held.has('content.manage') ? <Projects /> : <NoAccess permission="content.manage" />}
    </ConsoleShell>
  );
}
