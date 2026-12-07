// Token Launch Radar — entry point (Node 22, standard library only).
//
// Reads the sealed snapshot, fits the model in lib/model.ts, and writes
// /output: board.json, data.js for the dashboard, dashboard/, screenshots/
// and dossier.json (built with the vendored make.fun library, last, so it
// describes exactly the files the scorer will rebuild it from).
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

function argValue(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && process.argv[at + 1]) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
}

const inputArg = argValue('input', process.env.MAKEFUN_INPUT_DIR ?? '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`radar: snapshot not found at ${inputFile}\n`);
  process.exit(2);
}
const outDir = argValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`radar: board refused by own gate check: ${issue}\n`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const writeOut = (name: string, content: string | Uint8Array): void => {
  const path = join(outDir, name);
  writeFileSync(path, content);
  chmodSync(path, 0o644);
};
writeOut('board.json', `${JSON.stringify({ rows: board })}\n`);
writeOut('data.js', dataScript(radar));

function copyPlain(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  chmodSync(to, 0o755);
  const names: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    const dst = join(to, name);
    copyFileSync(src, dst);
    chmodSync(dst, 0o644);
    names.push(name);
  }
  return names;
}

copyPlain(join(root, 'dashboard'), join(outDir, 'dashboard'));
const shots = copyPlain(join(root, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`radar: screenshots/ holds ${shots.length}, need at least 3\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
    process.stderr.write(`radar: bad screenshot name ${name}\n`);
    process.exit(1);
  }
}

writeOut('dossier.json', buildDossier(outDir, {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
}));

process.stdout.write(
  `radar: ${snapshot.protocols.length} protocols, watchlist ${snapshot.watchlist.length}, board ${board.length} rows, farm-now ${radar.kpis.farm_now}\n` +
  `radar: wrote board.json, data.js, dashboard/, screenshots/ (${shots.length}), dossier.json to ${outDir}\n`,
);
