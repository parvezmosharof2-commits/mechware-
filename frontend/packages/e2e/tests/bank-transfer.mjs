// E3.5 bank transfer payment, web and console. Web (EN + BN, 1280 and 360 px): the checkout review has "Bank transfer" preselected,
// the order is placed with payment method bank_transfer, the confirmation page and the order detail both show the instructions from the
// API (reference = order number, amount, pay-by date, the bank rows), axe 0, no horizontal overflow. Console: finance A records the receipt
// on /payments/bank-transfers (empty form refused in words, then a valid one), the recorder cannot verify (disabled with the four-eyes
// reason), finance B verifies with an authenticator code and the order becomes Confirmed; a second receipt is rejected with a reason and
// the order goes back to "waiting for a receipt"; the buyer's instructions follow ("we are checking" / unpaid again).
// SCRATCH DB only (E2E_SQL_CMD against mw_*), the API started with Payments__BankTransfer__{AccountName,AccountNumber,BankName,Branch,
// RoutingNumber} set (the demo has none). Set E2E_BANK_TRANSFER=1 to run. E2E_WEB_URL, E2E_CONSOLE_URL, E2E_API_URL as usual.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WEB, CONSOLE, USERS, apiCall, apiLogin, launch } from './lib.mjs';
import { PEOPLE as BASE, VARIANT_A, axeCheck, freshCode, noOverflow, r, requireScratch, sleep } from './returns-lib.mjs';

if (process.env.E2E_BANK_TRANSFER !== '1') {
  console.log('SKIP  bank transfer E2E (set E2E_BANK_TRANSFER=1 to run it)');
  process.exit(0);
}
requireScratch();

const here = dirname(fileURLToPath(import.meta.url));
const MSG = { en: JSON.parse(readFileSync(resolve(here, '../../../apps/web/src/messages/en.json'), 'utf8')), bn: JSON.parse(readFileSync(resolve(here, '../../../apps/web/src/messages/bn.json'), 'utf8')) };
const FINANCE_A = BASE.finance;
const FINANCE_B = { ...BASE.finance, email: 'finance.b.e2e@mechware.com.bd' };
const BANK = { accountName: 'MECHWARE Test Ltd', accountNumber: '1234567890123', bankName: 'Scratch Bank', branch: 'Gulshan', routingNumber: '123456789' };

const buyer = await apiLogin(USERS.buyer);
const call = (method, path, body) => apiCall(buyer, method, path, body);
const placed = [];
const cancelPlaced = async () => { for (const id of placed.splice(0)) await call('POST', `/api/v1/orders/${id}/cancel`, { reason: 'e2e cleanup' }); };

async function ensureAddress() {
  const list = (await call('GET', '/api/v1/users/me/addresses')).json.data ?? [];
  if (list.length > 0) return list[0].id;
  const made = await call('POST', '/api/v1/users/me/addresses', { label: 'E2E Depot', recipientName: 'Test Receiver', phone: '+8801712345678', line1: 'Plot 9, Test Road', division: 'Dhaka', district: 'Dhaka', upazila: 'Savar', isDefaultShipping: true, isDefaultBilling: true });
  return made.json.data.id;
}
async function fillCart() {
  await call('DELETE', '/api/v1/cart');
  await call('POST', '/api/v1/cart/items', { variantId: VARIANT_A, quantity: 2 });
}
async function placeViaApi(addressId) {
  const res = await fetch(`${process.env.E2E_API_URL ?? 'http://localhost:5000'}/api/v1/orders`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${buyer}`, 'idempotency-key': `e2e-bt-${Date.now()}-${placed.length}` },
    body: JSON.stringify({ lines: [{ variantId: VARIANT_A, quantity: 2 }], shippingAddressId: addressId, paymentMethod: 'bank_transfer' })
  });
  const body = await res.json();
  if (res.status !== 201 && res.status !== 200) throw new Error(`placing failed ${res.status} ${JSON.stringify(body)}`);
  placed.push(body.data.orderId);
  return body.data.orderId;
}

async function webSignIn(page, prefix) {
  const auth = MSG[prefix ? 'bn' : 'en'].Auth;
  await page.goto(`${WEB}${prefix}/auth/login?returnTo=${encodeURIComponent(prefix + '/checkout')}`, { waitUntil: 'networkidle' });
  await page.getByLabel(auth.emailOrPhoneLabel).fill(USERS.buyer.email);
  await page.locator('#auth-pw').fill(USERS.buyer.password);
  await page.locator('form').getByRole('button', { name: auth.signInButton, exact: true }).click();
  await page.waitForURL(new RegExp(`${prefix}/checkout`), { timeout: 60000 });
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

async function panelChecks(page, tag, lname, order, instr) {
  const t = MSG[lname].Orders;
  const panel = page.getByTestId('bank-transfer');
  await panel.waitFor({ timeout: 30000 });
  r.check(`[${tag}] instructions panel has its title`, (await panel.getByRole('heading', { name: t.btTitle }).count()) === 1);
  r.check(`[${tag}] reference is the order number`, (await panel.getByTestId('bt-reference').innerText()).trim() === instr.paymentReference && instr.paymentReference === order.orderNumber, instr.paymentReference);
  r.check(`[${tag}] amount and pay-by date are shown`, (await panel.getByTestId('bt-amount').innerText()).trim().length > 0 && (await panel.getByTestId('bt-pay-by').innerText()).trim().length > 0);
  const text = await panel.innerText();
  r.check(`[${tag}] all five bank rows come from the API`, Object.values(BANK).every((v) => text.includes(v)));
  r.check(`[${tag}] bank row labels are translated`, [t.btAccountName, t.btAccountNumber, t.btBankName, t.btBranch, t.btRoutingNumber].every((l) => text.includes(l)));
  r.check(`[${tag}] no horizontal overflow`, await noOverflow(page));
}

(async () => {
  const addressId = await ensureAddress();
  const browser = await launch();

  // ---- web: place through the checkout UI, EN 1280 and BN 360
  for (const [lname, prefix, width] of [['en', '', 1280], ['bn', '/bn', 360]]) {
    const m = MSG[lname].Checkout;
    const tag = `web ${lname} ${width}px`;
    const page = await (await browser.newContext({ viewport: { width, height: 900 }, locale: lname === 'bn' ? 'bn-BD' : 'en-US' })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 100)));
    await fillCart();
    await webSignIn(page, prefix);
    await page.getByRole('heading', { level: 2, name: m.deliveryAddress }).waitFor();
    await page.locator('input[name="address"]').first().check();
    await page.getByRole('button', { name: m.continueToReview }).click();
    await page.getByRole('heading', { level: 2, name: m.summary }).waitFor();
    await page.waitForFunction((q) => !document.body.innerText.includes(q), m.quoting, { timeout: 30000 });
    const radio = page.locator('input[name="payment-method"]');
    r.check(`[${tag}] review offers bank transfer and it is preselected`, (await radio.count()) === 1 && (await radio.isChecked()) && (await page.getByText(m.payBankTransfer, { exact: true }).count()) === 1);
    await axeCheck(page, `${tag} /checkout review with payment choice`);
    let body = null;
    page.on('request', (rq) => { if (rq.method() === 'POST' && /\/api\/v1\/orders$/.test(new URL(rq.url()).pathname)) body = rq.postData(); });
    await page.getByRole('button', { name: m.placeOrder, exact: true }).click();
    await page.waitForURL(/checkout\/confirmation/, { timeout: 30000 });
    const orderId = new URL(page.url()).searchParams.get('id');
    placed.push(orderId);
    r.check(`[${tag}] the order request carries paymentMethod bank_transfer`, !!body && JSON.parse(body).paymentMethod === 'bank_transfer', String(body).slice(0, 120));
    const order = (await call('GET', `/api/v1/orders/${orderId}`)).json.data;
    const instr = (await call('GET', `/api/v1/orders/${orderId}/payment/bank-transfer`)).json.data;
    r.check(`[${tag}] API: order is unpaid by bank transfer and the instructions are awaiting a transfer`, order.status === 'pending_payment' && order.paymentMethod === 'bank_transfer' && instr.status === 'awaiting_bank_transfer');
    await panelChecks(page, `${tag} confirmation`, lname, order, instr);
    await axeCheck(page, `${tag} /checkout/confirmation with instructions`);
    await page.goto(`${WEB}${prefix}/account/orders/${encodeURIComponent(order.orderNumber)}`, { waitUntil: 'networkidle' });
    await panelChecks(page, `${tag} order detail`, lname, order, instr);
    await axeCheck(page, `${tag} order detail with instructions`);
    r.check(`[${tag}] no page errors`, errors.length === 0, errors.join(' | '));
    await page.context().close();
    await cancelPlaced();
  }

  // ---- console: record, four-eyes, verify; record, reject
  const toVerify = await placeViaApi(addressId);
  const toReject = await placeViaApi(addressId);
  const numberOf = async (id) => (await call('GET', `/api/v1/orders/${id}`)).json.data.orderNumber;
  const numVerify = await numberOf(toVerify);
  const numReject = await numberOf(toReject);

  const a = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errs = [];
  a.on('pageerror', (e) => errs.push(e.message.slice(0, 100)));
  await consoleSignIn(a, FINANCE_A);
  await a.goto(`${CONSOLE}/payments/bank-transfers`, { waitUntil: 'networkidle' });
  await a.getByRole('heading', { level: 2, name: /Waiting for a receipt/ }).waitFor({ timeout: 30000 });
  const rowOf = (page, queue, num) => page.getByTestId(queue).locator('tr', { hasText: num });
  r.check('[console] both new orders wait for a receipt', (await rowOf(a, 'record-queue', numVerify).count()) === 1 && (await rowOf(a, 'record-queue', numReject).count()) === 1);
  await axeCheck(a, 'console bank transfers queue');

  // empty form refused in words, nothing recorded
  await rowOf(a, 'record-queue', numVerify).getByRole('button', { name: 'Record receipt' }).click();
  const dlg = a.getByRole('dialog');
  await dlg.getByLabel('Amount received', { exact: false }).fill('');
  await dlg.getByRole('button', { name: 'Record receipt' }).click();
  await sleep(500);
  r.check('[console] an empty form is refused in words and the dialog stays open', (await dlg.count()) === 1 && (await dlg.locator('[role=alert], p.text-fault, .text-fault').count()) >= 1);
  await axeCheck(a, 'console record receipt dialog');

  const total = (await call('GET', `/api/v1/orders/${toVerify}`)).json.data.grandTotalMinor;
  const amountText = (total / 100).toFixed(2);
  const ref = `BT-${Date.now() % 1000000}`;
  await dlg.getByLabel('Amount received', { exact: false }).fill(amountText);
  await dlg.getByLabel('Bank reference').fill(ref);
  await dlg.getByRole('button', { name: 'Record receipt' }).click();
  await a.getByTestId('transfer-notice').waitFor({ timeout: 30000 });
  r.check('[console] receipt recorded: notice names the next person, row moves to the verify queue', (await a.getByTestId('transfer-notice').innerText()).includes('A different staff member must now verify') && (await rowOf(a, 'verify-queue', numVerify).count()) === 1 && (await rowOf(a, 'record-queue', numVerify).count()) === 0);
  const own = rowOf(a, 'verify-queue', numVerify);
  r.check('[console] the recorder cannot verify or reject: buttons disabled with the four-eyes reason', (await own.getByRole('button', { name: 'Verify', exact: true }).isDisabled()) && (await own.getByRole('button', { name: 'Reject', exact: true }).isDisabled()) && (await own.getByTestId('four-eyes-hint').innerText()).trim().length > 10);
  const instrAfterRecord = (await call('GET', `/api/v1/orders/${toVerify}/payment/bank-transfer`)).json.data;
  r.check('[console] buyer API now says the transfer is being checked', instrAfterRecord.status !== 'awaiting_bank_transfer', instrAfterRecord.status);

  // finance B verifies with a code
  const b = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await consoleSignIn(b, FINANCE_B);
  await b.goto(`${CONSOLE}/payments/bank-transfers`, { waitUntil: 'networkidle' });
  await rowOf(b, 'verify-queue', numVerify).waitFor({ timeout: 30000 });
  await rowOf(b, 'verify-queue', numVerify).getByRole('button', { name: 'Verify', exact: true }).click();
  const stepUp = b.getByRole('dialog');
  await stepUp.getByLabel('Authenticator code').waitFor();
  await axeCheck(b, 'console verify step-up dialog');
  await stepUp.getByLabel('Authenticator code').fill(await freshCode(FINANCE_B));
  await stepUp.getByRole('button', { name: 'Verify', exact: true }).click();
  await b.getByTestId('transfer-notice').waitFor({ timeout: 30000 });
  r.check('[console] second person verifies: notice says the order is confirmed', (await b.getByTestId('transfer-notice').innerText()).includes(`Order ${numVerify} is confirmed`));
  const confirmed = (await call('GET', `/api/v1/orders/${toVerify}`)).json.data;
  const instrPaid = (await call('GET', `/api/v1/orders/${toVerify}/payment/bank-transfer`)).json.data;
  r.check('[console] API: order is Confirmed and the buyer sees it as paid', confirmed.status === 'confirmed' && instrPaid.status === 'paid', `${confirmed.status}/${instrPaid.status}`);

  // record then reject
  await a.reload({ waitUntil: 'networkidle' });
  await rowOf(a, 'record-queue', numReject).getByRole('button', { name: 'Record receipt' }).click();
  const total2 = (await call('GET', `/api/v1/orders/${toReject}`)).json.data.grandTotalMinor;
  await a.getByRole('dialog').getByLabel('Amount received', { exact: false }).fill((total2 / 100).toFixed(2));
  await a.getByRole('dialog').getByLabel('Bank reference').fill(`BT-R-${Date.now() % 1000000}`);
  await a.getByRole('dialog').getByRole('button', { name: 'Record receipt' }).click();
  await a.getByTestId('transfer-notice').waitFor({ timeout: 30000 });
  await b.reload({ waitUntil: 'networkidle' });
  await rowOf(b, 'verify-queue', numReject).getByRole('button', { name: 'Reject', exact: true }).click();
  const rejectDlg = b.getByRole('dialog');
  await rejectDlg.getByLabel('Reason', { exact: false }).fill('abc');
  await rejectDlg.getByRole('button', { name: 'Reject receipt' }).click();
  await sleep(500);
  r.check('[console] a too-short reason is refused and nothing is rejected', (await rejectDlg.count()) === 1);
  await rejectDlg.getByLabel('Reason', { exact: false }).fill('Wrong amount on the statement');
  await rejectDlg.getByRole('button', { name: 'Reject receipt' }).click();
  await b.getByTestId('transfer-notice').waitFor({ timeout: 30000 });
  const instrRej = (await call('GET', `/api/v1/orders/${toReject}/payment/bank-transfer`)).json.data;
  await rowOf(b, 'record-queue', numReject).waitFor({ timeout: 15000 }).catch(() => undefined);
  r.check('[console] rejected: order is unpaid again and shows "Last receipt rejected" in the record queue, gone from the verify queue', instrRej.status === 'awaiting_bank_transfer' && (await rowOf(b, 'record-queue', numReject).count()) === 1 && (await rowOf(b, 'record-queue', numReject).getByText('Last receipt rejected').count()) >= 1 && (await rowOf(b, 'verify-queue', numReject).count()) === 0, instrRej.status);

  r.check('[console] no page errors', errs.length === 0, errs.join(' | '));
  await cancelPlaced();
  await browser.close();
  process.exit(r.finish() ? 0 : 1);
})().catch(async (e) => { console.log('FAIL  unexpected error:', e); await cancelPlaced().catch(() => undefined); process.exit(1); });
