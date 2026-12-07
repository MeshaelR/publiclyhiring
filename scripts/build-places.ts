// One-off tool: builds sources/places.json from the GeoNames Canada dump (CC BY 4.0).
//
//   curl -O https://download.geonames.org/export/dump/CA.zip && unzip CA.zip
//   node scripts/build-places.ts path/to/CA.txt
//
// Output: the regions and municipalities inside the coverage area (southern Ontario plus the near
// north to Sudbury and North Bay — roughly five hours' drive from Toronto), and an alias table
// mapping community names (Bowmanville, Scarborough, Kanata…) to their municipality.

import { readFileSync, writeFileSync } from 'node:fs';
import { normalizeText, slugify } from '../site/shared/text.js';

const input = process.argv[2];
if (!input) {
  console.error('usage: node scripts/build-places.ts <CA.txt from GeoNames>');
  process.exit(1);
}

// Census divisions in coverage, with the names people actually use.
const REGIONS: Record<string, [id: string, name: string]> = {
  '3501': ['cornwall-sdg', 'Cornwall & SDG Counties'],
  '3502': ['prescott-russell', 'Prescott & Russell'],
  '3506': ['ottawa', 'Ottawa'],
  '3507': ['leeds-grenville', 'Leeds & Grenville'],
  '3509': ['lanark-county', 'Lanark County'],
  '3510': ['kingston-frontenac', 'Kingston & Frontenac'],
  '3511': ['lennox-addington', 'Lennox & Addington'],
  '3512': ['hastings-quinte', 'Hastings & Quinte'],
  '3513': ['prince-edward-county', 'Prince Edward County'],
  '3514': ['northumberland-county', 'Northumberland County'],
  '3515': ['peterborough', 'Peterborough & County'],
  '3516': ['kawartha-lakes', 'Kawartha Lakes'],
  '3518': ['durham-region', 'Durham Region'],
  '3519': ['york-region', 'York Region'],
  '3520': ['toronto', 'Toronto'],
  '3521': ['peel-region', 'Peel Region'],
  '3522': ['dufferin-county', 'Dufferin County'],
  '3523': ['guelph-wellington', 'Guelph & Wellington'],
  '3524': ['halton-region', 'Halton Region'],
  '3525': ['hamilton', 'Hamilton'],
  '3526': ['niagara-region', 'Niagara Region'],
  '3528': ['haldimand-norfolk', 'Haldimand & Norfolk'],
  '3529': ['brantford-brant', 'Brantford & Brant'],
  '3530': ['waterloo-region', 'Waterloo Region'],
  '3531': ['stratford-perth', 'Stratford & Perth'],
  '3532': ['oxford-county', 'Oxford County'],
  '3534': ['st-thomas-elgin', 'St. Thomas & Elgin'],
  '3536': ['chatham-kent', 'Chatham-Kent'],
  '3537': ['windsor-essex', 'Windsor & Essex'],
  '3538': ['sarnia-lambton', 'Sarnia & Lambton'],
  '3539': ['london-middlesex', 'London & Middlesex'],
  '3540': ['huron-county', 'Huron County'],
  '3541': ['bruce-county', 'Bruce County'],
  '3542': ['grey-county', 'Grey County'],
  '3543': ['simcoe-county', 'Simcoe County'],
  '3544': ['muskoka', 'Muskoka'],
  '3546': ['haliburton-county', 'Haliburton County'],
  '3547': ['renfrew-county', 'Renfrew County'],
  '3548': ['north-bay-nipissing', 'North Bay & Nipissing'],
  '3549': ['parry-sound-district', 'Parry Sound District'],
  '3552': ['sudbury-district', 'Sudbury District'],
  '3553': ['greater-sudbury', 'Greater Sudbury'],
};

// Display-name fixes for municipalities whose GeoNames name is not the everyday one.
const RENAME: Record<string, string> = {
  'Prince Edward': 'Prince Edward County',
  Brant: 'County of Brant',
  'Niagara-On-The-Lake': 'Niagara-on-the-Lake',
};

// Names people use that the data does not link (or links ambiguously).
const EXTRA_ALIASES: Record<string, string> = {
  sudbury: 'greater-sudbury',
  'north york': 'toronto', etobicoke: 'toronto', scarborough: 'toronto', 'east york': 'toronto',
  'old toronto': 'toronto', 'downtown toronto': 'toronto', 'city of toronto': 'toronto',
  stouffville: 'whitchurch-stouffville', bradford: 'bradford-west-gwillimbury',
  'niagara on the lake': 'niagara-on-the-lake', picton: 'prince-edward-county',
  simcoe: 'norfolk-county', chatham: 'chatham-kent', lindsay: 'kawartha-lakes',
  trenton: 'quinte-west', napanee: 'greater-napanee', 'st catherines': 'st-catharines',
};

interface Row { name: string; cls: string; code: string; lat: number; lng: number; adm2: string; adm3: string; pop: number }
const rows: Row[] = [];
for (const line of readFileSync(input, 'utf8').split('\n')) {
  const p = line.split('\t');
  if (p[10] !== '08' || (p[6] !== 'A' && p[6] !== 'P')) continue; // Ontario, administrative or populated
  rows.push({ name: p[1], cls: p[6], code: p[7], lat: +p[4], lng: +p[5], adm2: p[11], adm3: p[12], pop: +p[14] || 0 });
}

interface Place { id: string; name: string; region: string; lat: number; lng: number; pop: number }
const places = new Map<string, Place>();
const byAdm3 = new Map<string, Place>(); // `${adm2}:${adm3}` → municipality
const round = (n: number) => Math.round(n * 1e4) / 1e4;

// Toronto is a single place; its former boroughs are aliases.
const torontoRow = rows.find((r) => r.name === 'Toronto' && r.code === 'PPLA')!;
places.set('toronto', { id: 'toronto', name: 'Toronto', region: 'toronto', lat: round(torontoRow.lat), lng: round(torontoRow.lng), pop: torontoRow.pop });

for (const r of rows) {
  if (r.cls !== 'A' || r.code !== 'ADM3' || !REGIONS[r.adm2]) continue;
  if (r.adm2 === '3520') { byAdm3.set(`${r.adm2}:${r.adm3}`, places.get('toronto')!); continue; }
  const name = RENAME[r.name] ?? r.name;
  // Prefer the populated-place record of the same name for the centre point and population.
  const centre = rows
    .filter((x) => x.cls === 'P' && x.adm2 === r.adm2 && (x.adm3 === r.adm3 || !x.adm3) && x.name === r.name)
    .sort((a, b) => b.pop - a.pop)[0];
  const members = rows.filter((x) => x.cls === 'P' && x.adm2 === r.adm2 && x.adm3 === r.adm3);
  const pop = Math.max(r.pop, centre?.pop ?? 0, ...members.map((m) => m.pop));
  const biggest = members.sort((a, b) => b.pop - a.pop)[0];
  const point = centre ?? (biggest && biggest.pop > 0 ? biggest : r);
  let id = slugify(name);
  if (places.has(id)) id = `${id}-${REGIONS[r.adm2][0]}`;
  const place: Place = { id, name, region: REGIONS[r.adm2][0], lat: round(point.lat), lng: round(point.lng), pop };
  places.set(id, place);
  byAdm3.set(`${r.adm2}:${r.adm3}`, place);
}

// Sizeable populated places with no municipality record of their own (data gaps such as Kitchener).
for (const r of rows) {
  if (r.cls !== 'P' || !REGIONS[r.adm2] || r.adm3 || r.pop < 5000) continue;
  const id = slugify(r.name);
  if (places.has(id)) continue;
  places.set(id, { id, name: r.name, region: REGIONS[r.adm2][0], lat: round(r.lat), lng: round(r.lng), pop: r.pop });
}

// Aliases: community name → candidate municipalities, most populous community first.
const aliasCandidates = new Map<string, { place: string; pop: number }[]>();
for (const r of rows) {
  if (r.cls !== 'P' || !REGIONS[r.adm2]) continue;
  const place = r.adm2 === '3520' ? places.get('toronto') : byAdm3.get(`${r.adm2}:${r.adm3}`);
  if (!place) continue;
  const key = normalizeText(r.name);
  if (!key || key.length < 3 || places.has(slugify(r.name))) continue; // municipality names resolve directly
  const list = aliasCandidates.get(key) ?? [];
  const existing = list.find((c) => c.place === place.id);
  if (existing) existing.pop = Math.max(existing.pop, r.pop);
  else list.push({ place: place.id, pop: r.pop });
  aliasCandidates.set(key, list);
}
const aliases: Record<string, string[]> = {};
// Well-known communities (population on record): safe to trust even for province-wide employers.
const majorAliases: string[] = [];
for (const [key, list] of [...aliasCandidates].sort((a, b) => a[0].localeCompare(b[0]))) {
  aliases[key] = list.sort((a, b) => b.pop - a.pop || a.place.localeCompare(b.place)).map((c) => c.place);
  if (list[0].pop >= 2000) majorAliases.push(key);
}
for (const [key, place] of Object.entries(EXTRA_ALIASES)) {
  if (!places.has(place)) throw new Error(`EXTRA_ALIASES: unknown place ${place}`);
  aliases[key] = [place];
  if (!majorAliases.includes(key)) majorAliases.push(key);
}
majorAliases.sort();

const out = {
  source: 'GeoNames (https://www.geonames.org), CC BY 4.0. Rebuild with scripts/build-places.ts.',
  regions: Object.values(REGIONS).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
  places: [...places.values()].sort((a, b) => a.id.localeCompare(b.id)),
  aliases,
  majorAliases,
};
writeFileSync(new URL('../sources/places.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`regions ${out.regions.length}, places ${out.places.length}, aliases ${Object.keys(aliases).length} (${majorAliases.length} major)`);
