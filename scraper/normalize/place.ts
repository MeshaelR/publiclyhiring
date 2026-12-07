// Resolves a posting's free-text location to a municipality in sources/places.json.

import { readFileSync } from 'node:fs';
import { normalizeText } from '../../site/shared/text.js';
import type { Employer } from '../types.ts';

export interface Place { id: string; name: string; region: string; lat: number; lng: number; pop: number }
export interface Gazetteer {
  regions: { id: string; name: string }[];
  places: Place[];
  byId: Map<string, Place>;
  /** Normalised municipality name → place. */
  byName: Map<string, Place>;
  /** Normalised community name → candidate places, most likely first. */
  aliases: Map<string, Place[]>;
  /** Alias keys for well-known communities, trusted even with nothing else tying them to the employer. */
  major: Set<string>;
}

export function loadGazetteer(path: string | URL = new URL('../../sources/places.json', import.meta.url)): Gazetteer {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const byId = new Map<string, Place>(raw.places.map((p: Place) => [p.id, p]));
  const byName = new Map<string, Place>();
  for (const place of raw.places as Place[]) {
    const key = normalizeText(place.name);
    const existing = byName.get(key);
    if (!existing || place.pop > existing.pop) byName.set(key, place);
  }
  const aliases = new Map<string, Place[]>();
  for (const [key, ids] of Object.entries(raw.aliases as Record<string, string[]>)) {
    aliases.set(key, ids.map((id) => byId.get(id)!).filter(Boolean));
  }
  return { regions: raw.regions, places: raw.places, byId, byName, aliases, major: new Set(raw.majorAliases ?? []) };
}

const ELSEWHERE = /\b(british columbia|alberta|saskatchewan|manitoba|quebec|new brunswick|nova scotia|prince edward island|newfoundland|labrador|yukon|nunavut|northwest territories|bc|ab|sk|mb|qc|nb|ns|pei|nl|nt|nu|yt|united states|usa|vancouver|calgary|edmonton|winnipeg|montreal|halifax|regina|saskatoon|victoria bc|gatineau|thunder bay|sault ste marie|timmins|kenora|kapuskasing|cochrane|moosonee|dryden|fort frances|kirkland lake|new liskeard|temiskaming shores|elliot lake|hearst|sioux lookout|red lake|marathon|wawa)\b/;
const GENERIC = new Set('on ont ontario canada ca various multiple locations location sites site all remote hybrid virtual onsite office head main the of and or in at to be determined tbd tba other region area greater city town township municipality county regional district village corporation hall centre center campus building floor street st road rd avenue ave drive dr west east north south unit suite corporate headquarters hq branch department division'.split(' '));
/** Words that end a workplace's name: "Paris WWT", "Clarkson Plant", "Guelph Hub". */
const FACILITY = /(?: (?:wt|wwt|wtp|wwtp|wpcp|plant|hub|office|facility|station|depot|yard|garage|campus|site|store|branch|centre|center|hospital|clinic|terminal|works|operations))+$/;
const PREFIX = /^(?:the )?(?:corporation of )?(?:the )?(?:city|town|township|municipality|village|county|region|regional municipality|district municipality|united counties|district) of /;

export interface PlaceResult { placeId: string; placeRaw: string }

/** Returns null when the posting is outside the coverage area and should be dropped. */
export function resolvePlace(raw: string | undefined, employer: Employer, gaz: Gazetteer): PlaceResult | null {
  const home = gaz.byId.get(employer.place);
  if (!home) throw new Error(`employer ${employer.id}: unknown home place "${employer.place}"`);
  let placeRaw = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const fallback = (): PlaceResult => ({ placeId: home.id, placeRaw });
  if (!placeRaw) return fallback();

  const municipal = employer.sector === 'municipal' || employer.sector === 'library' || employer.sector === 'housing';
  const acceptable = (place: Place) => !municipal || employer.wide || place.region === home.region;

  // A province-wide employer naming a place outside the area: drop before a same-named hamlet can match.
  if (employer.wide && ELSEWHERE.test(normalizeText(placeRaw))) {
    // "Toronto, Ontario; Montréal, Quebec; Calgary, Alberta": several offices, and one of them may be ours.
    const offices = placeRaw.split(/\s*(?:;|\||•|\bor\b)\s*/).filter(Boolean);
    const inProvince = offices.filter((office) => !ELSEWHERE.test(normalizeText(office)));
    if (offices.length < 2 || !inProvince.length) return null;
    placeRaw = inProvince.join('; ');
  }

  const found: Place[] = [];
  const segments = placeRaw.split(/[,;|/()\[\]•·:]|\s[-–—]\s|\d+\s*-\s*/).map((part) => normalizeText(part).replace(PREFIX, '').trim()).filter(Boolean);
  const lookup = (key: string, exactWorkplace = false): Place | null => {
    const named = gaz.byName.get(key);
    if (named && acceptable(named)) return named;
    const candidates = gaz.aliases.get(key);
    if (candidates?.length) {
      const local = candidates.find((c) => c.region === home.region);
      if (local) return local;
      // Outside the employer's own region only well-known community names are trusted…
      if (!municipal && gaz.major.has(key)) return candidates[0];
      // …or a workplace named after exactly one community ("Paris WWT"), for employers based in Ontario.
      if (exactWorkplace && !municipal && employer.sector !== 'federal' && candidates.length === 1) return candidates[0];
    }
    return named && !municipal ? named : null;
  };
  // The employer's own name is not a place ("OCWA - Corporate Office").
  const initials = employer.name.split(/[\s-]+/).filter((word) => /^[A-Z]/.test(word)).map((word) => word[0]).join('');
  const ownWords = new Set(normalizeText(`${employer.short ?? ''} ${initials} ${employer.name}`).split(' ').filter((word) => word.length > 1));
  for (const segment of segments) {
    const direct = lookup(segment) ?? (FACILITY.test(segment) ? lookup(segment.replace(FACILITY, ''), true) : null);
    if (direct) { found.push(direct); continue; }
    // "toronto on m5v 3c6", "main office brampton": scan word runs, longest first.
    const words = segment.split(' ');
    scan: for (let size = Math.min(4, words.length); size >= 1; size--) {
      for (let start = 0; start + size <= words.length; start++) {
        const key = words.slice(start, start + size).join(' ');
        if (size === 1 && (GENERIC.has(key) || key.length < 4)) continue;
        const hit = gaz.byName.get(key) ?? (size > 1 || !municipal ? gaz.aliases.get(key)?.find((c) => c.region === home.region) : undefined);
        if (hit && acceptable(hit)) { found.push(hit); break scan; }
      }
    }
  }
  if (found.length) return { placeId: found[0].id, placeRaw };

  if (employer.wide) {
    const text = normalizeText(placeRaw);
    // Names something we do not recognise (not just "Ontario" or "Various locations"): assume it is out of area.
    const unknown = text.split(' ').filter((word) => !GENERIC.has(word) && !ownWords.has(word) && !/^\d+$/.test(word) && !/^[a-z]\d[a-z]$|^\d[a-z]\d$/.test(word));
    if (unknown.length) return null;
  }
  return fallback();
}
