// Tells a posting written in French from one written in English, by counting everyday words.
// Used to spot bilingual employers that list every job twice, once in each language.

const FRENCH = new Set('le la les des du un une et ou à au aux pour dans sur avec par est sont sera être avoir vous nous votre vos notre nos qui que ce cette ces en d l de se ainsi poste emploi sein selon doit peut afin lors titulaire candidats exigences connaissances compétences travail équipe'.split(' '));
const ENGLISH = new Set('the and or of to in for with by is are will be have you we your our who that this these as at on from must may an position job team work experience skills knowledge requirements candidates ability within including'.split(' '));

const JOB_WORDS = /(?:^|[^a-zà-ÿ])(facteur|commis|gestionnaire|conseill(?:er|ère)|analyste|technicien(?:ne)?|adjointe?|préposée?|infirmi(?:er|ère)s?|chauffeur|superviseure?|coordonnat(?:eur|rice)|directeur|directrice|agente? d[eu]|livraison|chef de)(?![a-zà-ÿ])/;

/** True when the text reads as French. Short or mixed text counts as not French. */
export function isFrench(title: string, text = ''): boolean {
  const sample = `${title} ${text.slice(0, 2500)}`.toLowerCase();
  const words = sample.match(/[a-zàâäçéèêëîïôöùûüÿœ]+/g) ?? [];
  let french = 0;
  let english = 0;
  for (const word of words) {
    if (FRENCH.has(word)) french++;
    else if (ENGLISH.has(word)) english++;
  }
  // A title alone gives few words to go on: French job words or accented letters then decide.
  if (french + english < 6) return english === 0 && (french >= 2 || JOB_WORDS.test(sample) || (french >= 1 && /[àâçéèêëîïôùûœ]/.test(sample)));
  return french > english * 1.5;
}
