import { DE } from './de';
import { EN } from './en';
import { I18n, LANG_STORAGE_KEY } from './i18n';

/**
 * The DE/EN contract.
 *
 * `en.ts` is annotated `Strings`, so a *missing* key is already a compile error. What a compile
 * check cannot catch is a key that exists in both but was never translated — copied German sitting
 * in the English dictionary. That is what the second test below is for.
 */
describe('i18n', () => {
  beforeEach(() => localStorage.removeItem(LANG_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(LANG_STORAGE_KEY));

  /** Every leaf, as `a.b.c` → value. */
  function flatten(value: unknown, prefix = ''): Record<string, string> {
    if (typeof value === 'string') {
      return { [prefix]: value };
    }
    if (typeof value !== 'object' || value === null) {
      return {};
    }

    return Object.entries(value).reduce<Record<string, string>>(
      (result, [key, child]) => ({
        ...result,
        ...flatten(child, prefix ? `${prefix}.${key}` : key),
      }),
      {},
    );
  }

  const german = flatten(DE);
  const english = flatten(EN);

  it('translates every German key', () => {
    expect(Object.keys(english).sort()).toEqual(Object.keys(german).sort());
  });

  /**
   * The allow-list is for values that are genuinely identical in both languages — proper nouns,
   * language codes, format patterns that happen to coincide, and words German borrowed from English.
   */
  it('leaves no English value identical to its German counterpart, except where that is correct', () => {
    const legitimatelyIdentical = new Set([
      'app.name',
      'app.dashboard',
      'nav.cockpit',
      'nav.leads',
      'leads.title',
      'leadSource.Website',
      'leadSource.Kleinanzeigen',
      'leadStatus.New',
      'language.de',
      'language.en',
      'filters.status',
      'a11y.statusLabel',
      'angebote.status.Draft',
      'invoices.status.Draft',
      'invoices.status.Sent',
      'projects.status.Active',
      'formats.time',
      // Metric symbols are the same in both languages.
      'units.m2',
      'units.m',
      // 'Status' is the same word in both languages, and 'LLL' is a pattern, not prose.
      'formats.month',
      'leads.columns.status',
      'angebote.columns.status',
      'invoices.columns.status',
      'projects.columns.status',
      'inspections.columns.status',
      'notifications.columns.status',
      'cockpit.money.total',
      // 'Name' and 'optional' are the same word in German and English.
      'leadForm.name',
      'leadForm.optional',
      'users.name',
      'users.columns.name',
      'users.columns.status',
      // A brand name. Translating it would be wrong, not merely unnecessary.
      'contact.whatsApp',
      // "Pos." abbreviates Position in both languages — it is the column marker on the printed
      // quote, not prose.
      'angebotDetail.position',
      // "PDF" is a file format's name in both languages; its accessible label is translated.
      'projectDetail.downloadPdf',
      // "Board" is the same loanword in German and English.
      'leads.viewBoard',
      // Browser-tab titles that repeat two navigation entries spelled the same in both languages.
      'titles.cockpit',
      'titles.leads',
    ]);

    const untranslated = Object.keys(german).filter(
      (key) => !legitimatelyIdentical.has(key) && german[key] === english[key],
    );

    expect(untranslated).toEqual([]);
  });

  it('switches dictionary and locale together', () => {
    const i18n = new I18n();

    expect(i18n.lang()).toBe('de');
    expect(i18n.locale()).toBe('de-DE');
    expect(i18n.t().nav.invoices).toBe(DE.nav.invoices);

    i18n.use('en');

    expect(i18n.locale()).toBe('en-GB');
    expect(i18n.t().nav.invoices).toBe(EN.nav.invoices);
  });

  it('remembers the chosen language across a reload', () => {
    new I18n().use('en');

    // A reload is a fresh service reading what the last one stored.
    const afterReload = new I18n();
    expect(afterReload.lang()).toBe('en');
    expect(afterReload.locale()).toBe('en-GB');

    afterReload.use('de');
    expect(new I18n().lang()).toBe('de');
  });

  it('falls back to German for anything it does not recognise', () => {
    localStorage.setItem(LANG_STORAGE_KEY, 'fr');

    expect(new I18n().lang()).toBe('de');
  });

  it('fills positional placeholders', () => {
    const i18n = new I18n();

    expect(i18n.format('{0}–{1} von {2}', 1, 25, 90)).toBe('1–25 von 90');
  });

  /**
   * German writes `04.08.2026`, English `4 Aug 2026`. Passing the active locale to a pipe translates
   * the words; only a per-language *pattern* fixes the order and the separators (D79).
   */
  it('carries a different date pattern per language, not just different month names', () => {
    expect(DE.formats.date).not.toBe(EN.formats.date);
  });
});
