#!/usr/bin/env node
/**
 * Depois de cada publicação, envia ao IndexNow (Bing e outros motores) a lista das
 * páginas HTML alteradas no push. Uso: node scripts/indexnow.mjs <sha_antes> <sha_depois>
 */
import { execSync } from 'node:child_process';

const SITE = 'https://www.correiacrespo-advogados.pt';
const HOST = 'www.correiacrespo-advogados.pt';
const key = process.env.INDEXNOW_KEY;
const [before, after] = process.argv.slice(2);
if (!key || !after) { console.log('IndexNow: sem chave ou commit — nada a enviar.'); process.exit(0); }

let range = `${after}~1 ${after}`;
if (before && !/^0+$/.test(before)) range = `${before} ${after}`;
let files = [];
try {
  files = execSync(`git diff --name-only --diff-filter=AM ${range}`, { encoding: 'utf8' }).split('\n');
} catch {
  files = execSync(`git show --name-only --pretty=format: ${after}`, { encoding: 'utf8' }).split('\n');
}
const SKIP = /^(partials|templates|docs|scripts|artigos|node_modules|dist)\/|og-image-template\.html$|^(404|pedido-recebido)\.html$/;
const urls = [...new Set(files.filter((f) => f.endsWith('.html') && !SKIP.test(f))
  .map((f) => (f === 'index.html' ? `${SITE}/` : `${SITE}/${f}`)))];
if (!urls.length) { console.log('IndexNow: nenhuma página HTML alterada.'); process.exit(0); }

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key, keyLocation: `${SITE}/${key}.txt`, urlList: urls.slice(0, 10000) }),
});
console.log(`IndexNow: ${urls.length} URL(s) enviados — resposta ${res.status}.`);
