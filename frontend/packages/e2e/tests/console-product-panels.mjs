// C4.3 + C4.4 console product panels on /catalog/products/{id}: attributes editor and documents panel. The API is the oracle.
// Attributes: loaded rows, an empty row refused under the row (nothing sent), add typed rows (number with its unit, text) and save,
// the saved set read back from the API, "Unsaved changes" shown while dirty, a stale save (the set changed through the API in between)
// answered with the reload notice, reload and remove a row, save the smaller set. Documents: wrong extension refused before sending, a PDF
// uploaded (progress shown, listed as Clean, in the API list), an EICAR test file refused in words and not stored, delete with a confirm
// that can be cancelled. axe 0 on the panels and on the delete dialog, 360 px no horizontal overflow.
// SCRATCH DB only (it edits a seeded product). Needs the API in Development (the signature scanner accepts everything but the EICAR test
// string) with Documents__LocalPath set, the console, the dev admin and the seeded catalogue. Set E2E_CONSOLE_PRODUCT_PANELS=1 to run.
import { CONSOLE, apiCall, launch } from './lib.mjs';
import { PEOPLE as BASE, apiToken, axeCheck, freshCode, noOverflow, r, requireScratch, sleep } from './returns-lib.mjs';

if (process.env.E2E_CONSOLE_PRODUCT_PANELS !== '1') {
  console.log('SKIP  console product panels E2E (set E2E_CONSOLE_PRODUCT_PANELS=1 to run it)');
  process.exit(0);
}
requireScratch();

const admin = await apiToken(BASE.admin);
const A = (method, path, body) => apiCall(admin, method, path, body);
const variants = (await A('GET', '/api/v1/admin/variants?q=KTP700&pageSize=20')).json.data.items;
const productId = variants[0].productId;
const attrApi = async () => (await A('GET', `/api/v1/admin/products/${productId}/attributes`)).json.data;
const docApi = async () => (await A('GET', `/api/v1/admin/products/${productId}/documents`)).json.data;

async function consoleSignIn(page, who) {
  await page.goto(`${CONSOLE}/login`, { timeout: 120000, waitUntil: 'networkidle' });
  await page.getByLabel('Staff or seller email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('6-digit authenticator code or single-use recovery code').fill(await freshCode(who));
  await page.getByRole('button', { name: 'Verify and unlock console' }).click();
  await page.waitForURL(`${CONSOLE}/`, { timeout: 120000 });
}
const labelOf = (d) => (d.unit ? `${d.nameEn} (${d.unit})` : d.nameEn);
const pdf = (name) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4\n% e2e ${Date.now()} ${name}\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`) });

(async () => {
  r.check('setup: a seeded product and its attribute definitions exist', !!productId && (await attrApi()).definitions.length >= 2, productId);
  const start = await attrApi();
  const used = new Set(start.attributes.map((a) => a.code));
  const simple = (d) => ['number', 'string'].includes(d.dataType.toLowerCase()); // boolean and range rows have other inputs
  const free = start.definitions.filter((d) => !used.has(d.code) && simple(d));
  const numberDef = free.find((d) => d.dataType.toLowerCase() === 'number') ?? free[0];
  const textDef = free.find((d) => d.dataType.toLowerCase() === 'string' && d.code !== numberDef.code) ?? free.find((d) => d.code !== numberDef.code);
  r.check('setup: two unused definitions to add', !!numberDef && !!textDef, `${numberDef?.code}/${textDef?.code}`);

  const browser = await launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 100)));
  await consoleSignIn(page, BASE.admin);
  await page.goto(`${CONSOLE}/catalog/products/${productId}`, { waitUntil: 'networkidle' });

  // ---- attributes
  const panel = page.getByTestId('attributes-panel');
  await panel.waitFor({ timeout: 60000 });
  await panel.getByTestId('attributes-form').waitFor();
  r.check('[attributes] the heading counts the saved attributes and each is a row', (await panel.getByRole('heading', { level: 2 }).innerText()).includes(`(${start.attributes.length})`) && (await panel.getByTestId('attribute-row').count()) === start.attributes.length);
  r.check('[attributes] Save is disabled while nothing changed', await panel.getByRole('button', { name: 'Save attributes' }).isDisabled());
  await axeCheck(page, 'product attributes panel');

  const rows = panel.getByTestId('attribute-row');
  const base = start.attributes.length;
  await panel.getByRole('button', { name: 'Add attribute' }).click();
  r.check('[attributes] adding a row marks the form as unsaved', (await panel.getByTestId('attributes-unsaved').count()) === 1 && (await rows.count()) === base + 1);
  await panel.getByRole('button', { name: 'Save attributes' }).click();
  r.check('[attributes] a row without an attribute is refused under the row and nothing is sent', (await rows.nth(base).getByText('Choose an attribute.').count()) === 1 && (await attrApi()).attributes.length === base);

  const newRow = rows.nth(base);
  await newRow.getByLabel('Attribute', { exact: true }).fill(labelOf(numberDef));
  const value = numberDef.dataType.toLowerCase() === 'number' ? '42.5' : 'E2E value';
  await newRow.getByLabel('Value', { exact: true }).fill(value);
  await panel.getByRole('button', { name: 'Add attribute' }).click();
  const second = rows.nth(base + 1);
  await second.getByLabel('Attribute', { exact: true }).fill(labelOf(textDef));
  const second2 = textDef.dataType.toLowerCase() === 'number' ? '7' : 'Second value';
  await second.getByLabel('Value', { exact: true }).fill(second2);
  await panel.getByRole('button', { name: 'Save attributes' }).click();
  await panel.getByTestId('attributes-done').waitFor({ timeout: 30000 }).catch(async () => { console.log('save did not finish:', await panel.locator('[role=alert]').allInnerTexts()); throw new Error('attributes save failed'); });
  const afterSave = await attrApi();
  await panel.getByRole('heading', { level: 2 }).filter({ hasText: `(${afterSave.attributes.length})` }).waitFor({ timeout: 15000 }).catch(() => undefined); // the panel reloads after the save
  r.check('[attributes] saved: the API holds both new attributes and the heading count follows', afterSave.attributes.length === base + 2 && afterSave.attributes.some((a) => a.code === numberDef.code) && afterSave.attributes.some((a) => a.code === textDef.code) && (await panel.getByRole('heading', { level: 2 }).innerText()).includes(`(${base + 2})`), `base=${base} api=${afterSave.attributes.length} heading=${await panel.getByRole('heading', { level: 2 }).innerText()}`);
  r.check('[attributes] "Unsaved changes" is gone after the save', (await panel.getByTestId('attributes-unsaved').count()) === 0);

  // stale: the set changes through the API, then the screen saves
  const server = await attrApi();
  await panel.getByRole('button', { name: /Remove attribute row/ }).last().click();
  // The API change keeps only the number attribute (value as sent above), so the screen's rows differ from the server's.
  const staleBody = { expectedVersion: server.rowVersion, attributes: [{ code: numberDef.code, value: numberDef.dataType.toLowerCase() === 'number' && numberDef.unit ? `${value} ${numberDef.unit}` : value }] };
  const forced = await A('PUT', `/api/v1/admin/products/${productId}/attributes`, staleBody);
  console.log('INFO  forced PUT', forced.status, JSON.stringify(forced.json).slice(0, 900), 'server version', server.rowVersion);
  await panel.getByRole('button', { name: 'Save attributes' }).click();
  await panel.getByTestId('attributes-stale').waitFor({ timeout: 30000 }).catch(async () => { console.log('INFO  no stale notice; alerts:', await panel.locator('[role=alert],[role=status]').allInnerTexts()); throw new Error('stale notice missing'); });
  r.check('[attributes] a stale save is refused with a reload notice (the change through the API succeeded first)', forced.status === 200 && (await panel.getByTestId('attributes-stale').innerText()).includes('Someone else changed this product'), String(forced.status));
  await panel.getByTestId('attributes-stale').getByRole('button', { name: 'Reload' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="attribute-row"]').length === 1, null, { timeout: 30000 });
  await panel.getByTestId('attributes-stale').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="attribute-row"]').length === 1 && !document.querySelector('[data-testid="attributes-stale"]'), null, { timeout: 30000 }).catch(() => {});
  r.check('[attributes] reload shows the server state (the API change), no stale notice', (await panel.getByTestId('attribute-row').count()) === 1 && (await panel.getByTestId('attributes-stale').count()) === 0, `rows=${await panel.getByTestId('attribute-row').count()} stale=${await panel.getByTestId('attributes-stale').count()}`);
  await panel.getByRole('button', { name: /Remove attribute row/ }).last().click();
  await panel.getByRole('button', { name: 'Save attributes' }).click();
  await panel.getByTestId('attributes-done').waitFor({ timeout: 30000 });
  r.check('[attributes] removing the last row and saving clears the set in the API', (await attrApi()).attributes.length === 0);

  // ---- documents
  const docs = page.getByTestId('documents-panel');
  await docs.scrollIntoViewIfNeeded();
  await docs.waitFor();
  const docsBefore = (await docApi()).length;
  r.check('[documents] heading counts the documents and the list matches the API', (await docs.getByRole('heading', { level: 2 }).innerText()).includes(`(${docsBefore})`) && (await docs.getByTestId('document-row').count()) === docsBefore);
  await axeCheck(page, 'product documents panel');

  await docs.getByRole('button', { name: 'Upload document' }).click();
  r.check('[documents] upload without a file says to choose one', (await docs.getByTestId('doc-problem').innerText()).includes('Choose a file first'));
  await docs.locator('#doc-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await docs.getByRole('button', { name: 'Upload document' }).click();
  r.check('[documents] a datasheet that is not a PDF is refused before anything is sent', (await docs.getByTestId('doc-problem').innerText()).includes('.pdf') && (await docApi()).length === docsBefore);

  const name = `e2e-datasheet-${Date.now() % 1000000}.pdf`;
  await docs.locator('#doc-file').setInputFiles(pdf(name));
  await docs.getByRole('button', { name: 'Upload document' }).click();
  await docs.getByTestId('doc-done').waitFor({ timeout: 60000 });
  const listed = await docApi();
  r.check('[documents] the PDF is scanned, added, listed as Clean and in the API', listed.length === docsBefore + 1 && listed.some((d) => d.fileName === name) && (await docs.getByTestId('document-row').filter({ hasText: name }).getByText('Clean').count()) === 1);

  await docs.locator('#doc-file').setInputFiles({ name: 'eicar.pdf', mimeType: 'application/pdf', buffer: Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*') });
  await docs.getByRole('button', { name: 'Upload document' }).click();
  await docs.getByTestId('doc-problem').waitFor({ timeout: 60000 });
  r.check('[documents] an infected file is refused in words and not stored', (await docs.getByTestId('doc-problem').innerText()).trim().length > 10 && (await docApi()).length === docsBefore + 1, (await docs.getByTestId('doc-problem').innerText()).slice(0, 100));

  await docs.getByRole('button', { name: `Delete ${name}` }).click();
  const dlg = page.getByRole('dialog');
  await dlg.waitFor();
  await axeCheck(page, 'delete document dialog');
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await sleep(300);
  r.check('[documents] cancelling the confirm keeps the file', (await dlg.count()) === 0 && (await docApi()).length === docsBefore + 1);
  await docs.getByRole('button', { name: `Delete ${name}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await docs.getByTestId('doc-done').filter({ hasText: 'deleted' }).waitFor({ timeout: 30000 });
  r.check('[documents] confirmed delete removes it from the page and the API', (await docApi()).length === docsBefore && (await docs.getByTestId('document-row').filter({ hasText: name }).count()) === 0);

  // ---- 360 px
  const narrow = await (await browser.newContext({ viewport: { width: 360, height: 800 } })).newPage();
  await consoleSignIn(narrow, BASE.admin);
  await narrow.goto(`${CONSOLE}/catalog/products/${productId}`, { waitUntil: 'networkidle' });
  await narrow.getByTestId('attributes-panel').waitFor({ timeout: 60000 });
  await narrow.getByTestId('documents-panel').waitFor();
  r.check('[360px] the panels fit without horizontal page scroll', await noOverflow(narrow));
  r.check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  process.exit(r.finish() ? 0 : 1);
})().catch((e) => { console.log('FAIL  unexpected error:', e); process.exit(1); });
