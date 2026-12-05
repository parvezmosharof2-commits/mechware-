import type { MechWareApiClient } from './index';
import type { CreateProductBody, CreatedProduct } from './product-create-model';

type Data<T> = { data: T };

/** Staff "New product" (`POST /api/v1/admin/products`, needs catalog.manage). The Idempotency-Key makes a double click one product. */
export function createProductCreateApi(client: MechWareApiClient) {
  return {
    createProduct: (body: CreateProductBody, idempotencyKey: string) =>
      client.fetch<Data<CreatedProduct>>('/api/v1/admin/products', { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': idempotencyKey } }).then((r) => r.data)
  };
}
