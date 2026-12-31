import { storage } from './storage';

export type Lang = 'en' | 'tr';

const PREF = 'language';

/** English outside a browser, so unit tests do not depend on the computer's language */
const browserLang = (): Lang =>
  typeof document !== 'undefined' && navigator.language.toLowerCase().startsWith('tr') ? 'tr' : 'en';

function readLang(): Lang {
  const saved = storage.getPref<unknown>(PREF, null);
  return saved === 'tr' || saved === 'en' ? saved : browserLang();
}

let lang = readLang();

/** The arcade's language. The calculator cover is always in English. */
export const getLang = (): Lang => lang;

/** Texts are read while a view is built, so the view has to be built again afterwards. */
export function setLang(next: Lang): void {
  lang = next;
  storage.setPref(PREF, next);
}

type Vars = Record<string, string | number>;

/**
 * Returns a translator for the given texts. The English text is the key, so a text without a
 * Turkish version does not compile. `{name}` in a text is replaced by `vars.name`.
 */
export function createText<K extends string>(tr: Readonly<Record<K, string>>): (text: K, vars?: Vars) => string {
  return (text, vars) => {
    const out: string = lang === 'tr' ? tr[text] : text;
    return vars ? out.replace(/\{(\w+)\}/g, (all, name: string) => String(vars[name] ?? all)) : out;
  };
}

/** 4321 is 4,321 in English and 4.321 in Turkish */
export const formatInteger = (value: number): string =>
  Math.round(value).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US');

/** 1.5 is 1.5 in English and 1,5 in Turkish */
export const formatFixed = (value: number, digits: number): string =>
  lang === 'tr' ? value.toFixed(digits).replace('.', ',') : value.toFixed(digits);

/** For searching: ignores case and accents, and treats the Turkish ı and İ as i */
export const foldText = (text: string): string =>
  text.replace(/[ıİI]/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
