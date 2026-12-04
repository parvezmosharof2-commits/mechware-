'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Input, Skeleton, Textarea } from '@mechware/ui';
import {
  IMAGE_ACCEPT, MAX_PROJECT_PHOTOS, MAX_PROJECT_VIDEO_BYTES, PROJECT_SECTORS, PROJECT_TECHS, PROJECT_TEXT_LIMITS, moveImage, projectToForm,
  validateProject, validateProjectPhoto, validateProjectVideo, validateProfileAlt, type CompanyProfileProject, type CompanyProfileProjectPhoto,
  type ProjectForm, type ProjectTextField
} from '@mechware/api-client';
import { useAuth } from '../lib/auth';
import { useResource } from '../lib/useResource';
import { ConsoleShell } from './ConsoleShell';
import { Modal, ModalFooter } from './Modal';
import { NoAccess } from './NoAccess';
import { FIELD_CLASS, PhotoPreview, SECTION, errorFields, projectError, projectsApi, useBlobUrl } from './CompanyProfileShared';

const FIELD_ORDER: ProjectTextField[] = ['title', 'summary', 'client', 'industry', 'technology', 'story', 'did'];
const LONG: ProjectTextField[] = ['summary', 'story', 'did'];

function Meta({ form, set, creating, errors, busy }: { form: ProjectForm; set: (f: ProjectForm) => void; creating: boolean; errors: Record<string, string>; busy: boolean }) {
  const err = (k: string) => errors[k];
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" disabled={busy}>
      <legend className="mb-2 font-display text-base font-bold">Details</legend>
      <Input label="Key (web address name)" value={form.key} disabled={!creating || busy} maxLength={40} error={err('key')}
        helperText={creating ? 'Small letters, numbers and dashes. It cannot be changed later.' : 'The key cannot be changed.'} onChange={(e) => set({ ...form, key: e.target.value })} />
      <Input label="Year (optional)" inputMode="numeric" value={form.year} maxLength={4} error={err('year')} onChange={(e) => set({ ...form, year: e.target.value })} />
      <div>
        <label htmlFor="project-tech" className="mb-1.5 block text-sm font-medium">Technology brand</label>
        <select id="project-tech" className={FIELD_CLASS} value={form.tech} onChange={(e) => set({ ...form, tech: e.target.value })}>
          {PROJECT_TECHS.map((t) => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
        </select>
        {err('tech') && <p role="alert" className="mt-1 text-sm text-fault">{err('tech')}</p>}
      </div>
      <div>
        <label htmlFor="project-sector" className="mb-1.5 block text-sm font-medium">Sector</label>
        <select id="project-sector" className={FIELD_CLASS} value={form.sector} onChange={(e) => set({ ...form, sector: e.target.value })}>
          <option value="">None</option>
          {PROJECT_SECTORS.map((t) => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
        </select>
        {err('sector') && <p role="alert" className="mt-1 text-sm text-fault">{err('sector')}</p>}
      </div>
      <label className="flex min-h-11 items-center gap-2 self-end text-sm">
        <input type="checkbox" className="h-5 w-5" checked={form.madeInBd} onChange={(e) => set({ ...form, madeInBd: e.target.checked })} /> Made in Bangladesh
      </label>
      <label className="flex min-h-11 items-center gap-2 self-end text-sm">
        <input type="checkbox" className="h-5 w-5" checked={form.isPublished} onChange={(e) => set({ ...form, isPublished: e.target.checked })} /> Published (visible on the website)
      </label>
    </fieldset>
  );
}

function TextFields({ form, set, errors, busy }: { form: ProjectForm; set: (f: ProjectForm) => void; errors: Record<string, string>; busy: boolean }) {
  return (
    <div className="space-y-4">
      {FIELD_ORDER.map((f) => {
        const rule = PROJECT_TEXT_LIMITS[f];
        const hint = f === 'story' ? 'What it is' : f === 'did' ? 'What we did' : rule.label;
        return (
          <div key={f} className="grid gap-3 md:grid-cols-2">
            {(['En', 'Bn'] as const).map((lang) => {
              const k = `${f}${lang}` as const;
              const props = {
                label: `${hint} (${lang === 'En' ? rule.required ? 'English, required' : 'English' : 'Bangla, optional'})`,
                value: form.texts[k], maxLength: rule.max, showCharCount: true, disabled: busy, error: errors[k],
                lang: lang === 'Bn' ? 'bn' : undefined,
                onChange: (e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => set({ ...form, texts: { ...form.texts, [k]: e.target.value } })
              };
              return LONG.includes(f) ? <Textarea key={k} rows={f === 'summary' ? 3 : 6} {...props} /> : <Input key={k} {...props} />;
            })}
          </div>
        );
      })}
    </div>
  );
}

function PhotoRow({ project, photo, index, count, busy, onChange, onMove, onDelete }: {
  project: CompanyProfileProject; photo: CompanyProfileProjectPhoto; index: number; count: number; busy: boolean;
  onChange: (en: string, bn: string) => Promise<boolean>; onMove: (step: -1 | 1) => void; onDelete: () => void;
}) {
  const [en, setEn] = React.useState(photo.captionEn);
  const [bn, setBn] = React.useState(photo.captionBn ?? '');
  const [problem, setProblem] = React.useState<string | null>(null);
  React.useEffect(() => { setEn(photo.captionEn); setBn(photo.captionBn ?? ''); }, [photo.captionEn, photo.captionBn]);
  const changed = en !== photo.captionEn || bn !== (photo.captionBn ?? '');
  const id = `cap-${photo.id}`;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = validateProfileAlt(en, bn)?.replace('Describe the photo in a few words', 'Write a short caption');
    setProblem(bad ?? null);
    if (!bad) await onChange(en, bn);
  };
  return (
    <li className="flex flex-col gap-3 border-t border-surface-border pt-3 sm:flex-row" data-testid="project-photo-row">
      <PhotoPreview projectId={project.id} photoId={photo.id} alt={photo.captionEn} className="h-24 w-36" />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium">Photo {index + 1}{index === 0 && <span className="ml-2 text-xs font-normal text-accent">Cover</span>}<span className="ml-2 text-xs font-normal text-text-muted">{photo.width} × {photo.height} px</span></p>
        <form onSubmit={save} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
          <div><label htmlFor={`${id}-en`} className="mb-1 block text-xs font-medium">Caption (English)</label>
            <Input id={`${id}-en`} value={en} maxLength={200} disabled={busy} onChange={(e) => { setEn(e.target.value); setProblem(null); }} aria-invalid={!!problem} /></div>
          <div><label htmlFor={`${id}-bn`} className="mb-1 block text-xs font-medium">Caption (Bangla, optional)</label>
            <Input id={`${id}-bn`} lang="bn" value={bn} maxLength={200} disabled={busy} onChange={(e) => { setBn(e.target.value); setProblem(null); }} /></div>
          <Button type="submit" size="sm" variant="outline" disabled={busy || !changed}>Save caption</Button>
          {problem && <p role="alert" className="text-sm font-medium text-fault sm:col-span-3">{problem}</p>}
        </form>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy || index === 0} onClick={() => onMove(-1)} aria-label={`Move up: photo ${index + 1}`}>Move up</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy || index === count - 1} onClick={() => onMove(1)} aria-label={`Move down: photo ${index + 1}`}>Move down</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onDelete} aria-label={`Remove photo ${index + 1}`}>Remove</Button>
        </div>
      </div>
    </li>
  );
}

function PhotosPanel({ project, onProject }: { project: CompanyProfileProject; onProject: (p: CompanyProfileProject) => void }) {
  const photos = [...project.photos].sort((a, b) => a.sortOrder - b.sortOrder);
  const [file, setFile] = React.useState<File | null>(null);
  const [capEn, setCapEn] = React.useState('');
  const [capBn, setCapBn] = React.useState('');
  const [progress, setProgress] = React.useState<number | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [asking, setAsking] = React.useState<CompanyProfileProjectPhoto | null>(null);
  const [deleteProblem, setDeleteProblem] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const uploading = progress !== null;
  const locked = busy || uploading;

  const run = async (action: () => Promise<CompanyProfileProject | void>, success: string): Promise<boolean> => {
    setBusy(true); setProblem(null); setDone(null);
    try {
      const next = await action();
      if (next) onProject(next); else onProject(await projectsApi.get(project.id));
      setDone(success);
      return true;
    } catch (err) { setProblem(projectError(err)); return false; }
    finally { setBusy(false); }
  };

  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone(null);
    if (!file) { setProblem('Choose a photo first.'); return; }
    const bad = validateProjectPhoto(file.name, file.size, capEn, capBn, photos.length);
    if (bad) { setProblem(bad); return; }
    setProblem(null); setProgress(0);
    try {
      onProject(await projectsApi.uploadPhoto(project.id, file, capEn, capBn, setProgress));
      setDone(`${file.name} was checked and added to the end of the photos.`);
      setFile(null); setCapEn(''); setCapBn('');
      if (input.current) input.current.value = '';
    } catch (err) { setProblem(projectError(err)); }
    finally { setProgress(null); }
  };

  const remove = async () => {
    if (!asking) return;
    setBusy(true); setDeleteProblem(null);
    try { await projectsApi.removePhoto(project.id, asking.id); setAsking(null); onProject(await projectsApi.get(project.id)); setDone('The photo was removed.'); }
    catch (err) { setDeleteProblem(projectError(err)); }
    finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="project-photos" className={SECTION} data-testid="project-photos-panel">
      <h2 id="project-photos" className="font-display text-lg font-bold">Photos ({photos.length} of {MAX_PROJECT_PHOTOS})</h2>
      <p className="text-xs text-text-muted">The first photo is the cover. JPG, PNG or WebP, up to 5 MB, up to {MAX_PROJECT_PHOTOS} photos. Every photo is checked for viruses and saved without its hidden camera data. Photo changes are saved at once; they do not wait for the Save button above.</p>
      {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid="project-photo-problem">{problem}</p>}
      {done && <p role="status" className="text-sm font-medium text-text-muted" data-testid="project-photo-done">{done}</p>}
      {photos.length === 0 ? <p role="status" className="text-sm text-text-muted">No photos yet.</p> : (
        <ol className="space-y-3" aria-label="Photos in the order visitors see them">
          {photos.map((ph, i) => (
            <PhotoRow key={ph.id} project={project} photo={ph} index={i} count={photos.length} busy={locked}
              onChange={(en, bn) => run(() => projectsApi.setCaption(project.id, ph.id, en, bn), 'The caption was saved.')}
              onMove={(step) => void run(() => projectsApi.reorderPhotos(project.id, moveImage(photos.map((p) => p.id), ph.id, step)), 'The order was saved.')}
              onDelete={() => { setDeleteProblem(null); setAsking(ph); }} />
          ))}
        </ol>
      )}
      <form onSubmit={upload} className="space-y-3 border-t border-surface-border pt-3" noValidate>
        <div>
          <label htmlFor="project-photo-file" className="mb-1 block text-sm font-medium">Add a photo</label>
          <input id="project-photo-file" ref={input} type="file" accept={IMAGE_ACCEPT} disabled={locked} className="block w-full text-sm" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setProblem(null); setDone(null); }} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="New photo caption (English, required)" value={capEn} maxLength={200} disabled={locked} onChange={(e) => { setCapEn(e.target.value); setProblem(null); }} />
          <Input label="New photo caption (Bangla, optional)" lang="bn" value={capBn} maxLength={200} disabled={locked} onChange={(e) => { setCapBn(e.target.value); setProblem(null); }} />
        </div>
        {uploading && <progress value={Math.round(progress * 100)} max={100} aria-label="Upload progress" className="h-2 w-full" />}
        <Button type="submit" isLoading={uploading} disabled={locked || photos.length >= MAX_PROJECT_PHOTOS}>{uploading ? `Uploading ${Math.round((progress ?? 0) * 100)}%` : 'Upload photo'}</Button>
      </form>
      <Modal open={!!asking} onOpenChange={(next) => { if (!next && !busy) setAsking(null); }} title="Remove this photo?" contentTestId="project-photo-delete-confirm"
        description={<>The photo is removed from this project. This cannot be undone; you can upload it again later.{deleteProblem && <span role="alert" className="mt-2 block font-medium text-fault">{deleteProblem}</span>}</>}>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={() => setAsking(null)} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={() => void remove()} isLoading={busy} disabled={busy}>Remove</Button>
        </ModalFooter>
      </Modal>
    </section>
  );
}

function VideoPreview({ project }: { project: CompanyProfileProject }) {
  const { src, failed } = useBlobUrl(() => projectsApi.videoBytes(project.id), 'video/mp4', `${project.id}/${project.video?.bytes}`);
  if (src) return <video src={src} controls muted loop playsInline className="max-h-64 w-full max-w-md rounded-md border border-surface-border bg-bg-muted" aria-label={`Video of ${project.titleEn}`} />;
  if (failed) return <p className="text-sm text-text-muted">The video preview is not available.</p>;
  return <div role="status" className="h-40 w-full max-w-md animate-pulse rounded-md bg-bg-muted"><span className="sr-only">Loading video</span></div>;
}

function VideoPanel({ project, onProject }: { project: CompanyProfileProject; onProject: (p: CompanyProfileProject) => void }) {
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState(false);
  const input = React.useRef<HTMLInputElement>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone(null);
    if (!file) { setProblem('Choose a video first.'); return; }
    const bad = validateProjectVideo(file.name, file.size);
    if (bad) { setProblem(bad); return; }
    setBusy(true); setProblem(null);
    try {
      onProject(await projectsApi.setVideo(project.id, file));
      setDone('The video was checked and saved.');
      setFile(null);
      if (input.current) input.current.value = '';
    } catch (err) { setProblem(projectError(err)); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setProblem(null);
    try { await projectsApi.removeVideo(project.id); onProject(await projectsApi.get(project.id)); setAsking(false); setDone('The video was removed.'); }
    catch (err) { setProblem(projectError(err)); setAsking(false); }
    finally { setBusy(false); }
  };
  return (
    <section aria-labelledby="project-video" className={SECTION} data-testid="project-video-panel">
      <h2 id="project-video" className="font-display text-lg font-bold">Video</h2>
      <p className="text-xs text-text-muted">One short muted loop, MP4 only, up to {MAX_PROJECT_VIDEO_BYTES / (1024 * 1024)} MB. It is saved at once; it does not wait for the Save button above.</p>
      {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid="project-video-problem">{problem}</p>}
      {done && <p role="status" className="text-sm font-medium text-text-muted">{done}</p>}
      {project.video ? (
        <div className="space-y-2">
          <VideoPreview project={project} />
          <p className="text-xs text-text-muted">{(project.video.bytes / (1024 * 1024)).toFixed(1)} MB</p>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setAsking(true)}>Remove video</Button>
        </div>
      ) : <p role="status" className="text-sm text-text-muted">No video.</p>}
      <form onSubmit={send} className="space-y-3 border-t border-surface-border pt-3" noValidate>
        <div>
          <label htmlFor="project-video-file" className="mb-1 block text-sm font-medium">{project.video ? 'Replace the video' : 'Add a video'}</label>
          <input id="project-video-file" ref={input} type="file" accept="video/mp4,.mp4" disabled={busy} className="block w-full text-sm" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setProblem(null); setDone(null); }} />
        </div>
        <Button type="submit" isLoading={busy} disabled={busy}>{project.video ? 'Replace video' : 'Upload video'}</Button>
      </form>
      <Modal open={asking} onOpenChange={(next) => { if (!next && !busy) setAsking(false); }} title="Remove the video?" contentTestId="project-video-delete-confirm"
        description="The project will show its photos only. This cannot be undone; you can upload the video again later.">
        <ModalFooter>
          <Button type="button" variant="outline" onClick={() => setAsking(false)} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={() => void remove()} isLoading={busy} disabled={busy}>Remove</Button>
        </ModalFooter>
      </Modal>
    </section>
  );
}

function Editor({ initial }: { initial: CompanyProfileProject | null }) {
  const router = useRouter();
  const creating = initial === null;
  const [project, setProject] = React.useState<CompanyProfileProject | null>(initial);
  const [form, setForm] = React.useState<ProjectForm>(() => projectToForm(initial));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [problem, setProblem] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const [deleteProblem, setDeleteProblem] = React.useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone(null);
    const { errors: bad, input } = validateProject(form, creating);
    setErrors(bad);
    if (!input) { setProblem('Fix the fields marked below, then save again.'); return; }
    setBusy(true); setProblem(null);
    try {
      if (creating) {
        const made = await projectsApi.create(input);
        router.replace(`/company-profile/projects/${encodeURIComponent(made.id)}`);
        return;
      }
      const next = await projectsApi.replace(project!.id, input);
      setProject(next); setForm(projectToForm(next));
      setDone('The project was saved.');
    } catch (err) {
      const fields = errorFields(err);
      setErrors(fields);
      setProblem(projectError(err));
    } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!project) return;
    setBusy(true); setDeleteProblem(null);
    try { await projectsApi.remove(project.id); router.replace('/company-profile/projects'); }
    catch (err) { setDeleteProblem(projectError(err)); setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <p><Link href="/company-profile/projects" className="text-sm text-accent underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-accent">Back to projects</Link></p>
      <form onSubmit={save} className={SECTION} noValidate data-testid="project-form" aria-label={creating ? 'New project' : 'Edit project'}>
        <h2 className="font-display text-lg font-bold">{creating ? 'New project' : form.texts.titleEn || 'Project'}</h2>
        <Meta form={form} set={setForm} creating={creating} errors={errors} busy={busy} />
        <TextFields form={form} set={setForm} errors={errors} busy={busy} />
        {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid="project-problem">{problem}</p>}
        {done && <p role="status" className="text-sm font-medium text-text-muted" data-testid="project-done">{done}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" isLoading={busy} disabled={busy}>{creating ? 'Create project' : 'Save'}</Button>
          {creating && <p className="self-center text-xs text-text-muted">You can add photos and a video after the project is created.</p>}
        </div>
      </form>
      {project && <PhotosPanel project={project} onProject={setProject} />}
      {project && <VideoPanel project={project} onProject={setProject} />}
      {project && (
        <section className={SECTION} aria-labelledby="project-delete">
          <h2 id="project-delete" className="font-display text-lg font-bold">Delete project</h2>
          <p className="text-xs text-text-muted">Removes the project with its photos and video. To hide it for a while, untick &quot;Published&quot; instead.</p>
          <Button type="button" variant="outline" disabled={busy} onClick={() => { setDeleteProblem(null); setAsking(true); }}>Delete project</Button>
          <Modal open={asking} onOpenChange={(next) => { if (!next && !busy) setAsking(false); }} title="Delete this project?" contentTestId="project-delete-confirm"
            description={<>{project.titleEn} and all its photos and its video will be deleted. This cannot be undone.{deleteProblem && <span role="alert" className="mt-2 block font-medium text-fault">{deleteProblem}</span>}</>}>
            <ModalFooter>
              <Button type="button" variant="outline" onClick={() => setAsking(false)} disabled={busy}>Cancel</Button>
              <Button type="button" onClick={() => void remove()} isLoading={busy} disabled={busy}>Delete</Button>
            </ModalFooter>
          </Modal>
        </section>
      )}
    </div>
  );
}

function Loader({ id }: { id: string }) {
  const res = useResource(() => projectsApi.get(id), `company-profile-project-${id}`);
  if (res.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-medium text-fault">
        <span>{projectError(res.error)}</span>
        <Button type="button" variant="outline" size="sm" onClick={res.reload}>Try again</Button>
      </div>
    );
  }
  if (!res.data) return <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-48 w-full" /></div>;
  return <Editor key={res.data.id} initial={res.data} />;
}

export function CompanyProfileProjectEditView({ id }: { id: string | null }) {
  const { user } = useAuth();
  const held = new Set((user?.permissions ?? []).map((p) => p.toLowerCase()));
  return (
    <ConsoleShell activeItemId="profile-projects" title={id ? 'Edit project' : 'New project'}>
      {!held.has('content.manage') ? <NoAccess permission="content.manage" /> : id ? <Loader id={id} /> : <Editor initial={null} />}
    </ConsoleShell>
  );
}
