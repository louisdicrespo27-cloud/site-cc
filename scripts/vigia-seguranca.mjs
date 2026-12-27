#!/usr/bin/env node
/**
 * vigia-seguranca.mjs — duas verificações, sem dependências externas:
 *   --filtro   antes de publicar: dist/ só pode ter scripts, formulários, molduras e
 *              redirecionamentos conhecidos, e cada página tem de ter a CSP. Falha = não publica.
 *   --em-linha depois: compara o site em linha com dist/, byte a byte, e confere DNS,
 *              certificado e validade do domínio. Falha = o GitHub avisa por email.
 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const DOMINIO = 'correiacrespo-advogados.pt';
const SITE = `https://www.${DOMINIO}`;
const CHAVE_FORM = '4c5ba723-0a27-4819-a414-021b67b6e639'; // pública por natureza: vai no HTML do formulário
const WHATSAPP = '351914376903';
const GITHUB_IPS = ['185.199.108.153', '185.199.109.153', '185.199.110.153', '185.199.111.153'];
const NS = ['brian.ns.cloudflare.com', 'kelly.ns.cloudflare.com'];
const CSP = {
  'default-src': "'self'", 'base-uri': "'self'", 'object-src': "'none'", 'frame-src': "'none'",
  'script-src': "'self' https://www.googletagmanager.com", 'form-action': "'self' https://api.web3forms.com",
};
const erros = [], avisos = [];
const sha = (b) => createHash('sha256').update(b).digest('hex');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function ficheiros(dir = DIST, base = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? ficheiros(path.join(dir, e.name), `${base}${e.name}/`) : [`${base}${e.name}`]);
}

function filtro() {
  const paginas = ficheiros().filter((f) => f.endsWith('.html'));
  if (paginas.length < 100) erros.push(`só ${paginas.length} páginas em dist/ (esperadas mais de 100)`);
  for (const f of paginas) {
    const h = fs.readFileSync(path.join(DIST, f), 'utf8');
    const mau = (m) => erros.push(`${f}: ${m}`);
    const stub = h.includes('data-redirect-stub');
    for (const [, attrs, corpo] of h.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      const src = attrs.match(/\bsrc\s*=\s*["']?([^"'\s>]+)/i)?.[1];
      if (src) { if (/^(https?:)?\/\//i.test(src) || /^(data|blob|javascript):/i.test(src)) mau(`script de fora: ${src}`); }
      else if (/type\s*=\s*["']application\/ld\+json["']/i.test(attrs)) continue;
      else if (!(stub && new RegExp(`^\\s*location\\.replace\\("${SITE}/[\\w./#-]*"\\);?\\s*$`).test(corpo))) mau('script escrito na página');
    }
    if (/<(iframe|object|embed|applet)\b/i.test(h)) mau('moldura ou objeto incorporado');
    if (/<[a-z][^>]*\son[a-z]+\s*=\s*["']/i.test(h)) mau('atributo de evento (onclick, onerror…)');
    if (/\b(href|src|action)\s*=\s*["']?\s*(javascript|data:text)/i.test(h)) mau('endereço javascript: ou data:');
    for (const [, u] of h.matchAll(/<form\b[^>]*\baction\s*=\s*["']([^"']+)/gi)) if (u !== 'https://api.web3forms.com/submit') mau(`formulário envia para ${u}`);
    for (const [, k] of h.matchAll(/name="access_key"\s+value="([^"]*)"/gi)) if (k !== CHAVE_FORM) mau('chave do formulário trocada');
    for (const [, n] of h.matchAll(/https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/([^"'?\s<]*)/gi)) if (n !== WHATSAPP) mau(`WhatsApp trocado: ${n}`);
    for (const [, u] of h.matchAll(/http-equiv\s*=\s*["']refresh["'][^>]*url=([^"'>\s]+)/gi)) if (!u.startsWith(`${SITE}/`)) mau(`redireciona para ${u}`);
    for (const [, u] of h.matchAll(/<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/gi)) if (!u.startsWith(`${SITE}/`)) mau(`canónico de fora: ${u}`);
    if (!stub) {
      const csp = h.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i)?.[1];
      if (!csp) mau('sem Content-Security-Policy');
      else {
        const d = Object.fromEntries(csp.split(';').map((x) => x.trim()).filter(Boolean).map((x) => [x.split(/\s+/)[0], x.split(/\s+/).slice(1).join(' ')]));
        for (const [k, v] of Object.entries(CSP)) if (d[k] !== v) mau(`CSP alterada em ${k}: ${d[k] ?? 'em falta'}`);
      }
    }
  }
  console.log(`Filtro: ${paginas.length} páginas lidas.`);
}

async function buscar(f) {
  const r = await fetch(`${SITE}/${f}?vigia=${Date.now()}`, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
  return r.status === 200 ? sha(Buffer.from(await r.arrayBuffer())) : `HTTP ${r.status}`;
}

async function comparar(lista) {
  const fila = [...lista], dif = [];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let f; (f = fila.shift());) {
      const certo = sha(fs.readFileSync(path.join(DIST, f)));
      const visto = await buscar(f).catch((e) => `falhou (${e.name})`);
      if (visto !== certo) dif.push([f, visto.length === 64 ? 'conteúdo diferente do original' : visto]);
    }
  }));
  return dif;
}

const whois = () => new Promise((ok, ko) => {
  let t = ''; const s = net.connect(43, 'whois.dns.pt', () => s.write(`${DOMINIO}\r\n`));
  s.setTimeout(10000, () => s.destroy(new Error('tempo esgotado')));
  s.on('data', (d) => { t += d; }).on('end', () => ok(t)).on('error', ko);
});
const certificado = () => new Promise((ok, ko) => {
  const s = tls.connect({ host: `www.${DOMINIO}`, port: 443, servername: `www.${DOMINIO}` }, () => { const c = s.getPeerCertificate(); s.end(); ok(c); });
  s.setTimeout(10000, () => s.destroy(new Error('tempo esgotado'))); s.on('error', ko);
});
const dias = (d) => Math.floor((d - Date.now()) / 864e5);

async function emLinha(tentativas) {
  const lista = ficheiros().filter((f) => !['CNAME', '_headers'].includes(f) && !path.basename(f).startsWith('.'));
  let dif = await comparar(lista);
  for (let i = 1; dif.length && i < tentativas; i++) { // pode haver uma publicação a meio
    console.log(`${dif.length} diferença(s); nova leitura dentro de 5 minutos.`);
    await espera(3e5); dif = await comparar(dif.map(([f]) => f));
  }
  for (const [f, m] of dif) erros.push(`${f}: ${m}`);
  console.log(`Em linha: ${lista.length} ficheiros comparados, ${dif.length} diferente(s).`);

  const conf = async (nome, fn) => { try { await fn(); } catch (e) { avisos.push(`${nome}: não foi possível verificar (${e.message})`); } };
  await conf('DNS', async () => {
    const ns = (await dns.resolveNs(DOMINIO)).map((x) => x.toLowerCase()).sort();
    if (ns.join() !== NS.join()) erros.push(`servidores de DNS mudaram: ${ns.join(', ')}`);
    for (const h of [DOMINIO, `www.${DOMINIO}`]) {
      const fora = (await dns.resolve4(h)).filter((ip) => !GITHUB_IPS.includes(ip));
      if (fora.length) erros.push(`${h} aponta para um servidor desconhecido: ${fora.join(', ')}`);
    }
  });
  await conf('Certificado', async () => {
    const d = dias(new Date((await certificado()).valid_to));
    console.log(`Certificado: ${d} dias.`); if (d < 14) erros.push(`o certificado HTTPS acaba dentro de ${d} dias`);
  });
  await conf('Domínio', async () => {
    const m = (await whois()).match(/Expiration Date:\s*(\d\d)\/(\d\d)\/(\d{4})/i);
    if (!m) throw new Error('sem data na resposta');
    const d = dias(new Date(`${m[3]}-${m[2]}-${m[1]}`));
    console.log(`Domínio: ${d} dias até ${m[1]}/${m[2]}/${m[3]}.`);
    if (d < 30) erros.push(`o domínio expira dentro de ${d} dias`); else if (d < 60) avisos.push(`o domínio expira dentro de ${d} dias`);
  });
}

const args = process.argv.slice(2);
if (!fs.existsSync(DIST)) { console.error('Falta dist/. Correr antes: npm run build && npm run seo && npm run prepare:public'); process.exit(2); }
if (args.includes('--filtro')) filtro();
if (args.includes('--em-linha')) await emLinha(args.includes('--uma-vez') ? 1 : 3);
if (!args.some((a) => ['--filtro', '--em-linha'].includes(a))) { console.error('Usar --filtro ou --em-linha'); process.exit(2); }
for (const a of avisos) console.log(process.env.GITHUB_ACTIONS ? `::warning::${a}` : `AVISO  ${a}`);
for (const e of erros) console.log(process.env.GITHUB_ACTIONS ? `::error::${e}` : `ERRO   ${e}`);
console.log(erros.length ? `RESULTADO: ${erros.length} problema(s).` : 'RESULTADO: TUDO OK');
process.exit(erros.length ? 1 : 0);
