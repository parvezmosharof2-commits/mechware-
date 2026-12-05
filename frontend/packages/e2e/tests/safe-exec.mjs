// Shared helpers for the e2e scripts: run the scratch-database command without a shell, and build URL regexes safely.
import { execFileSync } from 'node:child_process';

/**
 * Splits a command line into the program and its arguments ("docker exec -i db psql -d 'mw e2e'" ->
 * ["docker", "exec", "-i", "db", "psql", "-d", "mw e2e"]). Single and double quotes group; no shell expansion at all.
 */
export function splitCommand(line) {
  const out = [];
  let cur = '', quote = null, any = false;
  for (const ch of line) {
    if (quote) { if (ch === quote) quote = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; any = true; continue; }
    if (/\s/.test(ch)) { if (any) { out.push(cur); cur = ''; any = false; } continue; }
    cur += ch; any = true;
  }
  if (quote) throw new Error('E2E_SQL_CMD has an unclosed quote');
  if (any) out.push(cur);
  return out;
}

/**
 * Runs SQL through E2E_SQL_CMD (e.g. `docker exec -i mechware-postgres psql -U mechware -d mw_e2e -v ON_ERROR_STOP=1 -q -t -A`),
 * a command against a scratch database. The command is split into arguments and started without a shell, so nothing in it
 * (or in the SQL, which goes to stdin) is interpreted by a shell.
 */
export function runSql(text) {
  const line = process.env.E2E_SQL_CMD;
  if (!line || !/mw_/.test(line)) throw new Error('E2E_SQL_CMD must be a command against a scratch database (mw_*)');
  const [file, ...args] = splitCommand(line);
  return execFileSync(file, args, { input: text, encoding: 'utf8' });
}

/** Every regular-expression meta character escaped (also "/"), for building a URL pattern from a path. */
export const escapeRegExp = (s) => String(s).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
