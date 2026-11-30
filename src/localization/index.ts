import { SupportedLanguage } from '../types';
import { enStrings, LocalizationStrings } from './en/strings';
import { urStrings } from './ur/strings';

export const getStrings = (lang: SupportedLanguage): LocalizationStrings => {
  return lang === 'ur' ? urStrings : enStrings;
};

export const isRTL = (lang: SupportedLanguage): boolean => {
  return lang === 'ur';
};

export { enStrings, urStrings };
export type { LocalizationStrings };
