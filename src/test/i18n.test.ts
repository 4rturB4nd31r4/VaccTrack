import { describe, expect, it } from "vitest";
import { DICTS, LANGS, fmt } from "@/lib/i18n";
import { formatSwissDate, maskSwissDate, parseSwissDate } from "@/lib/dates";
import { PX, explain } from "@/mocks/mockEngine";
import type { Lang, VaccineAssessment } from "@/types/contract";

const plural = (l: Lang, n: number) =>
  fmt(n === 1 ? DICTS[l].b_rows : DICTS[l].b_rows_many, { n });

describe("dictionaries", () => {
  it("every language has exactly the English keys, none empty", () => {
    const keys = Object.keys(DICTS.en).sort();
    for (const l of LANGS) {
      expect(Object.keys(DICTS[l]).sort()).toEqual(keys);
      for (const [k, v] of Object.entries(DICTS[l])) expect(v.trim(), `${l}.${k}`).not.toBe("");
    }
  });
  it("placeholders like {n} are kept in every translation", () => {
    for (const [k, v] of Object.entries(DICTS.en)) {
      const ph = (v.match(/\{\w+\}/g) ?? []).sort();
      for (const l of LANGS) {
        expect(
          ((DICTS[l] as Record<string, string>)[k]?.match(/\{\w+\}/g) ?? []).sort(),
          `${l}.${k}`,
        ).toEqual(ph);
      }
    }
  });
  it("uses narrow no-break space before French two-part punctuation", () => {
    expect(DICTS.fr.blockers).toContain("\u202f:");
    expect(DICTS.fr.q_is_pregnant).toContain("\u202f?");
    expect(DICTS.fr.illegibleHint).toContain("\u202f:");
    expect(DICTS.fr.footerAuthors).toContain("\u202f:");
    expect(DICTS.fr.allNotAsked).toContain("\u202f:");
    expect(DICTS.fr.allNo).toContain("\u202f:");
  });
  it("keeps the VaccTracker slogan in English across all supported interface languages", () => {
    for (const l of LANGS) {
      expect(DICTS[l].appName).toBe("VaccTracker");
      expect(DICTS[l].tagline).toBe("On track with your health");
    }
  });
  it("does not mention OpenAI in any UI dictionary", () => {
    for (const l of LANGS) {
      for (const [k, v] of Object.entries(DICTS[l])) {
        expect(v, `${l}.${k}`).not.toMatch(/openai/i);
      }
    }
  });
});

describe("dates are Swiss dd.mm.yyyy in every language", () => {
  it("masks typed digits and round-trips", () => {
    expect(maskSwissDate("14031992")).toBe("14.03.1992");
    expect(formatSwissDate(parseSwissDate("14.03.1992"))).toBe("14.03.1992");
  });
});

describe("plural forms", () => {
  it.each([
    [
      "de",
      "1 markierte Zeile bestätigen oder ignorieren",
      "3 markierte Zeilen bestätigen oder ignorieren",
    ],
    ["fr", "confirmer ou ignorer 1 ligne signalée", "confirmer ou ignorer 3 lignes signalées"],
    ["en", "confirm or ignore 1 flagged row", "confirm or ignore 3 flagged rows"],
    ["it", "confermare o ignorare 1 riga segnalata", "confermare o ignorare 3 righe segnalate"],
  ] as const)("%s", (l, one, many) => {
    expect(plural(l, 1)).toBe(one);
    expect(plural(l, 3)).toBe(many);
  });
});

const a = (status: VaccineAssessment["status"], next: string | null = null, doctor = false) =>
  ({ vaccine_key: "dt_dtpa", status, next_due_date: next, doctor_needed: doctor }) as VaccineAssessment;

describe("patient-facing wording", () => {
  it("uses the formal address (Sie / vous / Lei)", () => {
    expect(PX.de.h).toMatch(/^Ihr /);
    expect(PX.de.doc).toMatch(/Ihrer|Ihrem/);
    expect(PX.fr.h).toMatch(/^Votre /);
    expect(PX.fr.disc).toMatch(/vous/);
    expect(PX.it.h).toMatch(/Suo/);
    expect(PX.it.doc).toMatch(/Suo/);
    expect(`${PX.it.h} ${PX.it.doc} ${PX.it.disc}`).not.toMatch(/\bsuo\b/);
  });
  it("keeps the same courtesy form as the app's referral text", () => {
    expect(DICTS.it.referDoctor).toMatch(/Suo/);
    expect(DICTS.de.referDoctor).toMatch(/Sie/);
  });
  it.each([
    ["de", "Diphtherie / Tetanus / Pertussis (± Polio): Aktuell geschützt bis 2034."],
    ["fr", "Diphtérie / tétanos / coqueluche (± polio)\u202f: Protection à jour jusqu'en 2034."],
    ["en", "Diphtheria / tetanus / pertussis (± polio): Protected until 2034."],
    ["it", "Difterite / tetano / pertosse (± polio): Protezione in regola fino al 2034."],
  ] as const)("%s up-to-date line with year only", (l, line) => {
    expect(explain([a("up_to_date", "2034-03-14")], l).action_items).toEqual([line]);
  });
  it("refers to the doctor when information is missing, and always has a disclaimer", () => {
    for (const l of LANGS) {
      const r = explain([a("information_missing")], l);
      expect(r.language).toBe(l);
      expect(r.action_items[0]).toContain(PX[l].doc);
      expect(r.disclaimer.length).toBeGreaterThan(40);
    }
  });
  it("says nothing is needed when there are no items", () => {
    for (const l of LANGS) expect(explain([], l).plain_summary).toBe(PX[l].none);
  });
});
