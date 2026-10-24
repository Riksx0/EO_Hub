#!/usr/bin/env node
/**
 * Genera el catálogo de EVE para la app a partir del SDE (JSON Lines) de CCP.
 *
 * Entrada  : tools/sde/{types,groups,categories,marketGroups}.jsonl  (no se commitea)
 * Salida   : src/assets/catalog/catalog.jsonl + manifest.json          (sí se commitea)
 *
 * Uso:
 *   node scripts/build-catalog.mjs --build 3646012 --release 2026-10-23T11:09:07Z
 *
 * Formato del asset (JSON Lines, una fila por línea, claves cortas para ahorrar espacio):
 *   {"k":"c","i":4,"n":"Material"}
 *   {"k":"g","i":18,"c":4,"n":"Mineral"}
 *   {"k":"m","i":2,"p":null,"n":"Blueprints & Reactions","ic":2703,"h":0}
 *   {"k":"t","i":34,"n":"Tritanium","g":18,"c":4,"mg":1857,"v":0.01,"pv":0.01}
 *
 * Solo se incluyen tipos `published` con `marketGroupID` (el universo del mercado).
 * Las descripciones se omiten a propósito: son el 80 % del peso y hoy no se muestran.
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sdeDir = join(root, 'tools', 'sde');
const outDir = join(root, 'src', 'assets', 'catalog');

const argv = process.argv.slice(2);
const args = {};
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (!arg.startsWith('--')) continue;
  const eq = arg.indexOf('=');
  if (eq !== -1) {
    args[arg.slice(2, eq)] = arg.slice(eq + 1);
  } else {
    const next = argv[i + 1];
    args[arg.slice(2)] = next && !next.startsWith('--') ? (i++, next) : 'true';
  }
}

const build = args.build;
if (!build) {
  console.error('Falta --build <numero de build del SDE>');
  process.exit(1);
}

const release = args.release ?? '';

for (const file of ['types.jsonl', 'groups.jsonl', 'categories.jsonl', 'marketGroups.jsonl']) {
  if (!existsSync(join(sdeDir, file))) {
    console.error(`Falta tools/sde/${file}. Extraé el SDE con scripts/extract-sde.ps1.`);
    process.exit(1);
  }
}

/** El SDE localiza los nombres: `{"en": "Tritanium", ...}`. */
const en = (value) => (typeof value === 'string' ? value : (value?.en ?? ''));

async function readJsonl(file) {
  const rows = [];
  const rl = createInterface({ input: createReadStream(join(sdeDir, file)), crlfDelay: Infinity });
  for await (const line of rl) {
    if (line.trim()) rows.push(JSON.parse(line));
  }
  return rows;
}

mkdirSync(outDir, { recursive: true });

const categories = await readJsonl('categories.jsonl');
const groups = await readJsonl('groups.jsonl');
const marketGroups = await readJsonl('marketGroups.jsonl');

const types = [];
const rl = createInterface({ input: createReadStream(join(sdeDir, 'types.jsonl')), crlfDelay: Infinity });
for await (const line of rl) {
  if (!line.trim()) continue;
  const type = JSON.parse(line);
  if (!type.published || !type.marketGroupID) continue;
  types.push(type);
}

const categoryById = new Map(categories.map((c) => [c._key, c]));
const groupById = new Map(groups.map((g) => [g._key, g]));
const marketGroupById = new Map(marketGroups.map((m) => [m._key, m]));

// Categorías y grupos que realmente usan los tipos incluidos.
const usedGroupIds = new Set();
const usedCategoryIds = new Set();
for (const type of types) {
  if (type.groupID) {
    usedGroupIds.add(type.groupID);
    const group = groupById.get(type.groupID);
    if (group?.categoryID) usedCategoryIds.add(group.categoryID);
  }
}

// Market groups: los de los tipos + toda la cadena de padres (para poder mostrar el árbol).
const usedMarketGroupIds = new Set();
for (const type of types) {
  let current = marketGroupById.get(type.marketGroupID);
  while (current && !usedMarketGroupIds.has(current._key)) {
    usedMarketGroupIds.add(current._key);
    current = current.parentGroupID ? marketGroupById.get(current.parentGroupID) : undefined;
  }
}

const out = createWriteStream(join(outDir, 'catalog.jsonl'), { encoding: 'utf8' });
const write = (record) => out.write(JSON.stringify(record) + '\n');

for (const id of [...usedCategoryIds].sort((a, b) => a - b)) {
  const category = categoryById.get(id);
  if (category) write({ k: 'c', i: id, n: en(category.name) });
}

for (const id of [...usedGroupIds].sort((a, b) => a - b)) {
  const group = groupById.get(id);
  if (group) write({ k: 'g', i: id, c: group.categoryID ?? null, n: en(group.name) });
}

for (const id of [...usedMarketGroupIds].sort((a, b) => a - b)) {
  const marketGroup = marketGroupById.get(id);
  if (marketGroup) {
    write({
      k: 'm',
      i: id,
      p: marketGroup.parentGroupID ?? null,
      n: en(marketGroup.name),
      ic: marketGroup.iconID ?? null,
      h: marketGroup.hasTypes ? 1 : 0,
    });
  }
}

types.sort((a, b) => en(a.name).localeCompare(en(b.name), 'en'));
for (const type of types) {
  const group = groupById.get(type.groupID);
  write({
    k: 't',
    i: type._key,
    n: en(type.name),
    g: type.groupID ?? null,
    c: group?.categoryID ?? null,
    mg: type.marketGroupID ?? null,
    v: type.volume ?? null,
    pv: type.packagedVolume ?? null,
  });
}

await new Promise((resolve) => out.end(resolve));

const manifest = {
  build: Number(build),
  release,
  generatedAt: new Date().toISOString(),
  counts: {
    types: types.length,
    groups: usedGroupIds.size,
    categories: usedCategoryIds.size,
    marketGroups: usedMarketGroupIds.size,
  },
};
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log(
  `catalog.jsonl: ${manifest.counts.types} tipos, ${manifest.counts.groups} grupos, ` +
    `${manifest.counts.marketGroups} market groups, build ${build}`,
);
