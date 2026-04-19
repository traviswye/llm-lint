const ACCENTED_RE = /[\u00C0-\u017F\u0180-\u024F]/gu;

const NON_ENGLISH_STOPWORDS: ReadonlySet<string> = new Set([
  'el', 'la', 'los', 'las', 'del', 'por', 'para', 'con', 'sin',
  'en', 'que', 'es', 'son', 'está', 'están', 'esta', 'este', 'estos', 'estas',
  'uno', 'una', 'unos', 'unas', 'pero', 'como', 'más', 'muy',
  'procesa', 'ejecuta', 'evaluación', 'completo', 'empleo', 'oferta',
  'le', 'les', 'un', 'une', 'des', 'du', 'et', 'ou', 'mais',
  'est', 'sont', 'ce', 'cette', 'ces', 'qui', 'avec', 'sans', 'pour',
  'der', 'die', 'das', 'den', 'dem', 'ein', 'eine', 'eines',
  'und', 'oder', 'aber', 'ist', 'sind', 'nicht', 'auch', 'mit', 'ohne', 'für',
  'os', 'uma', 'uns', 'umas', 'da', 'dos', 'das',
  'na', 'nos', 'nas', 'são', 'isto',
  'il', 'lo', 'gli', 'di', 'della', 'dei', 'degli', 'delle',
]);

const ENGLISH_ONLY_EXCLUSIONS: ReadonlySet<string> = new Set([
  'in', 'on', 'is', 'it', 'as', 'an', 'of', 'or', 'to', 'a',
  'do', 'no', 'so', 'be', 'we', 'he', 'me', 'my', 'by', 'at', 'up', 'if',
  'am', 'us', 'go', 'us', 'i', 'al',
]);

export type LanguageSignal = {
  chars: number;
  words: number;
  accentedChars: number;
  accentedRatio: number;
  nonEnglishStopwordHits: number;
  nonEnglishStopwordRatio: number;
  confidence: 'likely-english' | 'likely-non-english' | 'insufficient-content';
};

const MIN_CHARS_FOR_ACCENT_SIGNAL = 100;
const MIN_WORDS_FOR_STOPWORD_SIGNAL = 10;
const ACCENT_RATIO_THRESHOLD = 0.025;
const STOPWORD_COUNT_THRESHOLD = 3;
const STOPWORD_RATIO_THRESHOLD = 0.15;

export function analyzeLanguage(text: string): LanguageSignal {
  const chars = text.length;
  const accentedChars = (text.match(ACCENTED_RE) ?? []).length;
  const accentedRatio = chars > 0 ? accentedChars / chars : 0;

  const words = text.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 0);
  let stopwordHits = 0;
  for (const w of words) {
    if (ENGLISH_ONLY_EXCLUSIONS.has(w)) continue;
    if (NON_ENGLISH_STOPWORDS.has(w)) stopwordHits++;
  }
  const stopwordRatio = words.length > 0 ? stopwordHits / words.length : 0;

  const accentSignal = chars >= MIN_CHARS_FOR_ACCENT_SIGNAL && accentedRatio >= ACCENT_RATIO_THRESHOLD;
  const stopwordSignal = words.length >= MIN_WORDS_FOR_STOPWORD_SIGNAL
    && stopwordHits >= STOPWORD_COUNT_THRESHOLD
    && stopwordRatio >= STOPWORD_RATIO_THRESHOLD;

  let confidence: LanguageSignal['confidence'];
  if (chars < 40 || words.length < 5) {
    confidence = 'insufficient-content';
  } else if (accentSignal || stopwordSignal) {
    confidence = 'likely-non-english';
  } else {
    confidence = 'likely-english';
  }

  return {
    chars,
    words: words.length,
    accentedChars,
    accentedRatio,
    nonEnglishStopwordHits: stopwordHits,
    nonEnglishStopwordRatio: stopwordRatio,
    confidence,
  };
}

export const THRESHOLDS = {
  MIN_CHARS_FOR_ACCENT_SIGNAL,
  MIN_WORDS_FOR_STOPWORD_SIGNAL,
  ACCENT_RATIO_THRESHOLD,
  STOPWORD_COUNT_THRESHOLD,
  STOPWORD_RATIO_THRESHOLD,
} as const;
