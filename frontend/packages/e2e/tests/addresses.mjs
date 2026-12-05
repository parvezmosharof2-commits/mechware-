// A1.2 address book (/account/addresses): signed-out state, list from the API, add (required errors, non-BD mobile refused, division ->
// district -> upazila cascade, a real save), edit, make default shipping / billing (chips follow, the old default loses it), delete with a
// confirm that can be cancelled, axe 0, no horizontal overflow, EN at 1280 px and BN at 360 px. The API is the oracle.
// SCRATCH DB (the buyer account gets and loses addresses). Needs the API with the demo accounts and the web app built against it.
// Set E2E_ADDRESSES=1 to run. E2E_WEB_URL, E2E_API_URL as usual.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WEB, USERS, apiCall, apiLogin, launch } from './lib.mjs';
import { axeCheck, noOverflow, r } from './returns-lib.mjs';

if (process.env.E2E_ADDRESSES !== '1') {
  console.log('SKIP  addresses E2E (set E2E_ADDRESSES=1 to run it)');
  process.exit(0);
}

const here = dirname(fileURLToPath(import.meta.url));
const MSG = {
  en: JSON.parse(readFileSync(resolve(here, '../../../apps/web/src/messages/en.json'), 'utf8')),
  bn: JSON.parse(readFileSync(resolve(here, '../../../apps/web/src/messages/bn.json'), 'utf8'))
};
const buyer = await apiLogin(USERS.buyer);
const call = (method, path, body) => apiCall(buyer, method, path, body);
const list = async () => (await call('GET', '/api/v1/users/me/addresses')).json.data ?? [];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const byLabel = (page, text) => page.getByLabel(new RegExp(`^${escapeRe(text)}\\*?$`));
const created = [];

async function signIn(page, prefix) {
  const auth = MSG[prefix ? 'bn' : 'en'].Auth;
  await page.goto(`${WEB}${prefix}/auth/login?returnTo=${encodeURIComponent(prefix + '/account/addresses')}`, { waitUntil: 'networkidle' });
  await page.getByLabel(auth.emailOrPhoneLabel).fill(USERS.buyer.email);
  await page.locator('#auth-pw').fill(USERS.buyer.password);
  await page.locator('form').getByRole('button', { name: auth.signInButton, exact: true }).click();
  await page.waitForURL(new RegExp(`${prefix}/account/addresses`), { timeout: 60000 });
}

(async () => {
  const browser = await launch();

  // Signed out: a sign-in prompt (or the sign-in page), never the book and never an error
  {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${WEB}/account/addresses`, { waitUntil: 'networkidle' });
    const bounced = /\/auth\/login/.test(page.url());
    r.check('signed out: /account/addresses asks for sign-in', bounced || (await page.getByText(MSG.en.Addresses.signIn).count()) === 1, page.url());
    await page.context().close();
  }

  for (const [lname, prefix, width] of [['en', '', 1280], ['bn', '/bn', 360]]) {
    const t = MSG[lname].Addresses;
    const c = MSG[lname].Checkout;
    const tag = `${lname} ${width}px`;
    const run = Date.now() % 1000000;
    const label = `E2E Plant ${run}`;
    const renamed = `${label} B`;
    const page = await (await browser.newContext({ viewport: { width, height: 900 }, locale: lname === 'bn' ? 'bn-BD' : 'en-US' })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 100)));
    await signIn(page, prefix);
    await page.getByRole('heading', { level: 1, name: t.title }).waitFor();
    await page.locator('main li, main [data-testid], main button').first().waitFor({ timeout: 30000 });
    r.check(`[${tag}] page is noindex and lists the saved addresses from the API`, (await page.locator('meta[name="robots"][content*="noindex"]').count()) === 1 && (await page.locator('main li h2').count()) === (await list()).length);
    await axeCheck(page, `${tag} /account/addresses list`);

    // Add: required errors, a non-BD mobile, then a real save through the cascade
    await page.getByRole('button', { name: t.add }).first().click();
    await page.getByRole('button', { name: c.saveAddress }).click();
    r.check(`[${tag}] empty form shows the required errors`, (await page.getByText(c.required).count()) >= 4);
    await byLabel(page, c.fieldLabel).fill(label);
    await byLabel(page, c.fieldRecipient).fill('Test Receiver');
    await byLabel(page, c.fieldPhone).fill('12345');
    await byLabel(page, c.fieldLine1).fill('Plot 9, Test Road');
    await page.locator('#addr-division').selectOption({ index: 1 });
    await page.waitForFunction(() => document.querySelectorAll('#addr-district option').length > 1);
    await page.locator('#addr-district').selectOption({ index: 1 });
    await page.waitForTimeout(1500);
    if ((await page.locator('#addr-upazila option').count()) > 1) await page.locator('#addr-upazila').selectOption({ index: 1 });
    else await byLabel(page, c.fieldUpazila).fill('Test Upazila');
    await page.getByRole('button', { name: c.saveAddress }).click();
    r.check(`[${tag}] a non-Bangladeshi mobile is refused in words`, (await page.getByText(c.invalidPhone).count()) >= 1);
    await axeCheck(page, `${tag} address form with errors`);
    await byLabel(page, c.fieldPhone).fill('01712345678');
    const before = (await list()).length;
    await page.getByRole('button', { name: c.saveAddress }).click();
    await page.getByRole('heading', { level: 2, name: label }).waitFor({ timeout: 30000 });
    const mine = (await list()).find((a) => a.label === label);
    if (mine) created.push(mine.id);
    r.check(`[${tag}] new address is saved and listed`, !!mine && (await list()).length === before + 1 && (await page.locator('main li h2').count()) === before + 1);

    const card = page.locator('main li', { has: page.getByRole('heading', { level: 2, name: label, exact: true }) });
    // Edit
    await card.getByRole('button', { name: t.edit }).click();
    await byLabel(page, c.fieldLabel).fill(renamed);
    await page.getByRole('button', { name: c.saveAddress }).click();
    await page.getByRole('heading', { level: 2, name: renamed, exact: true }).waitFor({ timeout: 30000 });
    r.check(`[${tag}] edit saves the new name`, (await list()).some((a) => a.id === mine?.id && a.label === renamed));
    const card2 = page.locator('main li', { has: page.getByRole('heading', { level: 2, name: renamed, exact: true }) });

    // Defaults
    await card2.getByRole('button', { name: t.makeShipping }).click();
    await card2.getByText(t.defaultShipping, { exact: true }).waitFor({ timeout: 30000 });
    await card2.getByRole('button', { name: t.makeBilling }).click();
    await card2.getByText(t.defaultBilling, { exact: true }).waitFor({ timeout: 30000 });
    const after = await list();
    r.check(`[${tag}] default shipping and billing moved to this address, and only to it`, after.filter((a) => a.isDefaultShipping).length === 1 && after.filter((a) => a.isDefaultBilling).length === 1 && after.find((a) => a.id === mine?.id)?.isDefaultShipping === true && after.find((a) => a.id === mine?.id)?.isDefaultBilling === true);
    r.check(`[${tag}] the chips and the "make default" buttons follow`, (await page.locator('main li').getByText(t.defaultShipping, { exact: true }).count()) === 1 && (await card2.getByRole('button', { name: t.makeShipping }).count()) === 0);
    r.check(`[${tag}] no horizontal overflow`, await noOverflow(page));
    await axeCheck(page, `${tag} /account/addresses with defaults`);

    // Delete: cancel first, then confirm
    await card2.getByRole('button', { name: t.delete }).click();
    const confirmBox = card2.getByRole('alertdialog');
    await confirmBox.waitFor();
    await axeCheck(page, `${tag} delete confirmation`);
    await confirmBox.getByRole('button', { name: t.cancel }).click();
    r.check(`[${tag}] cancelling the confirm keeps the address`, (await confirmBox.count()) === 0 && (await list()).some((a) => a.id === mine?.id));
    await card2.getByRole('button', { name: t.delete }).click();
    await confirmBox.getByRole('button', { name: t.confirmDelete }).click();
    await page.getByRole('heading', { level: 2, name: renamed, exact: true }).waitFor({ state: 'detached', timeout: 30000 });
    r.check(`[${tag}] confirmed delete removes it from the page and the API`, !(await list()).some((a) => a.id === mine?.id));
    r.check(`[${tag}] no page errors`, errors.length === 0, errors.join(' | '));
    await page.context().close();
  }

  for (const id of created) await call('DELETE', `/api/v1/users/me/addresses/${id}`).catch(() => undefined);
  await browser.close();
  process.exit(r.finish() ? 0 : 1);
})().catch((e) => { console.log('FAIL  unexpected error:', e); process.exit(1); });
