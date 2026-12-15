import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import {
  ArrowRight,
  BellRing,
  BrickWall,
  CalendarCheck,
  Cpu,
  Droplets,
  Factory,
  Fan,
  FileText,
  FlaskConical,
  Gauge,
  Headset,
  History,
  Layers,
  MonitorDot,
  Network,
  Package,
  PiggyBank,
  Pill,
  Quote,
  RefreshCw,
  Shirt,
  SlidersHorizontal,
  Snowflake,
  Sun,
  Target,
  UtensilsCrossed,
  Workflow,
  Wrench,
  Zap,
  Anvil,
  Cylinder,
  GraduationCap,
  type LucideIcon
} from 'lucide-react';
import { CaseCards } from '../../../components/company-profile/CaseCards';
import { FeaturedProject } from '../../../components/company-profile/FeaturedProject';
import { CaseTimeline } from '../../../components/company-profile/CaseTimeline';
import { SolarScadaFrame } from '../../../components/company-profile/SolarScadaFrame';
import { HeroMedia } from '../../../components/company-profile/HeroMedia';
import { REEL_TAGS } from '../../../lib/hero-reel';
import { MarqueeGroup } from '../../../components/company-profile/MarqueeGroup';
import { PhotoGallery } from '../../../components/company-profile/PhotoGallery';
import { ProductionLine } from '../../../components/company-profile/ProductionLine';
import { PhotoRibbon, TextRibbon } from '../../../components/company-profile/Ribbons';
import { CountUp, ProjectFilter, RevealOnScroll } from '../../../components/company-profile/motion';
import styles from '../../../components/company-profile/company-profile.module.css';
import { ContactLines } from '../../../components/layout/ContactLines';
import { COMPANIES, contactEnv, contactLines, countByTech, formatCount, type ProjectTech } from '../../../lib/company-profile';
import { FEATURED_KEYS, buildTimeline } from '../../../lib/company-profile-cases';
import { clientInitials, clientLogo } from '../../../lib/company-profile-logos';
import { scadaDemoEmbed as scadaDemoEmbedOn, scadaDemoOrigin } from '@mechware/config/security-headers';
import {
  casesFromApi,
  featuredFromApi,
  mergeHeroMedia,
  mergeHeroTexts,
  featuredPhotos,
  parseClients,
  pickFeatured,
  sectorCounts,
  staticCases,
  type CaseView,
  type StaticCaseText
} from '../../../lib/company-profile-cms';
import {
  PHOTO_H,
  PHOTO_W,
  PHOTOS,
  RIBBON_PHOTOS,
  mergeRibbon,
  SERVICE_PHOTO_IDS,
  photoSrc,
  photosInGroup,
  ribbonRows,
  type PhotoGroup
} from '../../../lib/company-profile-media';
import { PUBLIC_API_BASE_URL, companyProfileClients, companyProfileHero, companyProfilePhotos, companyProfileProjects } from '../../../lib/storefront-server';
import { jsonLdString } from '../../../lib/json-ld';
import { absoluteUrl } from '../../../lib/site-url';

type Item = { title: string; body: string };
type Stat = { value: number; suffix: string; label: string; body: string };
type Project = { title: string; summary: string; client: string; industry: string; technology: string; techKey: ProjectTech; madeInBd: boolean };
type Stage = { tag: string; title: string; body: string };
type Platform = { name: string; detail: string };

const SERVICE_ICONS: LucideIcon[] = [Cpu, Gauge, Snowflake, MonitorDot, Wrench, Factory];
const INDUSTRY_ICONS: LucideIcon[] = [Factory, Shirt, UtensilsCrossed, Package, Pill, FlaskConical, Cylinder, Anvil, BrickWall, Zap, Droplets, Fan];
const WHY_ICONS: LucideIcon[] = [Target, Workflow, Layers, History, Network, Headset];
const LIFECYCLE_ICONS: LucideIcon[] = [CalendarCheck, RefreshCw, GraduationCap, Wrench, SlidersHorizontal, FileText];
const TECH_LABEL: Record<Exclude<ProjectTech, 'other'>, string> = {
  siemens: 'Siemens',
  mitsubishi: 'Mitsubishi',
  delta: 'Delta',
  yaskawa: 'Yaskawa',
  omron: 'Omron',
  schneider: 'Schneider'
};

const vars = (i: number) => ({ '--i': i }) as React.CSSProperties;

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations('CompanyProfile'), getLocale()]);
  const path = locale === 'bn' ? '/bn/company-profile' : '/company-profile';
  return {
    title: t('metaTitle'),
    description: t('metaDescription'),
    alternates: { canonical: path, languages: { en: '/company-profile', bn: '/bn/company-profile', 'x-default': '/company-profile' } },
    openGraph: {
      type: 'website',
      siteName: 'MECHWARE',
      title: t('metaTitle'),
      description: t('metaDescription'),
      url: path,
      locale: locale === 'bn' ? 'bn_BD' : 'en_US'
    }
  };
}

function SectionHead({ id, eyebrow, title, intro, center = false }: { id: string; eyebrow: string; title: React.ReactNode; intro?: string; center?: boolean }) {
  return (
    <div data-reveal className={center ? 'mx-auto max-w-3xl text-center' : 'max-w-3xl'}>
      <p className="text-sm font-bold uppercase tracking-[0.14em] text-accent">{eyebrow}</p>
      <h2 id={id} className="mt-2 font-display text-2xl font-extrabold tracking-tight text-text md:text-4xl">{title}</h2>
      {intro && <p className="mt-3 text-base leading-relaxed text-text-muted md:text-lg">{intro}</p>}
    </div>
  );
}

export default async function CompanyProfilePage() {
  const [t, locale, rawProjects, rawClients, rawHero] = await Promise.all([getTranslations('CompanyProfile'), getLocale(), companyProfileProjects(), companyProfileClients(), companyProfileHero()]);
  const loc = locale === 'bn' ? 'bn' : 'en';
  const heroText = mergeHeroTexts(rawHero, loc, { eyebrow: t('hero.eyebrow'), tagline: t('hero.tagline'), lead: t('hero.lead'), ctaProjects: t('hero.ctaProjects'), ctaContact: t('hero.ctaContact') });
  const heroMedia = mergeHeroMedia(rawHero, PUBLIC_API_BASE_URL, {
    poster: '/company-profile/video/hero-reel-poster.webp',
    mp4: '/company-profile/video/hero-reel.mp4',
    webm: '/company-profile/video/hero-reel.webm',
    narrow: { mp4: '/company-profile/video/hero-reel-m.mp4', webm: '/company-profile/video/hero-reel-m.webm' }
  });
  const prefix = loc === 'bn' ? '/bn' : '';
  // The live SCADA demo (view only, simulated data): shown only when SCADA_DEMO_URL passes the same check that puts its
  // origin into the page's frame-src, so the button never points at a frame the browser would block.
  const scadaDemoUrl = scadaDemoOrigin(process.env.SCADA_DEMO_URL, process.env.NODE_ENV !== 'production') ? process.env.SCADA_DEMO_URL!.trim() : null;
  // Inside the box once the SCADA demo runs in website mode (SCADA_DEMO_EMBED=1); otherwise a new tab.
  const scadaDemoEmbed = scadaDemoEmbedOn();

  // Staff-managed client names win when the API returns any; otherwise the built-in list.
  const apiClients = parseClients(rawClients);
  const companies = apiClients.length > 0 ? apiClients : COMPANIES;
  // "Clients served" follows the company grid when that list is longer than the PowerPoint figure.
  const stats = (t.raw('numbers.items') as Stat[]).map((s, i) => (i === 1 && companies.length > s.value ? { ...s, value: companies.length, suffix: '' } : s));
  const services = t.raw('about.services') as Item[];
  const steps = t.raw('process.steps') as Item[];
  const platforms = t.raw('tech.platforms') as Platform[];
  const stack = t.raw('tech.stack') as string[];
  const industries = t.raw('industries.items') as string[];
  const projects = t.raw('projects.items') as Project[];
  const why = t.raw('why.items') as Item[];
  const lifecycle = t.raw('lifecycle.items') as Item[];
  const stages = t.raw('roadmap.stages') as Stage[];
  const alts = t.raw('media.alt') as Record<string, string>;
  const [rowOne, rowTwo] = ribbonRows(mergeRibbon(await companyProfilePhotos(), RIBBON_PHOTOS, loc, alts, PUBLIC_API_BASE_URL));
  const groups: (PhotoGroup | 'all')[] = ['all', 'scada', 'machines', 'lines', 'hmi'];
  const galleryLabels = {
    filterLabel: t('media.gallery.filterLabel'),
    chips: groups.map((g) => ({ key: g, label: t(`media.gallery.${g}`), count: formatCount(photosInGroup(g).length, loc) })),
    showing: Object.fromEntries(groups.map((g) => [g, t('media.gallery.showing', { count: photosInGroup(g).length })])),
    open: t.raw('media.gallery.open') as string,
    lightbox: {
      dialog: t('media.gallery.dialog'),
      close: t('media.gallery.close'),
      prev: t('media.gallery.prev'),
      next: t('media.gallery.next'),
      counter: t.raw('media.gallery.counter') as string
    },
    more: { showAll: t.raw('media.gallery.showAll') as string, showFewer: t('media.gallery.showFewer') }
  };
  const platformItems = [...platforms.map((p) => ({ name: p.name, strong: true })), ...stack.map((name) => ({ name }))];

  const caseText = t.raw('cases.items') as Record<string, StaticCaseText>;
  // Staff-managed projects win when the API returns any; otherwise the built-in cases (exactly as before).
  const apiCases = casesFromApi(rawProjects, loc, PUBLIC_API_BASE_URL);
  const fromApi = apiCases.length > 0;
  const cases: CaseView[] = fromApi ? apiCases : staticCases(projects, caseText, alts, loc);
  const featuredKeys = fromApi ? featuredFromApi(rawProjects) : FEATURED_KEYS;
  const caseNames = Object.fromEntries(cases.map((c) => [c.key, c.title]));
  const timeline = buildTimeline(cases.map((c) => ({ key: c.key, year: c.yearNum })));
  const techCounts = countByTech(cases.map((c) => ({ techKey: c.tech })));
  const techLabel = (k: ProjectTech) => (k === 'other' ? t('projects.other') : TECH_LABEL[k]);
  const chips = [
    { key: 'all', label: t('projects.all'), count: formatCount(cases.length, loc) },
    ...techCounts.map((c) => ({ key: c.key, label: techLabel(c.key), count: formatCount(c.count, loc) }))
  ];
  const sectorChips = [
    { key: 'all', label: t('projects.all'), count: formatCount(cases.length, loc) },
    ...sectorCounts(cases).map((c) => ({ key: c.key, label: t(`projects.sectors.${c.key}`), count: formatCount(c.count, loc) }))
  ];
  // The count text for every technology x industry combination ("all" included).
  const showing: Record<string, string> = {};
  for (const tech of chips.map((c) => c.key)) {
    for (const sector of sectorChips.map((c) => c.key)) {
      const n = cases.filter((c) => (tech === 'all' || c.tech === tech) && (sector === 'all' || c.sector === sector)).length;
      showing[`${tech}|${sector}`] = t('projects.showing', { count: n });
    }
  }
  const featuredItems = pickFeatured(cases, featuredKeys);
  const featuredLabels = {
    region: t('featured.region'),
    hint: t('featured.hint'),
    prev: t('featured.prev'),
    next: t('featured.next'),
    counters: featuredItems.map((_, i) => t('featured.counter', { n: formatCount(i + 1, loc), total: formatCount(featuredItems.length, loc) })),
    playClip: t('featured.playClip'),
    pauseClip: t('featured.pauseClip'),
    showPhoto: t.raw('featured.showPhoto') as string,
    photos: t('featured.photos'),
    viewCase: t('featured.viewCase'),
    whatWeDid: t('featured.whatWeDid'),
    madeInBd: t('projects.madeInBd'),
    client: t('projects.client'),
    industry: t('projects.industry'),
    technology: t('projects.technology'),
    year: t('projects.year')
  };
  const caseCardLabels = {
    madeInBd: t('projects.madeInBd'),
    video: t('projects.video'),
    client: t('projects.client'),
    industry: t('projects.industry'),
    technology: t('projects.technology'),
    open: t.raw('projects.open') as string
  };
  const dialogLabels = {
    label: t('cases.dialog.label'),
    close: t('cases.dialog.close'),
    prev: t('cases.dialog.prev'),
    next: t('cases.dialog.next'),
    counter: t.raw('cases.dialog.counter') as string,
    whatItIs: t('cases.dialog.whatItIs'),
    whatWeDid: t('cases.dialog.whatWeDid'),
    photos: t('cases.dialog.photos'),
    showPhoto: t.raw('cases.dialog.showPhoto') as string,
    video: t('cases.dialog.video'),
    pause: t('cases.dialog.pause'),
    play: t('cases.dialog.play'),
    year: t.raw('cases.dialog.year') as string,
    madeInBd: t('projects.madeInBd'),
    client: t('projects.client'),
    industry: t('projects.industry'),
    technology: t('projects.technology')
  };

  const contact = contactLines(contactEnv(), loc);
  const contactLabels = { phone: t('contact.phone'), email: t('contact.email'), address: t('contact.address'), linkedin: t('contact.linkedin') };

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'MECHWARE',
    url: absoluteUrl('/'),
    logo: absoluteUrl('/brand/mechware-logo.svg'),
    foundingDate: '2024',
    slogan: heroText.tagline,
    description: t('metaDescription'),
    areaServed: 'BD',
    address: { '@type': 'PostalAddress', addressLocality: 'Dhaka', addressCountry: 'BD' }
  };

  const btnPrimary =
    'inline-flex min-h-12 items-center justify-center gap-2 rounded-md bg-accent px-6 font-semibold text-accent-fg shadow-md transition-colors duration-base hover:bg-accent-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
  const btnGhost =
    'inline-flex min-h-12 items-center justify-center gap-2 rounded-md border border-white/50 px-6 font-semibold text-white transition-colors duration-base hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  return (
    <main id="main" className={styles.root}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
      <RevealOnScroll rootId="main" />

      {/* 1. Hero */}
      <section aria-labelledby="cp-hero" data-surface="dark" className={styles.hero}>
        <HeroMedia poster={heroMedia.poster} mp4={heroMedia.mp4} webm={heroMedia.webm} narrow={heroMedia.narrow} tags={heroMedia.builtInReel ? REEL_TAGS : undefined} />
        <div aria-hidden className={styles.heroShade} />
        <div aria-hidden className={styles.heroGrid} />
        <div aria-hidden className={styles.heroGlow} />
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-14 md:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,32rem)] lg:gap-12 xl:grid-cols-[minmax(0,1fr)_minmax(0,36rem)]">
          <div>
            <p className={`${styles.enter} text-sm font-semibold uppercase tracking-[0.14em] text-mw-teal-light`} style={vars(0)}>{heroText.eyebrow}</p>
            <h1 id="cp-hero" className={`${styles.enter} mt-4 font-display text-4xl font-extrabold tracking-tight md:text-6xl`} style={vars(1)}>
              MECHWARE
              <span className="mt-2 block text-2xl font-bold text-mw-peach md:text-4xl">{heroText.tagline}</span>
            </h1>
            <p className={`${styles.enter} mt-5 max-w-xl text-base leading-relaxed text-white/85 md:text-lg`} style={vars(2)}>{heroText.lead}</p>
            <div className={`${styles.enter} mt-8 flex flex-col gap-3 min-[420px]:flex-row`} style={vars(3)}>
              <a href="#projects" className={btnPrimary}>
                {heroText.ctaProjects}
                <ArrowRight aria-hidden className="h-4 w-4" />
              </a>
              <a href="#contact" className={btnGhost}>{heroText.ctaContact}</a>
            </div>
          </div>
          <div className={`${styles.enter} mx-auto w-full max-w-xl lg:mx-0 lg:max-w-none lg:justify-self-end`} style={vars(4)}>
            <ProductionLine
              labels={{
                title: t('hero.line.title'),
                desc: t('hero.line.desc'),
                stations: {
                  sensor: t('hero.line.stations.sensor'),
                  plc: t('hero.line.stations.plc'),
                  robot: t('hero.line.stations.robot'),
                  quality: t('hero.line.stations.quality'),
                  scada: t('hero.line.stations.scada')
                },
                produced: t('hero.line.produced'),
                rejected: t('hero.line.rejected'),
                yield: t('hero.line.yield'),
                bin: t('hero.line.bin')
              }}
            />
          </div>
        </div>
      </section>

      {/* 2. Numbers, straight under the hero */}
      <section aria-labelledby="cp-numbers" data-surface="dark" className="border-t border-white/10 bg-mw-navy-deep text-white">
        <div className="mx-auto max-w-7xl px-4 py-10 md:py-12">
          <h2 id="cp-numbers" className="sr-only">{t('numbers.title')}</h2>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-8 lg:grid-cols-4 lg:divide-x lg:divide-white/15">
            {stats.map((s, i) => (
              <li key={s.label} data-reveal style={vars(i)} className="lg:px-8 lg:first:ps-0">
                <p className="font-display text-4xl font-extrabold text-white md:text-5xl">
                  <CountUp value={s.value} suffix={s.suffix} locale={loc} />
                </p>
                <p className="mt-2 font-semibold text-mw-peach">{s.label}</p>
                <p className="mt-1 text-sm leading-relaxed text-white/75">{s.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 3. Photo ribbons from the shop floor */}
      <section aria-labelledby="cp-media" className="overflow-hidden border-b border-surface-border bg-bg-subtle py-12 md:py-16">
        <div className="mx-auto max-w-7xl px-4">
          <SectionHead id="cp-media" eyebrow={t('media.eyebrow')} title={t('media.title')} intro={t('media.intro')} />
        </div>
        <div className="mt-8">
          <MarqueeGroup pauseLabel={t('media.pause')} playLabel={t('media.play')}>
            <PhotoRibbon photos={rowOne} label={t('media.rowOne')} seconds={80} />
            <PhotoRibbon photos={rowTwo} label={t('media.rowTwo')} reverse seconds={90} />
          </MarqueeGroup>
        </div>
      </section>

      {/* 4. Who we are + services (header links #about, #services) */}
      <section id="about" aria-labelledby="cp-about" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-14 md:py-20">
        <div className="grid gap-10 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <SectionHead id="cp-about" eyebrow={t('about.eyebrow')} title={t('about.title')} />
            <p data-reveal className="mt-4 max-w-2xl leading-relaxed text-text-muted md:text-lg">{t('about.body')}</p>
          </div>
          <div className="grid gap-4 self-start">
            {(['vision', 'mission'] as const).map((k, i) => (
              <div key={k} data-reveal style={vars(i)} className="rounded-xl border-s-4 border-mw-teal bg-bg-subtle p-5">
                <p className="text-sm font-bold uppercase tracking-wider text-mw-teal">{t(`about.${k}Title`)}</p>
                <p className="mt-1 leading-relaxed text-text">{t(`about.${k}`)}</p>
              </div>
            ))}
          </div>
        </div>

        <h3 id="services" data-reveal className="mt-14 scroll-mt-28 font-display text-xl font-bold text-text md:text-2xl">{t('about.servicesTitle')}</h3>
        {/* Phones: one row that swipes sideways (six photo cards stacked were a long scroll); from sm up a grid. */}
        <ul
          tabIndex={0}
          aria-label={t('about.servicesTitle')}
          className="-mx-4 mt-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3"
        >
          {services.map((s, i) => {
            const Icon = SERVICE_ICONS[i] ?? Cpu;
            return (
              <li key={s.title} data-reveal style={vars(i % 3)} className={`${styles.lift} w-[82%] shrink-0 snap-start overflow-hidden rounded-xl border border-surface-border bg-surface shadow-sm hover:shadow-md sm:w-auto`}>
                <div className={styles.serviceMedia}>
                  <div className={styles.parallax}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photoSrc(SERVICE_PHOTO_IDS[i] ?? SERVICE_PHOTO_IDS[0]!, 'sm')}
                      alt={alts[SERVICE_PHOTO_IDS[i] ?? SERVICE_PHOTO_IDS[0]!] ?? ''}
                      width={PHOTO_W.sm}
                      height={PHOTO_H.sm}
                      loading="lazy"
                      decoding="async"
                      className={styles.zoomIn}
                    />
                  </div>
                </div>
                <div className="p-5">
                  <span className="relative -mt-10 flex h-11 w-11 items-center justify-center rounded-lg bg-mw-navy-deep text-white shadow-md ring-4 ring-surface">
                    <Icon aria-hidden className="h-5 w-5" />
                  </span>
                  <h4 className="mt-3 font-semibold text-text">{s.title}</h4>
                  <p className="mt-1 text-sm leading-relaxed text-text-muted">{s.body}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* 5. Featured project: one at a time, no auto-advance */}
      {featuredItems.length > 0 && (
      <section aria-labelledby="cp-featured" className="border-y border-surface-border bg-bg-subtle">
        <div className="mx-auto max-w-7xl px-4 py-14 md:py-20">
        <SectionHead id="cp-featured" eyebrow={t('featured.eyebrow')} title={t('featured.title')} intro={t('featured.intro')} />
        <div data-reveal className="mt-8">
          <FeaturedProject
            labels={featuredLabels}
            items={featuredItems.map((c) => ({
              key: c.key,
              title: c.title,
              did: c.did,
              client: c.client,
              industry: c.industry,
              technology: c.technology,
              year: c.year,
              madeInBd: c.madeInBd,
              video: c.video,
              photos: featuredPhotos(c)
            }))}
          />
        </div>
        </div>
      </section>
      )}

      {/* 6. Projects (cards open a case study dialog) + the timeline under them */}
      <section id="projects" aria-labelledby="cp-projects" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-14 md:py-20">
        <SectionHead
          id="cp-projects"
          eyebrow={t('projects.eyebrow')}
          title={
            <>
              <CountUp value={cases.length} suffix="" locale={loc} />
              {loc === 'en' ? ' ' : ''}
              {t('projects.titleAfter')}
            </>
          }
          intro={t('projects.intro')}
        />
        <div className="mt-8">
          <ProjectFilter chips={chips} sectorChips={sectorChips} groupLabel={t('projects.filterLabel')} sectorGroupLabel={t('projects.sectorLabel')} techTitle={t('projects.technology')} sectorTitle={t('projects.industry')} clearLabel={t('projects.clear')} showing={showing}>
            <CaseCards cases={cases} labels={caseCardLabels} dialog={dialogLabels} more={{ showAll: t.raw('projects.showAll') as string, showFewer: t('projects.showFewer') }} locale={loc} scrollToId="projects" />
          </ProjectFilter>
        </div>
        <div className="mt-14 border-t border-surface-border pt-10">
          <h3 id="cp-timeline" data-reveal className="font-display text-xl font-bold text-text md:text-2xl">{t('timeline.title')}</h3>
          <p data-reveal className="mt-2 max-w-3xl leading-relaxed text-text-muted">{t('timeline.intro')}</p>
          <CaseTimeline
            years={timeline}
            names={caseNames}
            locale={loc}
            labels={{
              projectsIn: (year, count) => t('timeline.projectsIn', { year, count }),
              goTo: (name) => t('timeline.goTo', { name })
            }}
          />
        </div>
      </section>

      {/* 7. Companies we have worked with: logo (or initials when there is no logo file) above the name */}
      <section id="clients" aria-labelledby="cp-clients" className="scroll-mt-24 border-y border-surface-border bg-bg-subtle">
        <div className="mx-auto max-w-7xl px-4 py-14 md:py-20">
          <SectionHead
            id="cp-clients"
            eyebrow={t('clients.eyebrow')}
            title={
              <>
                <CountUp value={companies.length} suffix="" locale={loc} />
                {loc === 'en' ? ' ' : ''}
                {t('clients.titleAfter')}
              </>
            }
            intro={t('clients.intro')}
          />
          <ul aria-label={t('clients.listLabel')} className="mt-8 grid grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-4 xl:grid-cols-6">
            {companies.map((name, i) => {
              const logo = clientLogo(name);
              return (
                <li key={name} data-reveal style={vars(i % 6)} className="flex flex-col overflow-hidden rounded-lg border border-surface-border bg-surface shadow-sm">
                  {/* The logo tile stays white in both themes: the logos are drawn for a white background. */}
                  <div aria-hidden className="flex h-14 items-center justify-center border-b border-surface-border bg-white px-2 py-2 sm:h-20 sm:px-3 sm:py-3">
                    {logo ? (
                      // eslint-disable-next-line @next/next/no-img-element -- small static WebP, sized; next/image adds nothing here
                      <img src={logo.src} alt="" width={logo.width} height={logo.height} loading="lazy" decoding="async" className="h-auto max-h-9 w-auto max-w-full object-contain sm:max-h-12" />
                    ) : (
                      <span className="flex h-9 w-9 items-center justify-center rounded-full border border-mw-navy/20 bg-mw-mist text-xs font-bold tracking-wide text-mw-navy sm:h-12 sm:w-12 sm:text-base">
                        {clientInitials(name)}
                      </span>
                    )}
                  </div>
                  <p className="flex flex-1 items-center justify-center px-1.5 py-2 text-center text-xs font-bold leading-snug text-primary sm:px-3 sm:py-2.5 sm:text-sm md:text-base">{name}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* 8. Our own SCADA: screen recording of the solar SCADA in a control-room monitor frame */}
      <section id="scada" aria-labelledby="cp-live" data-surface="dark" className={`${styles.cabSection} scroll-mt-24`}>
        {/* While the live SCADA demo is open (figure[data-live]) the section turns into one column, so the SCADA gets the full width. */}
        <div className="mx-auto grid max-w-[1700px] items-center gap-10 px-4 py-14 md:py-20 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)] lg:gap-12 lg:has-[[data-live]]:grid-cols-1">
          <div data-reveal className="min-w-0">
            <p className="text-sm font-bold uppercase tracking-[0.14em] text-mw-peach">{t('live.eyebrow')}</p>
            <h2 id="cp-live" className="mt-2 font-display text-2xl font-extrabold tracking-tight md:text-4xl">{t('live.title')}</h2>
            <p className="mt-4 max-w-xl leading-relaxed text-white/85 md:text-lg">{t('live.intro')}</p>
            <ul className="mt-6 grid max-w-xl gap-3">
              {([
                [Sun, 'live.features.live'],
                [BellRing, 'live.features.alarms'],
                [PiggyBank, 'live.features.savings']
              ] as const).map(([Icon, key]) => (
                <li key={key} className="flex items-start gap-3">
                  <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-mw-teal-light/30 bg-mw-teal/30 text-mw-teal-light">
                    <Icon aria-hidden className="h-5 w-5" />
                  </span>
                  <span className="pt-1.5 font-medium leading-snug text-white">{t(key)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm text-white/75">{t('live.note')}</p>
          </div>
          <div data-reveal style={vars(1)} className="min-w-0">
            <SolarScadaFrame
              src={{
                poster: '/company-profile/video/solar-scada-poster.webp',
                mp4: '/company-profile/video/solar-scada.mp4',
                webm: '/company-profile/video/solar-scada.webm',
                narrow: { mp4: '/company-profile/video/solar-scada-m.mp4', webm: '/company-profile/video/solar-scada-m.webm' }
              }}
              labels={{ tag: t('live.tag'), videoLabel: t('live.videoLabel'), pause: t('live.pause'), play: t('live.play'), larger: t('live.larger'), close: t('live.close') }}
              demoUrl={scadaDemoUrl}
              demoEmbed={scadaDemoEmbed}
              live={{ tryLive: t('live.demo.try'), backToVideo: t('live.demo.back'), newTab: t('live.demo.newTab'), frameTitle: t('live.demo.frameTitle'), note: t('live.demo.note') }}
            />
          </div>
        </div>
      </section>

      {/* 9. Technology + the industries we work in */}
      <section aria-labelledby="cp-tech" className="mx-auto max-w-7xl px-4 py-14 md:py-20">
        <SectionHead id="cp-tech" eyebrow={t('tech.eyebrow')} title={t('tech.title')} intro={t('tech.intro')} />
        <div className="mt-8 rounded-xl border border-surface-border bg-bg-subtle py-4">
          <MarqueeGroup pauseLabel={t('media.pause')} playLabel={t('media.play')}>
            <TextRibbon items={platformItems} label={t('media.platformsLabel')} />
          </MarqueeGroup>
        </div>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {platforms.map((p, i) => (
            <li key={p.name} data-reveal style={vars(i)} className={`${styles.lift} rounded-xl border border-surface-border bg-surface p-5 shadow-sm`}>
              <p className="font-display text-lg font-extrabold tracking-tight text-primary">{p.name}</p>
              <p className="mt-2 text-sm leading-relaxed text-text-muted">{p.detail}</p>
            </li>
          ))}
        </ul>
        <h3 data-reveal className="mt-10 font-semibold text-text">{t('tech.stackTitle')}</h3>
        <ul data-reveal className="mt-3 flex flex-wrap gap-2">
          {stack.map((s) => (
            <li key={s} className="rounded-full border border-mw-teal/40 bg-mw-teal/10 px-3 py-1.5 text-sm font-medium text-text">{s}</li>
          ))}
        </ul>
        <div className="mt-14 border-t border-surface-border pt-10">
          <h3 id="cp-industries" data-reveal className="font-display text-xl font-bold text-text md:text-2xl">{t('industries.title')}</h3>
          <p data-reveal className="mt-2 max-w-3xl leading-relaxed text-text-muted">{t('industries.intro')}</p>
          <ul className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
            {industries.map((name, i) => {
              const Icon = INDUSTRY_ICONS[i] ?? Factory;
              return (
                <li key={name} data-reveal style={vars(i % 4)} className="flex items-center gap-2.5 rounded-lg border border-surface-border bg-bg-subtle p-2.5 md:gap-3 md:p-3">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-mw-teal/10 text-mw-teal">
                    <Icon aria-hidden className="h-5 w-5" />
                  </span>
                  <span className="text-sm font-semibold leading-snug text-text">{name}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* 10. How we work: the 8 steps */}
      <section aria-labelledby="cp-process" className="border-y border-surface-border bg-bg-subtle">
        <div className="mx-auto max-w-7xl px-4 py-14 md:py-20">
          <SectionHead id="cp-process" eyebrow={t('process.eyebrow')} title={t('process.title')} intro={t('process.intro')} />
          <ol className="mt-10 grid gap-5 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-10">
            {steps.map((s, i) => (
              <li
                key={s.title}
                data-reveal
                style={vars(i)}
                className={`relative flex gap-4 lg:block ${i === steps.length - 1 ? styles.lastStep : ''} ${i % 4 === 3 ? styles.rowEnd : ''}`}
              >
                <span aria-hidden className={styles.connector} />
                <span className={`${styles.stepNumber} inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-mw-navy-deep font-display text-base font-bold text-white ring-4 ring-bg-subtle`}>
                  {formatCount(i + 1, loc)}
                </span>
                <div className="pb-1 lg:mt-4">
                  <h3 className="font-semibold text-text">{s.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-text-muted">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 11. Why MechWare + support after handover */}
      <section aria-labelledby="cp-why">
        <div className="mx-auto max-w-7xl px-4 py-14 md:py-20">
          <SectionHead id="cp-why" eyebrow={t('why.eyebrow')} title={t('why.title')} />
          <ul className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {why.map((w, i) => {
              const Icon = WHY_ICONS[i] ?? Target;
              return (
                <li key={w.title} data-reveal style={vars(i % 3)} className="flex gap-4">
                  <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                    <Icon aria-hidden className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-text">{w.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-text-muted">{w.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="mt-14 border-t border-surface-border pt-10">
            <p data-reveal className="text-sm font-bold uppercase tracking-[0.14em] text-accent">{t('lifecycle.eyebrow')}</p>
            <h3 id="cp-lifecycle" data-reveal className="mt-2 font-display text-xl font-bold text-text md:text-2xl">{t('lifecycle.title')}</h3>
            <p data-reveal className="mt-2 max-w-3xl leading-relaxed text-text-muted">{t('lifecycle.intro')}</p>
            <ul className="mt-6 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
              {lifecycle.map((l, i) => {
                const Icon = LIFECYCLE_ICONS[i] ?? Wrench;
                return (
                  <li key={l.title} data-reveal style={vars(i % 3)} className="flex gap-3">
                    <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-mw-teal" />
                    <div>
                      <h4 className="font-semibold text-text">{l.title}</h4>
                      <p className="mt-0.5 text-sm leading-relaxed text-text-muted">{l.body}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          <figure data-reveal className="mt-12 rounded-xl bg-mw-navy-deep p-6 text-white md:p-8">
            <Quote aria-hidden className="h-7 w-7 text-mw-peach" />
            <blockquote className="mt-3 font-display text-lg font-semibold leading-relaxed md:text-2xl">{t('why.quote')}</blockquote>
          </figure>
        </div>
      </section>

      {/* 12. Photo gallery */}
      <section id="gallery" aria-labelledby="cp-gallery" className="scroll-mt-24 border-t border-surface-border bg-bg-subtle">
        <div className="mx-auto max-w-7xl px-4 py-14 md:py-20">
          <SectionHead id="cp-gallery" eyebrow={t('media.gallery.eyebrow')} title={t('media.gallery.title')} intro={t('media.gallery.intro')} />
          <div className="mt-8">
            <PhotoGallery photos={PHOTOS} alts={alts} labels={galleryLabels} locale={loc} scrollToId="gallery" />
          </div>
        </div>
      </section>

      {/* 13. Roadmap */}
      <section aria-labelledby="cp-roadmap">
        <div className="mx-auto max-w-7xl px-4 py-14 md:py-20">
          <SectionHead id="cp-roadmap" eyebrow={t('roadmap.eyebrow')} title={t('roadmap.title')} />
          <div aria-hidden className={`${styles.track} mt-10 hidden md:block`} />
          <ol className="mt-6 grid gap-4 md:grid-cols-3">
            {stages.map((s, i) => (
              <li
                key={s.tag}
                data-reveal
                style={vars(i)}
                className={`rounded-xl border p-6 ${i === 0 ? 'border-mw-navy-deep bg-mw-navy-deep text-white' : 'border-surface-border bg-surface text-text'}`}
              >
                <p className={`inline-block rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider ${i === 0 ? 'bg-accent text-accent-fg' : 'bg-bg-muted text-text'}`}>
                  {s.tag}
                </p>
                <h3 className="mt-4 font-display text-xl font-bold">{s.title}</h3>
                <p className={`mt-2 text-sm leading-relaxed ${i === 0 ? 'text-white/85' : 'text-text-muted'}`}>{s.body}</p>
              </li>
            ))}
          </ol>
          <p data-reveal className="mt-8 text-center font-display text-lg font-bold text-primary md:text-xl">{t('roadmap.goal')}</p>
        </div>
      </section>

      {/* 14. Closing call to action + contact */}
      <section id="contact" aria-labelledby="cp-contact" data-surface="dark" className={`${styles.hero} scroll-mt-24`}>
        <div aria-hidden className={styles.heroGrid} />
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 md:py-20 lg:grid-cols-[1.2fr_1fr]">
          <div data-reveal>
            <p className="text-sm font-bold uppercase tracking-[0.14em] text-mw-peach">{t('contact.eyebrow')}</p>
            <h2 id="cp-contact" className="mt-2 font-display text-3xl font-extrabold tracking-tight md:text-4xl">{t('contact.title')}</h2>
            <p className="mt-4 max-w-xl leading-relaxed text-white/85 md:text-lg">{t('contact.body')}</p>
            <div className="mt-8 flex flex-col gap-3 min-[420px]:flex-row">
              <Link prefetch={false} href={`${prefix}/request-quote`} className={btnPrimary}>
                {t('contact.requestQuote')}
                <ArrowRight aria-hidden className="h-4 w-4" />
              </Link>
              <Link prefetch={false} href={`${prefix}/search`} className={btnGhost}>{t('contact.browseParts')}</Link>
            </div>
          </div>
          <div data-reveal style={vars(1)} className="self-center rounded-xl border border-white/20 bg-white/5 p-6">
            {contact.length > 0 ? (
              <ContactLines lines={contact} labels={contactLabels} variant="page" />
            ) : (
              <p className="leading-relaxed text-white/85">{t('contact.none')}</p>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
