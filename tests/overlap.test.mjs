// node tests/overlap.test.mjs [caminho-do-scanner]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const scanner = process.argv[2] || path.join(here, '../skills/ui-guardian/scripts/dom-layout-audit.mjs');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-guardian-'));
const run = spawnSync(process.execPath, [scanner, `--routes=${pathToFileURL(path.join(here, 'overlap.html'))}`, `--out-dir=${out}`], { encoding: 'utf8' });
const reportFile = path.join(out, 'report.json');
if (!fs.existsSync(reportFile)) {
  console.error(run.stderr || run.stdout);
  process.exit(2);
}
const { issues } = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
fs.rmSync(out, { recursive: true });

let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
};
for (const viewport of ['mobile', 'desktop']) {
  const hits = issues.filter((i) => i.viewport === viewport && i.type === 'ELEMENT_OVERLAP_COLLISION').map((i) => i.detail);
  const has = (text) => hits.some((d) => d.includes(text));
  check(!has('ok-tab'), `${viewport}: destaque atrás da aba ativa é ignorado`);
  check(!has('OkSticky'), `${viewport}: conteúdo sob barra sticky é ignorado`);
  check(!has('OkUnderNav'), `${viewport}: conteúdo sob barra fixa é ignorado`);
  check(has('BadBadge'), `${viewport}: badge sobre texto é acusado`);
  check(has('bad-ontop'), `${viewport}: caixa por cima do texto é acusada`);
  check(has('bad-shifted'), `${viewport}: destaque desalinhado é acusado`);
  check(has('BadNavB'), `${viewport}: colisão dentro da própria barra fixa é acusada`);
}
check(!issues.some((i) => i.type === 'FIXED_BOTTOM_NAV_CONTENT_CLIP'), 'pop-up aberto não conta como barra de rodapé');
process.exit(failed ? 1 : 0);
