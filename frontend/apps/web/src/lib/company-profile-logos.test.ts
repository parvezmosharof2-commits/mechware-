import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { COMPANIES } from './company-profile.ts';
import { clientInitials, clientLogo, logoKey } from './company-profile-logos.ts';

const publicDir = fileURLToPath(new URL('../../public', import.meta.url));

test('client logos: every built-in client either has a logo file on disk or falls back to initials', () => {
  let withLogo = 0;
  for (const name of COMPANIES) {
    const logo = clientLogo(name);
    if (!logo) {
      assert.match(clientInitials(name), /^[A-Z0-9]{1,2}$/, name);
      continue;
    }
    withLogo++;
    assert.ok(existsSync(publicDir + logo.src), `${name}: ${logo.src} missing`);
    assert.ok(logo.width > 0 && logo.height > 0 && logo.height <= 96);
  }
  assert.ok(withLogo >= 14);
});

test('client logos: match the console name regardless of case, spaces and punctuation', () => {
  assert.equal(clientLogo('  incepta ')?.src, '/company-profile/clients/incepta.webp');
  assert.equal(clientLogo('PRAN RFL GROUP')?.src, '/company-profile/clients/pran-rfl.webp');
  assert.equal(clientLogo('Unknown Ltd'), undefined);
  assert.equal(logoKey('Square Food & Beverage'), 'squarefoodbeverage');
});

test('client initials', () => {
  assert.equal(clientInitials('Mamun Group'), 'MG');
  assert.equal(clientInitials('MH Group'), 'MH');
  assert.equal(clientInitials('Total Food'), 'TF');
  assert.equal(clientInitials('Bangladesh Blade Factory'), 'BB');
});
