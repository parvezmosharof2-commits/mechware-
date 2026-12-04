'use client';

import * as React from 'react';
import { Button, Input, Skeleton, Textarea } from '@mechware/ui';
import {
  HERO_TEXT_ROWS, HERO_VIDEO_LIMITS, IMAGE_ACCEPT, formatMb, heroToForm, validateHeroPoster, validateHeroTexts, validateHeroVideo,
  type CompanyProfileHero, type HeroMediaSlot, type HeroTextsForm, type HeroVideoSlot
} from '@mechware/api-client';
import { API_BASE_URL } from '../lib/api';
import { HERO_DEFAULTS } from '../lib/heroDefaults';
import { formatDuration, grabVideoFrame, probeVideo, type VideoInfo } from '../lib/heroVideo';
import { useAuth } from '../lib/auth';
import { useResource } from '../lib/useResource';
import { ConsoleShell } from './ConsoleShell';
import { Modal, ModalFooter } from './Modal';
import { NoAccess } from './NoAccess';
import { SECTION, errorFields, heroApi, heroError } from './CompanyProfileShared';

const SOON = 'Changes show on the website within about a minute.';
const BTN = 'min-h-11';
const FILE_INPUT = 'block min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-md file:border file:border-surface-border-strong file:bg-bg-muted file:px-4 file:text-sm';
const absolute = (path: string) => `${API_BASE_URL.replace(/\/+$/, '')}${path}`;

type Slot = 'poster' | 'video' | 'video-mobile';

/* ------------------------------ Texts ------------------------------ */

function TextsSection({ hero, onHero }: { hero: CompanyProfileHero; onHero: (h: CompanyProfileHero) => void }) {
  const [form, setForm] = React.useState<HeroTextsForm>(() => heroToForm(hero));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [problem, setProblem] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  // The counter inside Input only follows typing, so a reset remounts the row's inputs.
  const [resets, setResets] = React.useState<Record<string, number>>({});

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone(null);
    const { errors: bad, input } = validateHeroTexts(form);
    setErrors(bad);
    if (!input) { setProblem('Fix the fields marked below, then save again.'); return; }
    setBusy(true); setProblem(null);
    try {
      const next = await heroApi.setTexts(input);
      onHero(next);
      setForm(heroToForm(next));
      setDone(`The texts were saved. ${SOON}`);
    } catch (err) {
      setErrors(errorFields(err));
      setProblem(heroError(err));
    } finally { setBusy(false); }
  };

  const reset = (row: string) => {
    setForm((f) => ({ ...f, [`${row}En`]: '', [`${row}Bn`]: '' }));
    setErrors((er) => ({ ...er, [`${row}En`]: '', [`${row}Bn`]: '' }));
    setResets((r) => ({ ...r, [row]: (r[row] ?? 0) + 1 }));
    setDone(null);
  };

  return (
    <form onSubmit={save} noValidate className={SECTION} aria-labelledby="hero-texts-title" data-testid="hero-texts-form">
      <h2 id="hero-texts-title" className="font-display text-lg font-bold">Texts</h2>
      <p className="text-xs text-text-muted">Leave a box empty to keep the website&apos;s built-in text for that language. {SOON}</p>
      <div className="space-y-6">
        {HERO_TEXT_ROWS.map(({ row, label, max, long }) => (
          <div key={row} className="space-y-2 border-t border-surface-border pt-4 first:border-t-0 first:pt-0" data-testid={`hero-text-row-${row}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">{label}</h3>
              <Button type="button" size="md" variant="outline" className={BTN} disabled={busy} onClick={() => reset(row)} aria-label={`Reset to built-in text: ${label}`} data-testid={`hero-text-reset-${row}`}>
                Reset to built-in text
              </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {(['En', 'Bn'] as const).map((lang) => {
                const k = `${row}${lang}` as const;
                const builtIn = HERO_DEFAULTS[lang === 'En' ? 'en' : 'bn'][row];
                const props = {
                  label: `${label} (${lang === 'En' ? 'English' : 'Bangla'})`,
                  value: form[k], maxLength: max, showCharCount: true, disabled: busy, error: errors[k] || undefined,
                  placeholder: builtIn, lang: lang === 'Bn' ? 'bn' : undefined,
                  helperText: `Leave empty to keep: ${builtIn}`,
                  'data-testid': `hero-text-${row}-${lang.toLowerCase()}`,
                  onChange: (ev: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => { setForm((f) => ({ ...f, [k]: ev.target.value })); setDone(null); }
                };
                const key = `${k}-${resets[row] ?? 0}`;
                return long ? <Textarea key={key} {...props} rows={5} /> : <Input key={key} {...props} />;
              })}
            </div>
          </div>
        ))}
      </div>
      {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid="hero-texts-problem">{problem}</p>}
      {done && <p role="status" className="text-sm font-medium text-text-muted" data-testid="hero-texts-done">{done}</p>}
      <Button type="submit" className={BTN} isLoading={busy} disabled={busy} data-testid="hero-texts-save">Save texts</Button>
    </form>
  );
}

/* ------------------------------ Media slots ------------------------------ */

interface SlotProps {
  slot: Slot;
  kind: 'image' | 'video';
  title: string;
  help: string;
  limitMb: number;
  data: HeroMediaSlot;
  validate: (name: string, size: number) => string | null;
  upload: (file: File, onProgress: (f: number) => void) => Promise<CompanyProfileHero>;
  remove: () => Promise<CompanyProfileHero>;
  onHero: (h: CompanyProfileHero) => void;
  /** video slots only: make the poster from a frame of the chosen file */
  onUseFrame?: (frame: File) => Promise<void>;
  headingLevel: 2 | 3;
}

const CANNOT_PLAY = 'This video cannot be played in browsers. Export it as MP4 (H.264).';

function MediaSlotPanel(p: SlotProps) {
  const id = `hero-${p.slot}`;
  const [file, setFile] = React.useState<File | null>(null);
  const [info, setInfo] = React.useState<VideoInfo | null>(null);
  const [checking, setChecking] = React.useState(false);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState(false);
  const [deleteProblem, setDeleteProblem] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const pick = React.useRef(0);
  const uploading = progress !== null;
  const locked = busy || uploading || checking;
  const isVideo = p.kind === 'video';
  const Heading = p.headingLevel === 2 ? 'h2' : 'h3';

  const choose = async (f: File | null) => {
    const token = ++pick.current;
    setFile(null); setInfo(null); setProblem(null); setDone(null);
    if (!f) return;
    const bad = p.validate(f.name, f.size);
    if (bad) { setProblem(bad); if (input.current) input.current.value = ''; return; }
    if (isVideo) {
      setChecking(true);
      try {
        const found = await probeVideo(f);
        if (token !== pick.current) return;
        setInfo(found);
      } catch {
        if (token !== pick.current) return;
        setProblem(CANNOT_PLAY);
        if (input.current) input.current.value = '';
        return;
      } finally { if (token === pick.current) setChecking(false); }
    }
    setFile(f);
  };

  const clearInput = () => { setFile(null); setInfo(null); if (input.current) input.current.value = ''; };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone(null);
    if (!file) { setProblem(isVideo ? 'Choose a video first.' : 'Choose a picture first.'); return; }
    setProblem(null); setProgress(0);
    try {
      p.onHero(await p.upload(file, setProgress));
      setDone(`${file.name} was checked and saved. ${SOON}`);
      clearInput();
    } catch (err) { setProblem(heroError(err, p.limitMb)); }
    finally { setProgress(null); }
  };

  const frame = async () => {
    if (!file || !p.onUseFrame) return;
    setBusy(true); setProblem(null); setDone(null);
    try {
      await p.onUseFrame(await grabVideoFrame(file));
      setDone(`The background picture was made from a frame of this video. ${SOON}`);
    } catch (err) {
      setProblem(err instanceof Error && ['timeout', 'seek failed', 'no canvas', 'no picture', 'cannot decode'].includes(err.message) ? 'A picture could not be made from this video.' : heroError(err, 5));
    } finally { setBusy(false); }
  };

  const doRemove = async () => {
    setBusy(true); setDeleteProblem(null);
    try { p.onHero(await p.remove()); setAsking(false); setDone('It was removed. The website uses its built-in one again.'); }
    catch (err) { setDeleteProblem(heroError(err)); }
    finally { setBusy(false); }
  };

  const url = p.data.hasFile && p.data.url ? absolute(p.data.url) : null;
  return (
    <div className="space-y-3" data-testid={`${id}-slot`}>
      <Heading id={`${id}-title`} className={p.headingLevel === 2 ? 'font-display text-lg font-bold' : 'text-sm font-bold'}>{p.title}</Heading>
      <p className="text-xs text-text-muted">{p.help}</p>
      {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid={`${id}-problem`}>{problem}</p>}
      {done && <p role="status" className="text-sm font-medium text-text-muted" data-testid={`${id}-done`}>{done}</p>}
      {url ? (
        <div className="space-y-2">
          {isVideo
            ? <video key={url} src={url} muted controls playsInline preload="metadata" aria-label={`Current ${p.title.toLowerCase()}`} data-testid={`${id}-preview`} className="max-h-64 w-full max-w-md rounded-md border border-surface-border bg-bg-muted" />
            // eslint-disable-next-line @next/next/no-img-element -- a public API picture; next/image would need its host allow-listed
            : <img key={url} src={url} alt="Current background picture" data-testid={`${id}-preview`} className="max-h-64 w-full max-w-md rounded-md border border-surface-border bg-bg-muted object-cover" />}
          <p className="text-xs text-text-muted" data-testid={`${id}-size`}>Saved file: {formatMb(p.data.bytes)}</p>
          <Button type="button" variant="outline" className={BTN} disabled={locked} onClick={() => { setDeleteProblem(null); setAsking(true); }} data-testid={`${id}-remove`}>
            {isVideo ? 'Remove video' : 'Remove picture'}
          </Button>
        </div>
      ) : <p role="status" className="text-sm text-text-muted" data-testid={`${id}-empty`}>Nothing uploaded. The website uses its built-in {isVideo ? 'video' : 'picture'}.</p>}

      <form onSubmit={send} className="space-y-3 border-t border-surface-border pt-3" noValidate>
        <div>
          <label htmlFor={`${id}-file`} className="mb-1 block text-sm font-medium">{url ? (isVideo ? 'Replace the video' : 'Replace the picture') : (isVideo ? 'Add a video' : 'Add a picture')} (up to {p.limitMb} MB)</label>
          <input id={`${id}-file`} ref={input} type="file" accept={isVideo ? 'video/mp4,.mp4' : IMAGE_ACCEPT} disabled={locked} className={FILE_INPUT}
            data-testid={`${id}-file`} onChange={(e) => void choose(e.target.files?.[0] ?? null)} />
        </div>
        {checking && <p role="status" className="text-sm text-text-muted">Checking that this video can be played</p>}
        {file && (
          <p className="text-sm" data-testid={`${id}-info`}>
            {file.name}, {formatMb(file.size)}{info && <>, {info.width} × {info.height} px, {formatDuration(info.duration)}</>}
          </p>
        )}
        {uploading && <progress value={Math.round(progress * 100)} max={100} aria-label={`Upload progress: ${p.title}`} className="h-2 w-full" data-testid={`${id}-progress`} />}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className={BTN} isLoading={uploading} disabled={locked || !file} data-testid={`${id}-upload`}>
            {uploading ? `Uploading ${Math.round((progress ?? 0) * 100)}%` : isVideo ? 'Upload video' : 'Upload picture'}
          </Button>
          {p.onUseFrame && file && info && (
            <Button type="button" variant="outline" className={BTN} disabled={locked} isLoading={busy} onClick={() => void frame()} data-testid={`${id}-use-frame`}>
              Use a frame from this video as the background picture
            </Button>
          )}
        </div>
      </form>

      <Modal open={asking} onOpenChange={(next) => { if (!next && !busy) setAsking(false); }} title={isVideo ? 'Remove this video?' : 'Remove this picture?'} contentTestId={`${id}-delete-confirm`}
        description={<>The website goes back to its built-in {isVideo ? 'video' : 'picture'}. You can upload it again later.{deleteProblem && <span role="alert" className="mt-2 block font-medium text-fault">{deleteProblem}</span>}</>}>
        <ModalFooter>
          <Button type="button" variant="outline" className={BTN} onClick={() => setAsking(false)} disabled={busy}>Cancel</Button>
          <Button type="button" className={BTN} onClick={() => void doRemove()} isLoading={busy} disabled={busy}>Remove</Button>
        </ModalFooter>
      </Modal>
    </div>
  );
}

/* ------------------------------ Page ------------------------------ */

function Editor({ initial }: { initial: CompanyProfileHero }) {
  const [hero, setHero] = React.useState(initial);
  const video = (slot: HeroVideoSlot, title: string, help: string, data: HeroMediaSlot, upload: SlotProps['upload'], remove: SlotProps['remove'], frame?: SlotProps['onUseFrame']) => (
    <MediaSlotPanel slot={slot === 'video' ? 'video' : 'video-mobile'} kind="video" title={title} help={help} limitMb={HERO_VIDEO_LIMITS[slot] / (1024 * 1024)} data={data}
      validate={(n, s) => validateHeroVideo(n, s, slot)} upload={upload} remove={remove} onHero={setHero} onUseFrame={frame} headingLevel={3} />
  );
  return (
    <div className="space-y-6">
      <p className="text-sm text-text-muted" data-testid="hero-note">{SOON} Texts are saved with the Save button. Pictures and videos are saved as soon as you upload or remove them.</p>
      <TextsSection hero={hero} onHero={setHero} />

      <section aria-labelledby="hero-poster-title" className={SECTION} data-testid="hero-poster-section">
        <MediaSlotPanel slot="poster" kind="image" title="Background picture" limitMb={5} data={hero.poster} headingLevel={2} onHero={setHero}
          help="A wide 16:9 picture, at least 1600 px wide (JPG, PNG or WebP, up to 5 MB). It is shown while the video loads and to visitors who turn motion off."
          validate={validateHeroPoster} upload={(f, on) => heroApi.setPoster(f, on)} remove={() => heroApi.removePoster()} />
      </section>

      <section aria-labelledby="hero-videos-title" className={SECTION} data-testid="hero-video-section">
        <h2 id="hero-videos-title" className="font-display text-lg font-bold">Background video</h2>
        <p className="text-xs text-text-muted">MP4 (H.264), no sound needed. It plays muted and looped behind the headline. Without an uploaded video the website keeps its built-in video. Uploading your own video also turns off the little shot labels that go with the built-in video.</p>
        <div className="grid gap-6 lg:grid-cols-2">
          {video('video', 'Computer and tablet', 'Wide video, up to 25 MB. Also used on phones when no phone video is uploaded.', hero.video,
            (f, on) => heroApi.setVideo(f, on), () => heroApi.removeVideo(), async (frameFile) => setHero(await heroApi.setPoster(frameFile)))}
          {video('videoMobile', 'Phone (optional)', 'A video made for narrow screens, up to 10 MB. It only works together with the computer and tablet video.', hero.videoMobile,
            (f, on) => heroApi.setVideoMobile(f, on), () => heroApi.removeVideoMobile())}
        </div>
      </section>
    </div>
  );
}

function Loader() {
  const res = useResource(() => heroApi.get(), 'company-profile-hero');
  if (res.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-medium text-fault">
        <span>{heroError(res.error)}</span>
        <Button type="button" variant="outline" className={BTN} onClick={res.reload}>Try again</Button>
      </div>
    );
  }
  if (!res.data) return <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-48 w-full" /></div>;
  return <Editor initial={res.data} />;
}

export function CompanyProfileHeroView() {
  const { user } = useAuth();
  const held = new Set((user?.permissions ?? []).map((p) => p.toLowerCase()));
  return (
    <ConsoleShell activeItemId="profile-hero" title="Company profile hero">
      {!held.has('content.manage') ? <NoAccess permission="content.manage" /> : <Loader />}
    </ConsoleShell>
  );
}
