#!/usr/bin/env node
// Agent task board: who works on what. State in board.json, view in board.html (auto-refresh).
//   node board.mjs add "<title>" --agent <agent> --model <m> --project <p> [--note <n>]   -> prints id
//     <agent>: claude|codex|agy (always shown) or studio role yapimci|tasarimci|gameplay|sistem|qa (shown when it has tasks)
//   node board.mjs set <id> --status queued|running|review|done|failed [--note <n>]
//   node board.mjs rm <id> | clear-done | list | render
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = dirname(fileURLToPath(import.meta.url));
const DATA = join(DIR, 'board.json');
const VIEW = join(DIR, 'board.html');
const CORE_AGENTS = ['claude', 'codex', 'agy'];
const ROLE_AGENTS = ['yapimci', 'tasarimci', 'gameplay', 'sistem', 'qa'];
const AGENTS = [...ROLE_AGENTS, ...CORE_AGENTS];
const STATUSES = ['queued', 'running', 'review', 'done', 'failed'];
const REFRESH_SECONDS = 5;

const load = () => (existsSync(DATA) ? JSON.parse(readFileSync(DATA, 'utf8')) : { next: 1, tasks: [] });
const save = (db) => writeFileSync(DATA, JSON.stringify(db, null, 2));
const now = () => new Date().toISOString();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function parseFlags(args) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[++i] ?? '';
    else rest.push(args[i]);
  }
  return { flags, rest };
}

function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
}

function card(t) {
  return `<div class="card ${t.status}"><div class="top"><b>#${t.id}</b><span class="st">${esc(t.status)}</span></div>
<div class="title">${esc(t.title)}</div>
<div class="meta">${esc([t.model, t.project].filter(Boolean).join(' · '))}</div>
${t.note ? `<div class="note">${esc(t.note)}</div>` : ''}
<div class="time">${fmtTime(t.started)} → ${fmtTime(t.updated)}</div></div>`;
}

// Core columns always; role columns and any unknown agent only when they have tasks.
function columns(tasks) {
  const used = new Set(tasks.map((t) => t.agent));
  const extra = [...used].filter((a) => !AGENTS.includes(a));
  return [...ROLE_AGENTS.filter((a) => used.has(a)), ...CORE_AGENTS, ...extra];
}

function render(db) {
  const cols = columns(db.tasks).map((a) => {
    const mine = db.tasks.filter((t) => t.agent === a);
    const active = mine.filter((t) => t.status === 'running').length;
    return `<section><h2>${a} <small>${active} running · ${mine.length} total</small></h2>${mine.map(card).join('') || '<p class="empty">idle</p>'}</section>`;
  }).join('');
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta http-equiv="refresh" content="${REFRESH_SECONDS}">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Agent Board</title>
<style>
:root{--bg:#f6f6f4;--fg:#1c1c1a;--card:#fff;--line:#ddd;--mut:#777;--run:#b7791f;--rev:#2b6cb0;--done:#2f855a;--fail:#c53030}
@media(prefers-color-scheme:dark){:root{--bg:#161614;--fg:#eee;--card:#222220;--line:#383835;--mut:#999}}
body{margin:0;padding:16px;background:var(--bg);color:var(--fg);font:14px system-ui,sans-serif}
h1{font-size:16px;margin:0 0 12px}h1 small{color:var(--mut);font-weight:400}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
h2{font-size:14px;margin:0 0 8px;text-transform:uppercase;letter-spacing:.04em}h2 small{color:var(--mut);text-transform:none;letter-spacing:0;font-weight:400}
.card{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--line);border-radius:6px;padding:8px 10px;margin-bottom:8px}
.card.running{border-left-color:var(--run)}.card.review{border-left-color:var(--rev)}.card.done{border-left-color:var(--done);opacity:.7}.card.failed{border-left-color:var(--fail)}
.top{display:flex;justify-content:space-between}.st{font-size:12px;color:var(--mut)}.title{margin:4px 0}
.meta,.time{font-size:12px;color:var(--mut)}.note{font-size:12px;margin-top:4px}.empty{color:var(--mut)}
</style></head><body><h1>Agent Board <small>güncellendi ${fmtTime(now())} · ${REFRESH_SECONDS}s'de bir yenilenir</small></h1><main>${cols}</main></body></html>`;
  writeFileSync(VIEW, html);
}

const [cmd, ...args] = process.argv.slice(2);
const { flags, rest } = parseFlags(args);
const db = load();

if (cmd === 'add') {
  if (!rest[0]) throw new Error('title required');
  if (!AGENTS.includes(flags.agent)) throw new Error(`--agent must be one of ${AGENTS.join('|')}`);
  const task = { id: db.next, title: rest[0], agent: flags.agent, model: flags.model ?? '', project: flags.project ?? '', note: flags.note ?? '', status: 'running', started: now(), updated: now() };
  db.next += 1;
  db.tasks.push(task);
  save(db);
  console.log(task.id);
} else if (cmd === 'set') {
  const task = db.tasks.find((t) => t.id === Number(rest[0]));
  if (!task) throw new Error(`no task ${rest[0]}`);
  if (flags.status && !STATUSES.includes(flags.status)) throw new Error(`--status must be one of ${STATUSES.join('|')}`);
  Object.assign(task, { ...(flags.status && { status: flags.status }), ...(flags.note !== undefined && { note: flags.note }), updated: now() });
  save(db);
} else if (cmd === 'rm') {
  db.tasks = db.tasks.filter((t) => t.id !== Number(rest[0]));
  save(db);
} else if (cmd === 'clear-done') {
  db.tasks = db.tasks.filter((t) => t.status !== 'done');
  save(db);
} else if (cmd === 'list') {
  for (const t of db.tasks) console.log(`#${t.id} [${t.agent}/${t.status}] ${t.title}`);
} else if (cmd !== 'render') {
  throw new Error('usage: add | set | rm | clear-done | list | render');
}
render(load());
