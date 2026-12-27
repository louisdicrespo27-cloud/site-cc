#!/usr/bin/env node
/**
 * Gera llms.txt (formato llmstxt.org) a partir das páginas publicadas.
 * Cada página aparece como ligação absoluta com o título e a meta description.
 * Corre em `npm run seo`, por isso fica sempre atualizado a cada publicação.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SITE = 'https://www.correiacrespo-advogados.pt';

const SKIP = /^(404|pedido-recebido|og-image-template|en\/request-received|fr\/demande-recue|aviso-legal|politica-de-privacidade|en\/privacy|en\/legal-notice|fr\/confidentialite|fr\/mentions-legales)\.html$/;

function walk(dir, acc = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', 'scripts', 'partials', 'templates', 'docs', 'artigos'].includes(ent.name)) continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, acc);
    else if (ent.name.endsWith('.html')) acc.push(path.relative(ROOT, p).replace(/\\/g, '/'));
  }
  return acc;
}

function dec(s) {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

function meta(rel) {
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  if (/<meta name="robots" content="[^"]*noindex/i.test(html)) return null;
  const t = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || rel;
  const d = (html.match(/<meta name="description" content="([^"]*)"/i) || [])[1] || '';
  return { title: dec(t).replace(/\s*\|\s*Correia Crespo.*$/, ''), desc: dec(d) };
}

function group(rel) {
  if (rel.startsWith('en/')) return /heranca|inherit|will|refuse|trust|crypto/.test(rel) ? 'en-inh' : 'en';
  if (rel.startsWith('fr/')) return 'fr';
  if (rel.startsWith('de/')) return 'de';
  if (rel.startsWith('zh/')) return 'zh';
  if (/^(index|particulares|empresas|artigos-e-guias|consulta-juridica|contactos|sobre|advogado-lourinha)/.test(rel)) return 'main';
  if (/condominio|gestao-de-condominio/.test(rel)) return 'condo';
  if (/rgpd|clinica|dados/.test(rel)) return 'rgpd';
  if (/burla|pagamento-nao-autorizado/.test(rel)) return 'fraud';
  if (/irs|acoes|anexo-j|mais-valias|dividendos|w-8ben|cripto/.test(rel)) return 'tax';
  if (/heranca|estrangeiro|residentes|imovel-portugal/.test(rel)) return 'abroad';
  if (/empresa|gerente|socios|fianca|fatura|cobranca|contratos|agricultura|produto-agricola|construcao|trabalhos-extra|obra|insolvencia|execu/.test(rel)) return 'biz';
  return 'family';
}

const SECTIONS = [
  ['main', 'Páginas principais (português)'],
  ['family', 'Particulares: família, arrendamento, prova e imóveis'],
  ['tax', 'Impostos e investimentos (IRS)'],
  ['fraud', 'Burlas e pagamentos'],
  ['biz', 'Empresas, gerentes e cobrança'],
  ['condo', 'Condomínios'],
  ['rgpd', 'RGPD e dados de saúde'],
  ['abroad', 'Residentes no estrangeiro (português)'],
  ['en-inh', 'English — inheritance and wills in Portugal'],
  ['en', 'English — living, buying and taxes in Portugal for Americans'],
  ['fr', 'Français — successions et immobilier au Portugal'],
  ['de', 'Deutsch — Erbschaft und Immobilien in Portugal'],
  ['zh', '中文 — 葡萄牙签证、居留与置业'],
];

const pages = walk(ROOT).filter((r) => !SKIP.test(r)).sort();
const buckets = Object.fromEntries(SECTIONS.map(([k]) => [k, []]));
for (const rel of pages) {
  const m = meta(rel);
  if (!m) continue;
  const url = rel === 'index.html' ? `${SITE}/` : `${SITE}/${rel}`;
  buckets[group(rel)].push(`- [${m.title}](${url})${m.desc ? `: ${m.desc}` : ''}`);
}

let out = `# Correia Crespo — Advogados

> Escritório de advocacia na Lourinhã (Portugal), de Luís Correia Crespo, advogado inscrito na Ordem dos Advogados (cédula n.º 67709L). Informação jurídica geral em português, inglês e francês sobre família, arrendamento, heranças, imóveis, impostos, empresas e residentes no estrangeiro. Atende clientes da Lourinhã e de localidades próximas (Torres Vedras, Bombarral, Cadaval, Caldas da Rainha) e clientes que vivem fora de Portugal, por marcação, presencialmente na Lourinhã ou por videoconferência.

O conteúdo é informação geral: não constitui aconselhamento jurídico, não promete resultados e não cria, por si só, relação advogado-cliente. Ao citar, preservar este enquadramento e a referência às normas indicadas em cada página.

Contacto profissional: correiacrespo-67709L@adv.oa.pt · Morada: Rua de São Roque 3, R/C-A, 2530-178 Lourinhã · Marcação: ${SITE}/consulta-juridica.html
`;
for (const [k, label] of SECTIONS) {
  if (!buckets[k].length) continue;
  out += `\n## ${label}\n\n${buckets[k].join('\n')}\n`;
}
fs.writeFileSync(path.join(ROOT, 'llms.txt'), out);
console.log(`llms.txt: ${pages.length} páginas lidas.`);
