// node tests/cli.test.mjs  (rode numa pasta em que o Playwright esteja instalado)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-guardian-'));
// Fora do projeto, como em ~/.claude: o Playwright tem de vir da pasta atual
const scanner = path.join(tmp, 'dom-layout-audit.mjs');
fs.copyFileSync(path.join(here, '../skills/ui-guardian/scripts/dom-layout-audit.mjs'), scanner);

const seen = [];
const server = http.createServer((req, res) => {
  if (!req.url.includes('favicon')) seen.push({ url: req.url, cookie: req.headers.cookie || '' });
  res.setHeader('content-type', 'text/html');
  res.end('<!DOCTYPE html><meta name="viewport" content="width=device-width"><p>ok</p>');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const run = (...args) =>
  new Promise((resolve) => {
    let output = '';
    const child = spawn(process.execPath, [scanner, base, `--out-dir=${path.join(tmp, 'a=b')}`, ...args]);
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => resolve({ code, output }));
  });

let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
};

const state = path.join(tmp, 'state.json');
fs.writeFileSync(state, JSON.stringify({
  cookies: [{ name: 'sid', value: 'demo', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }],
  origins: [],
}));
const ok = await run('--routes=/sheet?view=seen&x=1,/b', `--storage-state=${state}`);
check(ok.code === 0, 'acha o Playwright do projeto mesmo instalado fora dele');
check(seen.some((s) => s.url === '/sheet?view=seen&x=1') && seen.some((s) => s.url === '/b'), 'mantém o endereço inteiro quando ele tem "="');
check(fs.existsSync(path.join(tmp, 'a=b', 'report.json')), 'mantém a pasta de saída inteira quando ela tem "="');
check(seen.length > 0 && seen.every((s) => s.cookie.includes('sid=demo')), 'abre as telas com a sessão de --storage-state');

seen.length = 0;
const missing = await run(`--storage-state=${path.join(tmp, 'nao-existe.json')}`);
check(missing.code === 2 && /storage-state/.test(missing.output) && seen.length === 0, 'arquivo de sessão ausente para com erro claro');

server.close();
fs.rmSync(tmp, { recursive: true });
process.exit(failed ? 1 : 0);
