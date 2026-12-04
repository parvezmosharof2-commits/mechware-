import type { MechWareApiClient } from './index';
import type { CompanyProfileHero, HeroTextsInput } from './company-profile-hero-model';

type Data<T> = { data: T };

/** Staff side. Texts are JSON; the three media slots are multipart with one field, `file`. */
export function createCompanyProfileHeroApi(client: MechWareApiClient) {
  const base = '/api/v1/admin/company-profile/hero';
  const put = (path: string, file: File, onProgress?: (fraction: number) => void) => {
    const form = new FormData();
    form.append('file', file);
    return client.upload<Data<CompanyProfileHero>>(`${base}/${path}`, form, onProgress, 'PUT').then((r) => r.data);
  };
  const del = (path: string) => client.fetch<Data<CompanyProfileHero>>(`${base}/${path}`, { method: 'DELETE' }).then((r) => r.data);
  return {
    get: () => client.fetch<Data<CompanyProfileHero>>(base).then((r) => r.data),
    setTexts: (input: HeroTextsInput) => client.fetch<Data<CompanyProfileHero>>(`${base}/texts`, { method: 'PUT', body: JSON.stringify(input) }).then((r) => r.data),
    /** `onProgress` gets 0..1. */
    setPoster: (file: File, onProgress?: (fraction: number) => void) => put('poster', file, onProgress),
    setVideo: (file: File, onProgress?: (fraction: number) => void) => put('video', file, onProgress),
    setVideoMobile: (file: File, onProgress?: (fraction: number) => void) => put('video-mobile', file, onProgress),
    removePoster: () => del('poster'),
    removeVideo: () => del('video'),
    removeVideoMobile: () => del('video-mobile')
  };
}
export type CompanyProfileHeroApi = ReturnType<typeof createCompanyProfileHeroApi>;
