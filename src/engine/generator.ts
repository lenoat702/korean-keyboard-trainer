import { combineCharacter } from 'es-hangul';
import { toKeystrokes, unitsOf, WORD_GAP } from '../hangul/text';
import { currentStage } from './curriculum';
import { PASSAGES } from './passages';
import { COMMON_WORDS, WORDS } from './words';

/** Share of words that should contain the focus, when enough such words exist. */
const FOCUS_SHARE = 0.6;
/** Keep adding words until the round has at least this many keystrokes. */
const ROUND_KEYSTROKES = 50;
/** Below this many real words, made-up syllables top up the pool. */
const MIN_POOL = 8;

const VOWELS = new Set('ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅛㅜㅠㅡㅣ');
// ㄸ ㅃ ㅉ never end a syllable.
const NO_FINAL = new Set('ㄸㅃㅉ');
const isJamo = (c: string) => /^[ㄱ-ㅣ]$/.test(c);

/** Two jamo typed back to back, e.g. ['ㄹ', 'ㅣ']. */
export type Pair = readonly [from: string, to: string];

export interface GenerateOptions {
  unlocked: readonly string[];
  /** A unit to feature: a jamo or a pattern. */
  focus?: string;
  /** A key-to-key transition to feature instead of a unit. */
  pair?: Pair;
  random?: () => number;
  /** Minimum length in keystrokes; a normal round is ROUND_KEYSTROKES. */
  keystrokes?: number;
  /** Free text reached (stage 10): proverbs and paragraphs join the sentences. */
  freeText?: boolean;
}

/**
 * Whether a pair drill can feature this pair. A vowel-to-vowel pair (a compound vowel) can only be
 * built from real words, so it needs one that contains it; the other pairs can always be made up.
 */
export function canDrillPair(unlocked: readonly string[], [from, to]: Pair): boolean {
  if (!(VOWELS.has(from) && VOWELS.has(to))) return true;
  return practiceWords(unlocked).some((w) => hasPair(w, [from, to]));
}

export function hasPair(word: string, [from, to]: Pair): boolean {
  const ks = toKeystrokes(word);
  return ks.some((k, i) => k === from && ks[i + 1] === to);
}

/**
 * A round of practice text using only unlocked units, leaning on the focus unit or pair.
 * Words until stage 9, then whole sentences; a pair drill always uses words.
 */
export function generateText({
  unlocked,
  focus,
  pair,
  random = Math.random,
  keystrokes: length = ROUND_KEYSTROKES,
  freeText = false,
}: GenerateOptions): string {
  const stage = currentStage(unlocked);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];

  const passages = practicePassages(unlocked, freeText);
  if (!pair) {
    if (passages.length > 0) return passageText(passages, focus, random, length);
  } else if (!pair.every(isJamo)) {
    // A pair with punctuation or a digit (ㅛ → .) only occurs in sentences, never in words.
    const withPairs = passages.filter((p) => hasPair(p, pair));
    if (withPairs.length > 0) return passageText(withPairs, undefined, random, length);
  }

  const pool = practiceWords(unlocked);
  const make = madeUp(unlocked, stage >= 2, random);

  // What counts as "featuring" the target, and how to make up a word that does.
  // Word gaps live between words, so their drills lean on the everyday words instead.
  const features = pair
    ? (w: string) => hasPair(w, pair)
    : focus === WORD_GAP
      ? (w: string) => COMMON_WORDS.has(w)
      : focus
        ? (w: string) => unitsOf(w).has(focus)
        : undefined;
  const madeUpFeature = pair ? () => make.withPair(pair) : focus?.length === 1 ? () => make.withUnit(focus) : undefined;
  const featurePool = features ? pool.filter(features) : [];

  const words: string[] = [];
  let keystrokes = 0;
  let featured = 0;
  while (keystrokes < length) {
    // Deterministic share rather than a coin flip, so short rounds don't drift far from it.
    const wantFeature = features !== undefined && featured < FOCUS_SHARE * (words.length + 1);
    let word: string | undefined;
    if (wantFeature) {
      // Real words when there are enough; otherwise made-up ones, which can't carry a pattern unit.
      const real = featurePool.length >= 3 || (featurePool.length > 0 && !madeUpFeature);
      word = real ? pick(featurePool) : madeUpFeature?.();
    }
    word ??= pool.length >= MIN_POOL || random() < pool.length / MIN_POOL ? pick(pool) : make.plain();

    if (word === words.at(-1)) continue;
    if (features?.(word)) featured++;
    words.push(word);
    keystrokes += toKeystrokes(word).length + 1;
  }
  return words.join(' ');
}

/** Real words that use only unlocked units and belong to the current stage or earlier. */
export function practiceWords(unlocked: readonly string[]): string[] {
  const allowed = new Set(unlocked);
  const stage = currentStage(unlocked);
  return WORDS.filter((w) => w.stage <= stage && [...unitsOf(w.text)].every((u) => allowed.has(u))).map((w) => w.text);
}

/** Sentences, plus proverbs and paragraphs in free text, that need nothing still locked. */
export function practicePassages(unlocked: readonly string[], freeText = false): string[] {
  const allowed = new Set(unlocked);
  return PASSAGES.filter((p) => (p.stage === 9 || freeText) && [...unitsOf(p.text)].every((u) => allowed.has(u))).map(
    (p) => p.text,
  );
}

/** Whole passages until the round is long enough, the same share of them featuring the focus as with words. */
function passageText(pool: readonly string[], focus: string | undefined, random: () => number, length: number): string {
  const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)];
  const featurePool = focus ? pool.filter((p) => unitsOf(p).has(focus)) : [];
  const parts: string[] = [];
  let keystrokes = 0;
  let featured = 0;
  while (keystrokes < length) {
    // Never repeat the previous passage: a pool with a single featuring passage then falls back to the full pool.
    const last = parts.at(-1);
    const fresh = (list: readonly string[]) => {
      const others = list.filter((p) => p !== last);
      return others.length > 0 ? others : list;
    };
    const featureOptions = featurePool.filter((p) => p !== last);
    const wantFeature = featureOptions.length > 0 && featured < FOCUS_SHARE * (parts.length + 1);
    const passage = pick(wantFeature ? featureOptions : fresh(pool));
    if (featurePool.includes(passage)) featured++;
    parts.push(passage);
    keystrokes += toKeystrokes(passage).length + 1;
  }
  return parts.join(' ');
}

/** A repeatable pseudo-random source (mulberry32), so a seed always gives the same text. */
export function seededRandom(seed: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds one- or two-syllable made-up words from unlocked keys, for when real words run short.
 * Finals appear from stage 2.
 */
function madeUp(unlocked: readonly string[], finals: boolean, random: () => number) {
  const vowels = unlocked.filter((u) => VOWELS.has(u));
  const consonants = unlocked.filter((u) => u.length === 1 && !VOWELS.has(u));
  const enders = consonants.filter((c) => !NO_FINAL.has(c));
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];

  const syllable = (initial = pick(consonants), vowel = pick(vowels), final?: string) =>
    combineCharacter(initial, vowel, final ?? (finals && random() < 0.35 ? pick(enders) : ''));
  const open = (initial = pick(consonants), vowel = pick(vowels)) => combineCharacter(initial, vowel, '');
  const maybeMore = (word: string) => (random() < 0.5 ? word : word + syllable());

  return {
    plain: () => maybeMore(syllable()),

    withUnit(unit: string): string {
      if (VOWELS.has(unit)) return maybeMore(syllable(undefined, unit));
      if (finals && !NO_FINAL.has(unit) && random() < 0.3) return maybeMore(syllable(undefined, undefined, unit));
      return maybeMore(syllable(unit));
    },

    /** A made-up word containing the pair, or undefined if the pair can't be built that way. */
    withPair([from, to]: Pair): string | undefined {
      // Punctuation and digits can't be built into a syllable.
      if (!isJamo(from) || !isJamo(to)) return undefined;
      const fromVowel = VOWELS.has(from);
      const toVowel = VOWELS.has(to);
      // Consonant then vowel: the start of a syllable (나).
      if (!fromVowel && toVowel) return maybeMore(syllable(from, to));
      // Vowel then consonant: a final (안), or the next syllable's start (아나).
      if (fromVowel && !toVowel) {
        return finals && !NO_FINAL.has(to) && random() < 0.5 ? syllable(undefined, from, to) : open(undefined, from) + syllable(to);
      }
      // Consonant then consonant: a final followed by the next syllable's start (안나).
      if (!fromVowel && !toVowel && finals && !NO_FINAL.has(from)) return syllable(undefined, undefined, from) + open(to);
      // Vowel then vowel is a compound vowel; leave those to real words.
      return undefined;
    },
  };
}
