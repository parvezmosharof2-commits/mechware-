import type { MechWareApiClient } from './index';
import type { CompanyProfileClient, CompanyProfilePhoto, CompanyProfileProject, CompanyProfileProjectInput, PublicCompanyProfilePhoto } from './company-profile-model';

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

/** Staff side, projects. Photos and video are multipart (`file`, plus captions for photos). */
export function createCompanyProfileProjectsApi(client: MechWareApiClient) {
  const base = '/api/v1/admin/company-profile/projects';
  const one = (id: string) => `${base}/${encodeURIComponent(id)}`;
  const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
  type P = CompanyProfileProject;
  return {
    list: () => client.fetch<Data<P[]>>(base).then((r) => r.data),
    get: (id: string) => client.fetch<Data<P>>(one(id)).then((r) => r.data),
    create: (input: CompanyProfileProjectInput) => client.fetch<Data<P>>(base, json('POST', input)).then((r) => r.data),
    replace: (id: string, input: CompanyProfileProjectInput) => client.fetch<Data<P>>(one(id), json('PUT', input)).then((r) => r.data),
    remove: (id: string) => client.fetch<unknown>(one(id), { method: 'DELETE' }).then(() => undefined),
    reorder: (order: string[]) => client.fetch<Data<P[]>>(`${base}/order`, json('PUT', { order })).then((r) => r.data),
    setFeatured: (order: string[]) => client.fetch<Data<P[]>>(`${base}/featured`, json('PUT', { order })).then((r) => r.data),
    uploadPhoto: (id: string, file: File, captionEn: string, captionBn: string, onProgress?: (fraction: number) => void) => {
      const form = new FormData();
      form.append('file', file);
      form.append('captionEn', captionEn.trim());
      if (captionBn.trim()) form.append('captionBn', captionBn.trim());
      return client.upload<Data<P>>(`${one(id)}/photos`, form, onProgress).then((r) => r.data);
    },
    reorderPhotos: (id: string, order: string[]) => client.fetch<Data<P>>(`${one(id)}/photos/order`, json('PUT', { order })).then((r) => r.data),
    setCaption: (id: string, photoId: string, captionEn: string, captionBn: string) =>
      client.fetch<Data<P>>(`${one(id)}/photos/${encodeURIComponent(photoId)}/caption`, json('PUT', { captionEn: captionEn.trim(), captionBn: captionBn.trim() || null })).then((r) => r.data),
    removePhoto: (id: string, photoId: string) => client.fetch<unknown>(`${one(id)}/photos/${encodeURIComponent(photoId)}`, { method: 'DELETE' }).then(() => undefined),
    photoBytes: (id: string, photoId: string) => client.fetchBytes(`${one(id)}/photos/${encodeURIComponent(photoId)}/file?thumb=true`),
    setVideo: (id: string, file: File) => {
      const form = new FormData();
      form.append('file', file);
      return client.fetch<Data<P>>(`${one(id)}/video`, { method: 'PUT', body: form }).then((r) => r.data);
    },
    removeVideo: (id: string) => client.fetch<unknown>(`${one(id)}/video`, { method: 'DELETE' }).then(() => undefined),
    videoBytes: (id: string) => client.fetchBytes(`${one(id)}/video/file`)
  };
}
export type CompanyProfileProjectsApi = ReturnType<typeof createCompanyProfileProjectsApi>;

/** Staff side, client names. */
export function createCompanyProfileClientsApi(client: MechWareApiClient) {
  const base = '/api/v1/admin/company-profile/clients';
  const one = (id: string) => `${base}/${encodeURIComponent(id)}`;
  const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
  return {
    list: () => client.fetch<Data<CompanyProfileClient[]>>(base).then((r) => r.data),
    create: (name: string, isPublished: boolean) => client.fetch<Data<CompanyProfileClient>>(base, json('POST', { name: name.trim(), isPublished })).then((r) => r.data),
    update: (id: string, name: string, isPublished: boolean) => client.fetch<Data<CompanyProfileClient>>(one(id), json('PUT', { name: name.trim(), isPublished })).then((r) => r.data),
    remove: (id: string) => client.fetch<unknown>(one(id), { method: 'DELETE' }).then(() => undefined),
    reorder: (order: string[]) => client.fetch<Data<CompanyProfileClient[]>>(`${base}/order`, json('PUT', { order })).then((r) => r.data)
  };
}
export type CompanyProfileClientsApi = ReturnType<typeof createCompanyProfileClientsApi>;
