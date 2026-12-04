import type { MechWareApiClient } from './index';
import type { CompanyProfilePhoto, PublicCompanyProfilePhoto } from './company-profile-model';

type Data<T> = { data: T };

/** Staff side. Multipart field `file` plus `altEn` and optional `altBn`. */
export function createCompanyProfilePhotosApi(client: MechWareApiClient) {
  const base = '/api/v1/admin/company-profile/photos';
  const one = (id: string) => `${base}/${encodeURIComponent(id)}`;
  const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
  return {
    list: () => client.fetch<Data<CompanyProfilePhoto[]>>(base).then((r) => r.data),
    /** `onProgress` gets 0..1. */
    upload: (file: File, altEn: string, altBn: string, onProgress?: (fraction: number) => void) => {
      const form = new FormData();
      form.append('file', file);
      form.append('altEn', altEn.trim());
      if (altBn.trim()) form.append('altBn', altBn.trim());
      return client.upload<Data<CompanyProfilePhoto>>(base, form, onProgress).then((r) => r.data);
    },
    reorder: (order: string[]) => client.fetch<Data<CompanyProfilePhoto[]>>(`${base}/order`, json('PUT', { order })).then((r) => r.data),
    setAlt: (id: string, altEn: string, altBn: string) =>
      client.fetch<Data<CompanyProfilePhoto>>(`${one(id)}/alt`, json('PUT', { altEn: altEn.trim(), altBn: altBn.trim() || null })).then((r) => r.data),
    remove: (id: string) => client.fetch<unknown>(one(id), { method: 'DELETE' }).then(() => undefined),
    /** The stored photo (small copy) with the staff sign-in. */
    previewBytes: (id: string) => client.fetchBytes(`${one(id)}/file?thumb=true`)
  };
}
export type CompanyProfilePhotosApi = ReturnType<typeof createCompanyProfilePhotosApi>;

/** Public side, anonymous. */
export function createPublicCompanyProfileApi(client: MechWareApiClient) {
  return {
    photos: () => client.fetch<Data<PublicCompanyProfilePhoto[]>>('/api/v1/storefront/company-profile/photos').then((r) => r.data)
  };
}
