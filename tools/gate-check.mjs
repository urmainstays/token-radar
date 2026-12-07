// Gate simulator — replicates the 7 sealed scorer checks against out/.
// Run after main.ts:  node tools/gate-check.mjs
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from '../vendor/makefun-board.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'out');
const snap = JSON.parse(readFileSync(process.env.SNAPSHOT_PATH ?? join(root, '..', 'token-radar-kit', 'token-radar-01-kit', 'input', 'snapshot.json'), 'utf8'));
const results = [];
const check = (name, ok, detail) => results.push({ name, ok, detail });

// 1 dashboard_files
const dashDir = join(out, 'dashboard');
const dashFiles = existsSync(dashDir) ? readdirSync(dashDir) : [];
let dashBytes = 0, netRef = null;
for (const f of dashFiles) {
  const p = join(dashDir, f);
  dashBytes += statSync(p).size;
  const txt = readFileSync(p, 'utf8');
  if (/https?:\/\//.test(txt)) netRef = f;
}
check('dashboard_files', dashFiles.includes('index.html') && dashFiles.some((f) => f.endsWith('.css')) && dashFiles.some((f) => f.endsWith('.js')) && dashFiles.length <= 400 && dashBytes <= 4_194_304 && netRef === null, `${dashFiles.length} files, ${dashBytes} bytes, network ref: ${netRef}`);

// 2 board_file + 3 sorted + 4 coverage + 5 farm_steps
const boardRaw = readFileSync(join(out, 'board.json'));
const board = JSON.parse(boardRaw.toString('utf8'));
const rows = board.rows;
const slugs = new Set(snap.protocols.map((p) => p.slug));
let boardOk = Array.isArray(rows) && rows.length >= 100 && rows.length <= 4000 && boardRaw.length <= 8 * 1024 * 1024;
for (const r of rows) {
  if (!slugs.has(r.slug) || !r.name || !Number.isInteger(r.rank) || r.rank <= 0 || !Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14 || !Array.isArray(r.farm_steps)) boardOk = false;
}
if (new Set(rows.map((r) => r.implied_value_usd)).size <= 1) boardOk = false;
check('board_file', boardOk, `${rows.length} rows, ${boardRaw.length} bytes`);
let sorted = true;
rows.forEach((r, i) => { if (r.rank !== i + 1) sorted = false; if (i > 0 && rows[i - 1].implied_value_usd < r.implied_value_usd) sorted = false; });
check('sorted_by_value', sorted, 'ranks 1..N, values non-increasing');
const rowSlugs = new Set(rows.map((r) => r.slug));
const missing = snap.watchlist.filter((s) => !rowSlugs.has(s));
check('coverage', missing.length === 0, `watchlist ${snap.watchlist.length - missing.length}/${snap.watchlist.length}`);
let stepsOk = true, badStep = '';
for (const r of rows) {
  if (r.farm_steps.length < 3 || r.farm_steps.length > 12) { stepsOk = false; badStep = r.slug; }
  for (const s of r.farm_steps) { const t = s.trim(); if (t.length < 20 || t.length > 600) { stepsOk = false; badStep = `${r.slug}:${t.length}`; } }
}
check('farm_steps', stepsOk, badStep || 'all rows 3-12 steps, 20-600 chars');

// 6 screenshots
const shotDir = join(out, 'screenshots');
const shots = readdirSync(shotDir).filter((f) => !f.startsWith('.'));
let shotsOk = shots.length >= 3 && shots.length <= 4;
const shotInfo = [];
for (const f of shots) {
  const buf = readFileSync(join(shotDir, f));
  let w = 0, h = 0, kind = '';
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    kind = 'jpeg';
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xc3) { h = buf.readUInt16BE(i + 5); w = buf.readUInt16BE(i + 7); break; }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  } else if (buf[0] === 0x89 && buf[1] === 0x50) { kind = 'png'; w = buf.readUInt32BE(16); h = buf.readUInt32BE(20); }
  const long = Math.max(w, h), short = Math.min(w, h);
  shotInfo.push(`${f} ${kind} ${w}x${h} ${buf.length}B`);
  if (!kind || buf.length > 524_288 || long > 1440 || short < 800) shotsOk = false;
}
check('screenshots', shotsOk, shotInfo.join('; '));

// 7 dossier_matches
const expected = buildDossier(out, { text_max_bytes: 65_536 });
const actual = readFileSync(join(out, 'dossier.json'));
check('dossier_matches', Buffer.from(expected).equals(actual) && actual.length <= 1.5 * 1024 * 1024, `dossier ${actual.length} bytes, byte-equal: ${Buffer.from(expected).equals(actual)}`);

let all = true;
for (const r of results) { console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} — ${r.detail}`); if (!r.ok) all = false; }
console.log(all ? 'GATE 7/7' : 'GATE FAILED');
process.exit(all ? 0 : 1);
