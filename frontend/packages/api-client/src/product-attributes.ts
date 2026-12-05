import type { MechWareApiClient } from './index';
import type { AttributesBody, ProductAttributes } from './product-attributes-model';

type Data<T> = { data: T };

/** Staff product attributes (`/api/v1/admin/products/{id}/attributes`, needs catalog.manage). PUT replaces the whole set. */
export function createProductAttributesApi(client: MechWareApiClient) {
  const url = (productId: string) => `/api/v1/admin/products/${encodeURIComponent(productId)}/attributes`;
  return {
    get: (productId: string) => client.fetch<Data<ProductAttributes>>(url(productId)).then((r) => r.data),
    set: (productId: string, body: AttributesBody) => client.fetch<Data<ProductAttributes>>(url(productId), { method: 'PUT', body: JSON.stringify(body) }).then((r) => r.data)
  };
}
