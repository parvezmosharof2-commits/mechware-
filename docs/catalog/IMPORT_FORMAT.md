# Catalogue import file format (C10)

Status: C10.1 (dry run), C10.2 (commit), C10.4b (picture ZIP) and C10.4c (`image_url` download) done.

## File
- **CSV**, UTF-8 (a byte-order mark is accepted), RFC 4180: comma separator, `"` quotes, `""` for a quote, line breaks allowed inside quotes. Invalid UTF-8 is refused.
- **XLSX is not supported in C10.1.** If added later it must use a permissively licensed reader (ExcelDataReader, MIT, or ClosedXML, MIT) behind the same row model; EPPlus 5+ is commercial and must not be used. Export from Excel with "CSV UTF-8".
- Limits (options, `CatalogImportOptions`): 10 MB, 20,000 data rows, 20,000 characters per field; the first 500 errors are listed (the count is exact).
- One row per **variant** (one purchasable SKU). Rows of the same product repeat the product columns and must agree on them.
- Row numbers in the report count the header as row 1, as a spreadsheet shows them. Row 0 means the whole file or the header.

## Columns
Header names are lower-case; order is free; an unknown column is an error.

| Column | Required | Rule |
|---|---|---|
| `product_slug` | yes | Lower-case letters, digits, single hyphens, at most 255. Identifies the product (new if the slug is unused). |
| `product_title_en` / `product_title_bn` | yes | At most 255 characters each. Bangla accepted; text is Unicode NFC-normalised. |
| `brand` | no | Slug or name of an existing brand (case-insensitive). Empty = no brand. |
| `category` | yes | Slug or materialised path (`root.industrial-automation.plcs`) of an existing category. |
| `sku` | yes | MECHWARE SKU; at most 100, no spaces or control characters; stored upper-case; unique in the file and in the catalogue. |
| `manufacturer_part_number` | yes | As printed; at most 64 characters, no control or invisible characters, at least 2 letters or digits after normalisation. The match key is `PartNumbers.Normalise` (A-Z/0-9, upper case, Bangla digits count): `6ES7 214-1AG40` and `6es7214.1ag40` are the same part. |
| `price_bdt` | yes | Plain decimal, greater than 0, at most 2 decimals, no sign, comma or currency symbol. This is the value stored as the variant price (minor units = price x 100). The catalogue does not store a VAT basis per price: VAT is applied at order time from the category rate and the order's tax mode (`TaxMode`), so the import adds no VAT rule. |
| `min_order_qty` | no (1) | Whole number 1..10,000; must be a multiple of `pack_size`. |
| `pack_size` | no (1) | Whole number >= 1. |
| `supply_status` | no (`active`) | `active`, `nrnd` or `obsolete`. |
| `datasheet_url`, `image_url` | no | `https://` URLs only, at most 2048 characters. `image_url` also: port 443 only (`URL_BAD_PORT`), no user name/password (`URL_CREDENTIALS`), a public host name or public IP, never a private/loopback/link-local/reserved address or a number-only host such as `2130706433` (`URL_PRIVATE_ADDRESS`). The picture is downloaded after the commit (see "Picture URLs" below). |
| `supply_status`, `datasheet_url`, `attr:<code>` (product level) | | Belong to the product, not the SKU: rows of one product may leave them blank, but two different values are `PRODUCT_VALUE_CONFLICT`. |
| `attr:<code>` | no | One column per attribute definition code, e.g. `attr:rated_current`. Number and range attributes take a value with a unit (`10 A`, `6 kA`, `230 V`, `0-10 bar`), read by `UnitCatalog.Parse` and converted to the attribute's own unit; wrong quantity, range on a single-value attribute, or absurd values are errors. Text attributes: at most 150 characters. Boolean: true/false/yes/no/1/0. An unknown code is a header error. |

## Safety
A text value starting with `=`, `+`, `-`, `@`, tab or carriage return is refused (`FORMULA_INJECTION`): a spreadsheet would run it as a formula. Numeric columns are checked by their own rules. The export side must apply the same guard.

## Report (`POST /api/v1/admin/catalog/import/dry-run`, multipart field `file`, permission `catalog.manage`)
`rows`, `validRows`, `invalidRows`, `newProducts`, `existingProducts`, `newVariants`, `existingVariants` (valid rows only; a variant exists when its part-number key or SKU is in the catalogue), `errorCount`, `errorsTruncated`, `errors[]` of `{row, column, code, message}`. Nothing is written.

## Commit (`POST /api/v1/admin/catalog/import/commit`, multipart fields `file` and `sellerId`, permission `catalog.manage`)
- Runs the same checks first. Any error (file, row, or a domain rule hit while writing) means **nothing is written**: `422`, code `IMPORT_REJECTED`, and `data` is the dry-run report (`DOMAIN_RULE` rows are added for rules found while writing, e.g. a minimum quantity that is not a whole number of the stored pack size).
- `sellerId` is required: an approved seller. New products belong to it (status `draft`; publishing stays the normal review path); an existing product of another seller is an error. Brands and categories must already exist; the import never creates them.
- Matching: product by `product_slug`; variant by part-number key or SKU (the dry-run rules already refuse a part or SKU that belongs to a different product). New variants get the option `Model = <manufacturer_part_number>`, weight 0.5 kg, no stock.
- Idempotent: a value is written only when it differs from the stored one, and a blank optional cell leaves the stored value alone, so the same file again reports `updated* = 0` and writes no row and no event. Titles, category, brand (if given), datasheet, supply status (an existing successor is kept while the product stays phased out), part number text, price, order units and attribute values are updated. A changed attribute value replaces the product's old value of that attribute; a number matches an existing value by its converted number ("6 kA" finds "6000 A").
- One transaction, behind a database-wide advisory lock (`catalog-import`), so overlapping imports run one after the other and the second sees the first's rows; SaveChanges runs in batches of 500 products inside it. The unique SKU index is the second line of defence (409 `CONCURRENT_MODIFICATION`, nothing written).
- Search and cache: products are changed through the domain methods, which raise `ProductUpdatedEvent` (outbox, then Meilisearch queue and cache eviction); a price change calls `RequestReindex`.
- Audit: the entity audit rows, plus one summary row `catalog.import.committed` (entity `catalog_import`, id = file SHA-256, new values = the totals; actor and IP from the request).
- Response `data`: `sha256`, `rows`, `createdProducts`, `createdVariants`, `updatedProducts` (an existing product where anything changed, its variants included), `updatedVariants`, `unchangedProducts`, `unchangedVariants`, `importId`, `imagesQueued` (picture URLs queued for download, below).
- No step-up code: step-up guards credit, refunds and authenticator set-up; no other catalogue edit asks for it and the import only creates drafts.

## Error codes
File/header (row 0): `EMPTY_FILE`, `INVALID_ENCODING`, `MALFORMED_CSV`, `FILE_TOO_LARGE`, `TOO_MANY_ROWS`, `FIELD_TOO_LONG`, `MISSING_COLUMN`, `UNKNOWN_COLUMN`, `DUPLICATE_COLUMN`, `UNKNOWN_ATTRIBUTE`.
Row: `COLUMN_COUNT`, `REQUIRED`, `INVALID_SLUG`, `TOO_LONG`, `UNKNOWN_BRAND`, `UNKNOWN_CATEGORY`, `INVALID_SKU`, `INVALID_PART_NUMBER`, `DUPLICATE_PART_NUMBER`, `NORMALISED_COLLISION`, `DUPLICATE_SKU`, `PRODUCT_MISMATCH`, `INVALID_PRICE`, `PRICE_NOT_POSITIVE`, `PRICE_PRECISION`, `PRICE_TOO_LARGE`, `INVALID_MOQ`, `INVALID_PACK_SIZE`, `MOQ_NOT_PACK_MULTIPLE`, `INVALID_SUPPLY_STATUS`, `INVALID_URL`, `URL_BAD_PORT`, `URL_CREDENTIALS`, `URL_PRIVATE_ADDRESS` (image_url), `INVALID_UNIT_VALUE`, `INVALID_BOOLEAN`, `FORMULA_INJECTION`, `INVALID_TEXT`, `PART_NUMBER_IN_OTHER_PRODUCT`, `SKU_IN_USE`, `PRODUCT_VALUE_CONFLICT`. Commit only: `IMPORT_REJECTED` (422 envelope), `DOMAIN_RULE`.

## Picture ZIP (C10.4b)
Console Catalogue -> Import -> "Pictures (ZIP)", or `POST /api/v1/admin/catalog/images/import/dry-run|commit`. One .zip (max 50 MB, 200 files, 250 MB unpacked) of JPG/PNG/WebP pictures (5 MB, 200-6000 px a side each), named after the SKU: `AB-100.jpg` (picture 1; main if the product has none), `AB-100_2.png`, `AB-100-3.webp`. SKU match ignores case; the whole name is tried as a SKU first. A product gets all its pictures from the zip or none; new pictures go behind existing ones (max 12 per product). Folders, hidden files, `__MACOSX` are ignored; unsafe paths, links, nested zips and non-pictures are refused per file.

## Picture URLs (`image_url`, C10.4c)
- The commit only **queues** each (product, URL) in `catalog_image_downloads` inside its transaction and answers at once; the **Worker** downloads them afterwards (the API never fetches outside URLs). Rows of one product with the same URL are queued once; several different URLs give several pictures (max 12 per product). A URL already queued, downloading or added for that product is not queued again, so the same file twice queues only refused or new URLs.
- Progress: `GET /api/v1/admin/catalog/images/downloads?importId=&status=&page=&pageSize=` (`catalog.manage`, `no-store`; `status` = `queued|downloading|added|refused`; pageSize max 200; 404 when the import queued nothing). Counts by status + rows `{row, sku, productId, url, status, reasonCode, reason, imageId, updatedAtUtc}`. Console: Catalogue -> Import shows "Picture downloads" after such a commit and polls every 3 s until nothing waits.
- Fetch rules (SSRF): https on port 443 only; no user name/password; at most 2048 characters; the Worker resolves the name itself and refuses if **any** address is private, loopback, link-local (incl. 169.254.169.254), CGNAT, multicast, reserved, documentation, unique-local or IPv4-mapped/NAT64/6to4 of those (only IPv6 2000::/3 is accepted), then connects to the address it checked (no second DNS answer), keeping the original name for TLS (SNI, certificate) and Host. Redirects are followed by hand, at most 3, each hop checked again. 5 s to resolve+connect, 20 s in total, at most 5 MB counted while reading, `Content-Type` image/jpeg, image/png or image/webp (the bytes decide afterwards). No proxy, cookies, credentials, compression or trace headers; User-Agent `MECHWARE-catalogue-fetch/1.0`. At most 4 downloads at once and one at a time per host.
- Then exactly the checks of a staff upload (magic bytes, 200-6000 px, duplicate, room, ClamAV fail-closed, re-encode without metadata). The picture is added as the staff member who committed the import; audit `catalog.image.downloaded` (product, download id, source **host** only: a query string may carry a token).
- **Allow-list** (optional, Worker configuration): `CatalogImport:ImageHosts` = host names or `*.example.com` (array `CatalogImport__ImageHosts__0=...` or one comma-separated value). Empty = any public host. Listed hosts still have to resolve to public addresses. A bad entry (IP, URL, path) stops the Worker at start-up.
- Reason codes: `URL_INVALID`, `URL_TOO_LONG`, `URL_NOT_HTTPS`, `URL_BAD_PORT`, `URL_CREDENTIALS`, `URL_PRIVATE_ADDRESS`, `URL_HOST_NOT_ALLOWED`, `URL_DNS_FAILED`, `URL_CONNECT_FAILED`, `URL_TLS_FAILED`, `URL_TIMEOUT`, `URL_TOO_MANY_REDIRECTS`, `URL_BAD_REDIRECT`, `URL_HTTP_<status>` (e.g. `URL_HTTP_404`), `URL_NOT_IMAGE`, `URL_TOO_LARGE`, `URL_READ_FAILED`, and the upload's own `NOT_A_PICTURE`, `BAD_SIZE`, `EMPTY_FILE`, `INVALID_PICTURE`, `VIRUS_FOUND`, `IMAGE_EXISTS`, `PRODUCT_FULL`, `PRODUCT_MISSING`; `SCAN_UNAVAILABLE` after 3 tries (a scanner outage puts the row back for 1 minute); `DOWNLOAD_FAILED` when a claim was lost 3 times (Worker stopped; lease 10 minutes).
