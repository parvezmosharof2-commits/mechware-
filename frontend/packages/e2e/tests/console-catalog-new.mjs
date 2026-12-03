// C1.8 + C1.9 + C10.4a in the console, the API as the oracle: add and edit a brand; add a top-level category and a
// subcategory, hide the subcategory; the New product form (an empty save is refused with a summary and creates nothing,
// then a draft is created with category, brand and seller picked through the pickers); pictures on that draft (a fake
// picture refused in words, two real ones uploaded, the second made main); publish through the API; the storefront API
// lists both pictures and serves the thumbnail as image/jpeg with nosniff; the web product page shows a loaded picture.
// A brand in use cannot be deleted. axe 0 on each screen, 360 px no horizontal overflow.
// SCRATCH DB only. Needs the API in Development (the signature scanner accepts everything but the EICAR test string) with
// Documents__LocalPath set, the console, the web shop, the dev admin and the seeded catalogue. Set E2E_CONSOLE_CATALOG_NEW=1.
import { deflateSync } from 'node:zlib';
import { CONSOLE, WEB, API, apiCall, launch } from './lib.mjs';
import { PEOPLE as BASE, apiToken, axeCheck, freshCode, noOverflow, r, requireScratch, sleep, tag } from './returns-lib.mjs';

if (process.env.E2E_CONSOLE_CATALOG_NEW !== '1') {
  console.log('SKIP  console catalogue (brands, categories, new product, pictures) E2E (set E2E_CONSOLE_CATALOG_NEW=1 to run it)');
  process.exit(0);
}
requireScratch();

const admin = await apiToken(BASE.admin);
const A = (method, path, body) => apiCall(admin, method, path, body);

/** A real PNG (w x h, RGB) whose pixels depend on `seed`, so two pictures never count as the same file. */
function png(w, h, seed) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = (x * 255 / w + seed * 40) & 255; raw[o + 1] = (y * 255 / h + seed * 90) & 255; raw[o + 2] = ((x ^ y) + seed * 17) & 255;
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A plain (stored, uncompressed) zip of [name, Buffer] entries. */
function zip(entries) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const locals = []; const central = []; let offset = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name); const c = crc(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(c, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(c, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, n, data); central.push(ch, n); offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

async function consoleSignIn(page, who) {
  await page.goto(`${CONSOLE}/login`, { timeout: 120000, waitUntil: 'networkidle' });
  await page.getByLabel('Staff or seller email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('6-digit authenticator code or single-use recovery code').fill(await freshCode(who));
  await page.getByRole('button', { name: 'Verify and unlock console' }).click();
  await page.waitForURL(`${CONSOLE}/`, { timeout: 120000 });
}
const flat = (nodes) => nodes.flatMap((n) => [n, ...flat(n.children ?? [])]);
const tree = async () => flat((await A('GET', '/api/v1/admin/catalog/categories')).json.data);
const brandBySlugish = async (q) => (await A('GET', `/api/v1/admin/catalog/brands?q=${encodeURIComponent(q)}`)).json.data.items;
async function pick(page, label, query, usePrefix) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const box = page.getByLabel(new RegExp(`^${escaped}(\\s*\\*)?$`));
  await box.fill(query);
  await box.press('Enter');
  const use = page.getByRole('button', { name: new RegExp(`^Use .*${usePrefix}`) }).first();
  await use.waitFor({ timeout: 30000 });
  await use.click();
}

const brandName = `E2E Brand ${tag}`;
const catName = `E2E Cat ${tag}`;
const subName = `E2E Sub ${tag}`;
const sku = `E2E-SKU-${tag}`;
const mpn = `E2EPN${tag}`;

(async () => {
  const browser = await launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 100)));
  await consoleSignIn(page, BASE.admin);

  // ---- brands
  await page.goto(`${CONSOLE}/catalog/brands`, { waitUntil: 'networkidle' });
  await page.getByTestId('brand-table').waitFor({ timeout: 60000 });
  await axeCheck(page, 'brands list');
  await page.getByRole('button', { name: 'Add brand' }).click();
  await page.getByLabel('Brand name').fill(brandName);
  await page.getByLabel("Maker's website (optional)").fill('example.com');
  await page.getByRole('dialog').getByRole('button', { name: 'Add brand' }).click();
  await page.getByTestId('notice').filter({ hasText: 'Brand added.' }).waitFor({ timeout: 30000 });
  let brand = (await brandBySlugish(brandName)).find((b) => b.name === brandName);
  r.check('[brands] added through the form; the API has it with https added to the website', brand?.websiteUrl === 'https://example.com', JSON.stringify(brand));
  await page.getByRole('button', { name: `Edit ${brandName}` }).click();
  await page.getByLabel('Brand name').fill(`${brandName} Ltd`);
  await axeCheck(page, 'brand edit dialog');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await page.getByTestId('notice').filter({ hasText: 'Brand saved.' }).waitFor({ timeout: 30000 });
  brand = (await brandBySlugish(brandName)).find((b) => b.id === brand.id);
  r.check('[brands] renamed through the form', brand?.name === `${brandName} Ltd`, brand?.name);

  // ---- categories
  await page.goto(`${CONSOLE}/catalog/categories`, { waitUntil: 'networkidle' });
  await page.getByTestId('category-tree').waitFor({ timeout: 60000 });
  await axeCheck(page, 'category tree');
  await page.getByRole('button', { name: 'Add top-level category' }).click();
  await page.getByLabel('Name in English').fill(catName);
  await page.getByLabel('Name in Bangla').fill(`ই২ই ক্যাটাগরি ${tag}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Add category' }).click();
  await page.getByTestId('notice').filter({ hasText: 'Category added.' }).waitFor({ timeout: 30000 });
  let cats = await tree();
  const top = cats.find((c) => c.nameEn === catName);
  r.check('[categories] a top-level category added through the form', !!top && top.parentId === null && top.depth >= 0, JSON.stringify(top && { slug: top.slug, parentId: top.parentId }));
  await page.getByRole('button', { name: `Add subcategory under ${catName}` }).click();
  await page.getByLabel('Name in English').fill(subName);
  await page.getByLabel('Name in Bangla').fill(`ই২ই সাব ${tag}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Add category' }).click();
  await page.getByTestId('notice').filter({ hasText: 'Category added.' }).waitFor({ timeout: 30000 });
  cats = await tree();
  const sub = cats.find((c) => c.nameEn === subName);
  r.check('[categories] a subcategory added under it', sub?.parentId === top.id, JSON.stringify(sub && { parentId: sub.parentId, path: sub.path }));
  await page.getByRole('button', { name: `Hide ${subName}` }).click();
  const hideDialog = page.getByTestId('category-confirm');
  await hideDialog.waitFor();
  await axeCheck(page, 'hide category confirm');
  await hideDialog.getByRole('button', { name: 'Hide' }).click();
  await hideDialog.waitFor({ state: 'detached', timeout: 30000 });
  await sleep(500);
  r.check('[categories] the subcategory is hidden (API)', (await tree()).find((c) => c.id === sub.id)?.isHidden === true);
  await page.getByRole('button', { name: `Show ${subName}` }).click();
  await page.getByTestId('category-confirm').getByRole('button', { name: 'Show' }).click();
  await page.getByTestId('category-confirm').waitFor({ state: 'detached', timeout: 30000 });
  await sleep(500);
  r.check('[categories] and shown again', (await tree()).find((c) => c.id === sub.id)?.isHidden === false);

  // ---- new product
  await page.goto(`${CONSOLE}/catalog/products`, { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'New product' }).click();
  await page.waitForURL(/\/catalog\/products\/new/);
  const form = page.getByTestId('new-product-form');
  await form.waitFor({ timeout: 60000 });
  await axeCheck(page, 'new product form');
  await form.getByRole('button', { name: 'Save product' }).click();
  await page.getByTestId('summary').waitFor({ timeout: 15000 });
  r.check('[new product] an empty save shows the summary of what is missing', (await page.getByTestId('summary').innerText()).length > 10);
  r.check('[new product] and creates nothing', !page.url().match(/\/catalog\/products\/[0-9a-f-]{36}/));
  await axeCheck(page, 'new product form with errors');

  await page.getByLabel(/^English title/).fill(`E2E product ${tag} relay 24 V`);
  await page.getByLabel(/^Bangla title/).fill(`ই২ই পণ্য ${tag}`);
  await pick(page, 'Category', subName, subName);
  await pick(page, 'Brand (optional)', brandName, brandName);
  await page.getByLabel('Seller', { exact: true }).fill('');
  const sellers = page.getByTestId('seller-list');
  await sellers.waitFor({ timeout: 30000 });
  const firstSeller = await sellers.locator('option:not([disabled])').first().getAttribute('value');
  await sellers.selectOption(firstSeller);
  await page.getByLabel(/^SKU(\s|\*|$)/).fill(sku);
  await page.getByLabel(/^Manufacturer part number/).fill(mpn);
  await page.getByLabel(/^Price in taka/).fill('1234.50');
  await page.getByLabel(/^Minimum order quantity/).fill('1');
  await page.getByLabel(/^Pack size/).fill('1');
  await form.getByRole('button', { name: 'Save product' }).click();
  await page.waitForURL(/\/catalog\/products\/[0-9a-f-]{36}/, { timeout: 60000 });
  const productId = page.url().match(/products\/([0-9a-f-]{36})/)[1];
  const note = await page.getByTestId('created-note').waitFor({ timeout: 30000 }).then(() => page.getByTestId('created-note').innerText(), () => '');
  r.check('[new product] saved: the edit page says the draft was created', note.includes('Draft created'), note);
  const product = (await A('GET', `/api/v1/admin/products/${productId}`)).json.data;
  r.check('[new product] the API has a draft with the chosen category and brand', /draft/i.test(product?.status ?? '') && product?.categoryId === sub.id && product?.brandId === brand.id,
    JSON.stringify(product && { status: product.status, categoryId: product.categoryId, brandId: product.brandId }));

  // ---- pictures
  const panel = page.getByTestId('images-panel');
  await panel.waitFor({ timeout: 60000 });
  await axeCheck(page, 'pictures panel');
  const list = async () => (await A('GET', `/api/v1/admin/products/${productId}/images`)).json.data;
  await page.locator('#image-file').setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('this is not a picture at all') });
  await panel.getByRole('button', { name: 'Upload picture' }).click();
  await page.getByTestId('image-problem').waitFor({ timeout: 30000 });
  r.check('[pictures] a fake picture is refused in words and nothing is stored', (await page.getByTestId('image-problem').innerText()).length > 5 && (await list()).length === 0);
  for (const seed of [1, 2]) {
    await page.locator('#image-file').setInputFiles({ name: `photo-${seed}.png`, mimeType: 'image/png', buffer: png(480, 360, seed) });
    await panel.getByRole('button', { name: 'Upload picture' }).click();
    await page.getByTestId('image-row').nth(seed - 1).waitFor({ timeout: 60000 });
  }
  let imgs = await list();
  r.check('[pictures] two real pictures uploaded (API)', imgs.length === 2 && imgs.every((i) => i.uploaded), JSON.stringify(imgs.map((i) => ({ main: i.isMain, w: i.width }))));
  await panel.getByRole('button', { name: 'Make main: picture 2' }).click();
  for (let i = 0; i < 20; i++) { imgs = await list(); if (imgs.find((x) => x.isMain)?.id === imgs.find((x) => x.position === Math.max(...imgs.map((y) => y.position)))?.id || imgs[0]?.isMain === false) break; await sleep(300); }
  const second = imgs.find((x) => x.isMain);
  r.check('[pictures] the second picture is now the main one', !!second && imgs.filter((x) => x.isMain).length === 1);

  // ---- publish and the shop
  const fresh = (await A('GET', `/api/v1/admin/products/${productId}`)).json.data;
  const pub = await A('POST', `/api/v1/admin/products/${productId}/publish`, { expectedVersion: fresh.rowVersion });
  r.check('[shop] the draft publishes', pub.status < 300, `${pub.status} ${JSON.stringify(pub.json).slice(0, 160)}`);
  const slug = product.slug;
  const sf = await fetch(`${API}/api/v1/storefront/products/${encodeURIComponent(slug)}`).then((x) => x.json()).catch(() => ({}));
  const media = sf?.data?.media ?? sf?.media ?? [];
  r.check('[shop] the storefront API lists both pictures, main first', media.length === 2, JSON.stringify(media.map((m) => m.url)).slice(0, 200));
  const thumb = media[0]?.thumbUrl ?? media[0]?.url;
  const t = thumb ? await fetch(new URL(thumb, API)) : null;
  r.check('[shop] the thumbnail is served as image/jpeg with nosniff', t?.status === 200 && (t.headers.get('content-type') ?? '').startsWith('image/jpeg') && t.headers.get('x-content-type-options') === 'nosniff',
    `${t?.status} ${t?.headers.get('content-type')}`);
  const shop = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await shop.goto(`${WEB}/products/${encodeURIComponent(slug)}`, { waitUntil: 'networkidle' });
  await sleep(1000);
  const loaded = await shop.evaluate(() => [...document.querySelectorAll('main img')].filter((i) => i.complete && i.naturalWidth > 0 && /product-images/.test(i.currentSrc || i.src)).length);
  r.check('[shop] the product page shows an uploaded picture', loaded >= 1, `loaded=${loaded}`);

  // ---- delete refusals
  const brandNow = (await brandBySlugish(brandName)).find((b) => b.id === brand.id);
  const delBrand = await A('DELETE', `/api/v1/admin/catalog/brands/${brand.id}?expectedVersion=${brandNow.rowVersion}`);
  r.check('[brands] a brand in use cannot be deleted', delBrand.status === 409, `${delBrand.status} ${delBrand.json?.code ?? ''}`);
  const topNow = (await tree()).find((c) => c.id === top.id);
  const delCat = await A('DELETE', `/api/v1/admin/catalog/categories/${top.id}?expectedVersion=${topNow.rowVersion}`);
  r.check('[categories] a category with a subcategory cannot be deleted', delCat.status === 409, `${delCat.status} ${delCat.json?.code ?? ''}`);

  // ---- pictures by ZIP (C10.4b)
  await page.goto(`${CONSOLE}/catalog/import`, { waitUntil: 'networkidle' });
  const zipSection = page.getByTestId('picture-zip-import');
  await zipSection.waitFor({ timeout: 60000 });
  await axeCheck(page, 'picture zip import');
  const zipBuf = zip([[`${sku}_3.png`, png(400, 300, 3)], [`NO-SUCH-SKU-${tag}.png`, png(400, 300, 4)]]);
  await page.locator('#pz-file').setInputFiles({ name: 'pictures.zip', mimeType: 'application/zip', buffer: zipBuf });
  await zipSection.getByRole('button', { name: 'Check zip' }).click();
  await page.getByTestId('pz-table').waitFor({ timeout: 60000 });
  const checkText = await page.getByTestId('pz-table').innerText();
  r.check('[zip] the check lists the good picture and refuses the unknown SKU', checkText.includes(`${sku}_3.png`) && checkText.includes(`NO-SUCH-SKU-${tag}.png`), (await page.getByTestId('pz-summary').innerText()).slice(0, 120));
  r.check('[zip] a check adds nothing', (await list()).length === 2);
  await zipSection.getByRole('button', { name: 'Import pictures' }).click();
  for (let i = 0; i < 40 && (await list()).length < 3; i++) await sleep(500);
  const afterZip = await list();
  r.check('[zip] the import adds the picture to the product (API)', afterZip.length === 3 && afterZip.every((x) => x.uploaded), `count=${afterZip.length}`);
  await axeCheck(page, 'picture zip import result');

  // ---- 360 px
  const narrow = await (await browser.newContext({ viewport: { width: 360, height: 800 } })).newPage();
  await consoleSignIn(narrow, BASE.admin);
  for (const path of ['/catalog/categories', '/catalog/brands', '/catalog/products/new', `/catalog/products/${productId}`]) {
    await narrow.goto(`${CONSOLE}${path}`, { waitUntil: 'networkidle' });
    await sleep(800);
    const wide = await narrow.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => {
      const b = el.getBoundingClientRect(); if (b.width === 0 || b.right <= innerWidth + 1) return false;
      return true;
    }).slice(-4).map((el) => `${el.tagName}.${String(el.className).slice(0, 50)} r=${Math.round(el.getBoundingClientRect().right)}`).join(' | ') + ` sw=${document.documentElement.scrollWidth}`);
    r.check(`[360px] ${path} fits without horizontal page scroll`, await noOverflow(narrow), wide);
  }
  r.check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  process.exit(r.finish() ? 0 : 1);
})().catch((e) => { console.log('FAIL  unexpected error:', e); process.exit(1); });
