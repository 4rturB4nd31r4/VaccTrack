// Frozen mock /extract sessions built from all five fictional GSK data-pack booklets (B1–B5).
// Coordinates are normalized 0..1 on 1920x1404 double-page photos served from /public/booklets/.
import type {
  BookletPage,
  ExtractedField,
  Region,
  VaccinationEntry,
  VaccineSessionPayload,
} from "@/types/contract";
import {
  applyDateInferenceConfidence,
  formatNormalizedDate,
  parseRawDate,
} from "@/lib/dates";
import { emptySession } from "@/lib/session";
import { isValidCommaList } from "@/lib/review";
export { emptySession } from "@/lib/session";

export type DemoId = "B1" | "B2" | "B3" | "B4" | "B5";
export const DEMOS: { id: DemoId; label: string; canton: string }[] = [
  { id: "B1", label: "B1 · Meier (ZH)", canton: "ZH" },
  { id: "B2", label: "B2 · Rochat (NE)", canton: "NE" },
  { id: "B3", label: "B3 · Zbinden (BE)", canton: "BE" },
  { id: "B4", label: "B4 · Furrer (VS)", canton: "VS" },
  { id: "B5", label: "B5 · Morand (VD)", canton: "VD" },
];

const page = (i: number, filename: string): BookletPage => ({
  page_index: i,
  page_id: `page_${i}`,
  filename,
  width_px: 1920,
  height_px: 1404,
  rotation_deg: 0,
  src: `/booklets/${filename}`,
});

const R = (page_index: number, x: number, y: number, width: number, height: number): Region => ({
  page_index,
  x,
  y,
  width,
  height,
});

const field = (
  anchor_id: string,
  value: string | null,
  confidence: number,
  region: Region | null,
  forceReview = false,
): ExtractedField => {
  const invalidList =
    (anchor_id === "patient_allergies" || anchor_id === "patient_remarks") &&
    !isValidCommaList(value);
  const needs = invalidList || forceReview || confidence < 0.85;
  return {
    anchor_id,
    value,
    confidence,
    read_status: invalidList ? "unverifiable" : needs ? "needs_review" : "verified",
    needs_review: needs,
    verified_by_pharmacist: false,
    source_region: region,
  };
};

type RowIn = Partial<VaccinationEntry> &
  Pick<
    VaccinationEntry,
    "id" | "page_section" | "date_raw" | "vaccine_raw" | "mapped_antigens" | "confidence"
  >;

const row = (r: RowIn): VaccinationEntry => {
  const needs = r.read_status
    ? r.read_status !== "verified"
    : r.confidence < 0.85 ||
      r.date_precision === "year_only" ||
      r.date_precision === "month_year" ||
      r.date_precision === "illegible";
  const src = r.source_region ?? null;
  const derivedFieldRegions =
    r.field_regions !== undefined
      ? r.field_regions
      : src
        ? {
            date: R(src.page_index, src.x, src.y, Number((src.width * 0.24).toFixed(4)), src.height),
            vaccine: R(
              src.page_index,
              Number((src.x + src.width * 0.24).toFixed(4)),
              src.y,
              Number((src.width * 0.42).toFixed(4)),
              src.height,
            ),
          }
        : null;
  return {
    source: "ocr",
    date_parsed: null,
    date_year: null,
    date_month: null,
    date_precision: "full",
    lot_number: null,
    has_official_stamp: true,
    notes: null,
    read_status: needs ? "needs_review" : "verified",
    needs_review: needs,
    verified_by_pharmacist: false,
    source_region: src,
    field_regions: derivedFieldRegions,
    ...r,
    ...(r.field_regions === undefined ? { field_regions: derivedFieldRegions } : {}),
  };
};

const full = (iso: string) => {
  const [y, m] = iso.split("-");
  return {
    date_parsed: iso,
    date_year: Number(y),
    date_month: Number(m),
    date_precision: "full" as const,
  };
};

const yearOnly = (year: number) => ({
  date_parsed: null,
  date_year: year,
  date_month: null,
  date_precision: "year_only" as const,
});

const DTP_DE = "Diphtherie · Tetanus · Pertussis · Poliomyelitis";
const DTP_FR = "Diphtérie · Tétanos · Coqueluche · Poliomyélite";
const rightRow = (pageIndex: number, y: number) => R(pageIndex, 0.52, y, 0.37, 0.078);
const leftRow = (pageIndex: number, y: number) => R(pageIndex, 0.1, y, 0.38, 0.08);

function b1Rows(): VaccinationEntry[] {
  return [
    row({
      id: "vac_01",
      page_section: DTP_DE,
      date_raw: "16.6.92",
      ...full("1992-06-16"),
      vaccine_raw: "DiTePer + Polio",
      mapped_antigens: ["d", "T", "pa", "IPV"],
      confidence: 0.82,
      source_region: rightRow(0, 0.21),
    }),
    row({
      id: "vac_02",
      page_section: DTP_DE,
      date_raw: "20.8.92",
      ...full("1992-08-20"),
      vaccine_raw: "DiTePer + Polio",
      mapped_antigens: ["d", "T", "pa", "IPV"],
      confidence: 0.9,
      source_region: rightRow(0, 0.295),
    }),
    row({
      id: "vac_03",
      page_section: DTP_DE,
      date_raw: "22.10.92",
      ...full("1992-10-22"),
      vaccine_raw: "DiTePer + Polio",
      mapped_antigens: ["d", "T", "pa", "IPV"],
      confidence: 0.9,
      source_region: rightRow(0, 0.375),
    }),
    row({
      id: "vac_04",
      page_section: DTP_DE,
      date_raw: "5.11.93",
      ...full("1993-11-05"),
      vaccine_raw: "DTP-Polio",
      mapped_antigens: ["d", "T", "pa", "IPV"],
      confidence: 0.88,
      source_region: rightRow(0, 0.455),
    }),
    row({
      id: "vac_05",
      page_section: DTP_DE,
      date_raw: "12.9.97",
      ...full("1997-09-12"),
      vaccine_raw: "DTPa-IPV",
      mapped_antigens: ["d", "T", "pa", "IPV"],
      confidence: 0.86,
      source_region: rightRow(0, 0.545),
    }),
    row({
      id: "vac_06",
      page_section: DTP_DE,
      date_raw: "03.10.2006",
      ...full("2006-10-03"),
      vaccine_raw: "dT",
      mapped_antigens: ["d", "T"],
      confidence: 0.95,
      source_region: rightRow(0, 0.63),
    }),
    row({
      id: "vac_07",
      page_section: DTP_DE,
      date_raw: "22.05.2017",
      ...full("2017-05-22"),
      vaccine_raw: "Boostrix",
      mapped_antigens: ["d", "T", "pa"],
      lot_number: "AC37B514BA",
      confidence: 0.98,
      source_region: rightRow(0, 0.705),
      field_regions: {
        date: R(0, 0.52, 0.705, 0.08, 0.075),
        vaccine: R(0, 0.6, 0.705, 0.145, 0.075),
      },
    }),
    row({
      id: "vac_08",
      page_section: "Masern · Mumps · Röteln",
      date_raw: "28.5.93",
      ...full("1993-05-28"),
      vaccine_raw: "MMR-II",
      mapped_antigens: ["MMR"],
      confidence: 0.86,
      source_region: leftRow(1, 0.21),
    }),
    row({
      id: "vac_09",
      page_section: "Masern · Mumps · Röteln",
      date_raw: "12.9.97",
      ...full("1997-09-12"),
      vaccine_raw: "MMR",
      mapped_antigens: ["MMR"],
      confidence: 0.88,
      source_region: leftRow(1, 0.295),
    }),
    row({
      id: "vac_10",
      page_section: "FSME",
      date_raw: "3.4.15",
      ...full("2015-04-03"),
      vaccine_raw: "FSME-Immun 0,5 ml",
      mapped_antigens: ["FSME"],
      lot_number: "VR2Q41",
      confidence: 0.74,
      review_note: "Same lot as next dose — check date",
      source_region: rightRow(1, 0.195),
    }),
    row({
      id: "vac_11",
      page_section: "FSME",
      date_raw: "08.05.2015",
      ...full("2015-05-08"),
      vaccine_raw: "FSME-Immun 0,5 ml",
      mapped_antigens: ["FSME"],
      lot_number: "VR2Q41",
      confidence: 0.96,
      source_region: rightRow(1, 0.28),
    }),
    row({
      id: "vac_12",
      page_section: "FSME",
      date_raw: "19/1.16",
      date_precision: "illegible",
      vaccine_raw: "FSME Immun",
      mapped_antigens: ["FSME"],
      confidence: 0.41,
      read_status: "unverifiable",
      review_note: "Handwritten date not reliably readable",
      source_region: rightRow(1, 0.36),
    }),
    row({
      id: "vac_13",
      page_section: "Andere Impfungen",
      date_raw: "14.6.2004",
      ...full("2004-06-14"),
      vaccine_raw: "Engerix-B 20",
      mapped_antigens: ["HBV"],
      lot_number: "AHBVB611AE",
      confidence: 0.93,
      source_region: leftRow(2, 0.225),
    }),
    row({
      id: "vac_14",
      page_section: "Andere Impfungen",
      date_raw: "13.12.2004",
      ...full("2004-12-13"),
      vaccine_raw: "Engerix-B 20",
      mapped_antigens: ["HBV"],
      lot_number: "AHBVB698AB",
      confidence: 0.93,
      source_region: leftRow(2, 0.31),
    }),
    row({
      id: "vac_15",
      page_section: "Andere Impfungen",
      date_raw: "12.06.21",
      ...full("2021-06-12"),
      vaccine_raw: "Comirnaty",
      mapped_antigens: ["COVID19"],
      lot_number: "FE2083",
      confidence: 0.9,
      source_region: leftRow(2, 0.395),
    }),
    row({
      id: "vac_16",
      page_section: "Andere Impfungen",
      date_raw: "10.07.21",
      ...full("2021-07-10"),
      vaccine_raw: "Comirnaty",
      mapped_antigens: ["COVID19"],
      lot_number: "FF0680",
      confidence: 0.9,
      source_region: leftRow(2, 0.48),
    }),
  ];
}

function b2Rows(): VaccinationEntry[] {
  return [
    row({
      id: "b2_vac_01",
      page_section: DTP_FR,
      date_raw: "1977",
      ...yearOnly(1977),
      vaccine_raw: "rappel Tétanos",
      mapped_antigens: ["T"],
      has_official_stamp: false,
      notes: "(recopié)",
      confidence: 0.71,
      read_status: "needs_review",
      source_region: rightRow(0, 0.215),
    }),
    row({
      id: "b2_vac_02",
      page_section: DTP_FR,
      date_raw: "14.5.84",
      ...full("1984-05-14"),
      vaccine_raw: "Td",
      mapped_antigens: ["d", "T"],
      confidence: 0.89,
      source_region: rightRow(0, 0.3),
    }),
    row({
      id: "b2_vac_03",
      page_section: DTP_FR,
      date_raw: "07.09.2004",
      ...full("2004-09-07"),
      vaccine_raw: "Td-pur",
      mapped_antigens: ["d", "T"],
      lot_number: "4402312C",
      confidence: 0.97,
      source_region: rightRow(0, 0.385),
    }),
    row({
      id: "b2_vac_04",
      page_section: "Grippe saisonnière (influenza)",
      date_raw: "21.10.2024",
      ...full("2024-10-21"),
      vaccine_raw: "Vaxigrip Tetra",
      mapped_antigens: ["INFLUENZA"],
      lot_number: "X3K521V",
      confidence: 0.98,
      source_region: leftRow(1, 0.215),
    }),
    row({
      id: "b2_vac_05",
      page_section: "Grippe saisonnière (influenza)",
      date_raw: "03.11.2025",
      ...full("2025-11-03"),
      vaccine_raw: "Vaxigrip",
      mapped_antigens: ["INFLUENZA"],
      lot_number: "Y1M207V",
      confidence: 0.98,
      source_region: leftRow(1, 0.295),
    }),
    row({
      id: "b2_vac_06",
      page_section: "Grippe saisonnière (influenza)",
      date_raw: "03.11.2025",
      ...full("2025-11-03"),
      vaccine_raw: "Spikevax LP.8.1",
      mapped_antigens: ["COVID19"],
      lot_number: "3008471",
      confidence: 0.92,
      source_region: leftRow(1, 0.375),
    }),
    row({
      id: "b2_vac_07",
      page_section: "Autres vaccinations",
      date_raw: "15.10.2026",
      ...full("2026-10-15"),
      vaccine_raw: "Shingrix",
      mapped_antigens: ["HZ"],
      lot_number: "AZOSE21BB",
      notes: "1re dose",
      confidence: 0.97,
      source_region: rightRow(1, 0.2),
    }),
  ];
}

function b3Rows(): VaccinationEntry[] {
  return [
    row({
      id: "b3_vac_01",
      page_section: DTP_DE,
      date_raw: "1968",
      ...yearOnly(1968),
      vaccine_raw: "Tetanus",
      mapped_antigens: ["T"],
      has_official_stamp: false,
      notes: "lt. Pat.",
      confidence: 0.65,
      read_status: "needs_review",
      source_region: rightRow(0, 0.21),
    }),
    row({
      id: "b3_vac_02",
      page_section: DTP_DE,
      date_raw: "2.7.1990",
      ...full("1990-07-02"),
      vaccine_raw: "Td",
      mapped_antigens: ["d", "T"],
      confidence: 0.91,
      source_region: rightRow(0, 0.295),
    }),
    row({
      id: "b3_vac_03",
      page_section: DTP_DE,
      date_raw: "16.03.2010",
      ...full("2010-03-16"),
      vaccine_raw: "Revaxis",
      mapped_antigens: ["d", "T", "IPV"],
      lot_number: "E0291-1",
      confidence: 0.97,
      source_region: rightRow(0, 0.375),
    }),
    row({
      id: "b3_vac_04",
      page_section: "Frühsommer-Meningoenzephalitis (FSME)",
      date_raw: "12.4.99",
      ...full("1999-04-12"),
      vaccine_raw: "Encepur N",
      mapped_antigens: ["FSME"],
      lot_number: "128011",
      confidence: 0.94,
      source_region: leftRow(1, 0.21),
    }),
    row({
      id: "b3_vac_05",
      page_section: "Frühsommer-Meningoenzephalitis (FSME)",
      date_raw: "17.5.99",
      ...full("1999-05-17"),
      vaccine_raw: "Encepur N",
      mapped_antigens: ["FSME"],
      lot_number: "128011",
      confidence: 0.94,
      source_region: leftRow(1, 0.295),
    }),
    row({
      id: "b3_vac_06",
      page_section: "Frühsommer-Meningoenzephalitis (FSME)",
      date_raw: "6.3.2000",
      ...full("2000-03-06"),
      vaccine_raw: "Encepur",
      mapped_antigens: ["FSME"],
      confidence: 0.9,
      source_region: leftRow(1, 0.375),
    }),
    row({
      id: "b3_vac_07",
      page_section: "Frühsommer-Meningoenzephalitis (FSME)",
      date_raw: "20.05.2008",
      ...full("2008-05-20"),
      vaccine_raw: "FSME-Immun 0,5 ml",
      mapped_antigens: ["FSME"],
      lot_number: "VNR1F03A",
      notes: "Auffrischung",
      confidence: 0.97,
      source_region: leftRow(1, 0.465),
    }),
    row({
      id: "b3_vac_08",
      page_section: "Grippe (Influenza)",
      date_raw: "24.10.23",
      ...full("2023-10-24"),
      vaccine_raw: "Efluelda",
      mapped_antigens: ["INFLUENZA"],
      lot_number: "W5J33",
      confidence: 0.96,
      source_region: rightRow(1, 0.21),
    }),
    row({
      id: "b3_vac_09",
      page_section: "Grippe (Influenza)",
      date_raw: "29.10.24",
      ...full("2024-10-29"),
      vaccine_raw: "Efluelda",
      mapped_antigens: ["INFLUENZA"],
      lot_number: "X2C81",
      confidence: 0.96,
      source_region: rightRow(1, 0.295),
    }),
    row({
      id: "b3_vac_10",
      page_section: "Grippe (Influenza)",
      date_raw: "21.10.25",
      ...full("2025-10-21"),
      vaccine_raw: "Efluelda",
      mapped_antigens: ["INFLUENZA"],
      lot_number: "Y0P46",
      confidence: 0.96,
      source_region: rightRow(1, 0.375),
    }),
    row({
      id: "b3_vac_11",
      page_section: "Grippe (Influenza)",
      date_raw: "20.10.25",
      ...full("2025-10-20"),
      vaccine_raw: "Comirnaty LP.8.1",
      mapped_antigens: ["COVID19"],
      confidence: 0.91,
      source_region: rightRow(1, 0.455),
    }),
    row({
      id: "b3_vac_12",
      page_section: "Andere Impfungen",
      date_raw: "09.10.2013",
      ...full("2013-10-09"),
      vaccine_raw: "Pneumovax 23",
      mapped_antigens: ["PNEUMO"],
      lot_number: "K011378",
      notes: "Pneumokokken PPV23",
      confidence: 0.98,
      source_region: leftRow(2, 0.21),
    }),
    row({
      id: "b3_vac_13",
      page_section: "Andere Impfungen",
      date_raw: "04.03.2022",
      ...full("2022-03-04"),
      vaccine_raw: "Shingrix",
      mapped_antigens: ["HZ"],
      lot_number: "AZOSE11AA",
      confidence: 0.98,
      source_region: leftRow(2, 0.295),
    }),
    row({
      id: "b3_vac_14",
      page_section: "Andere Impfungen",
      date_raw: "13.05.2022",
      ...full("2022-05-13"),
      vaccine_raw: "Shingrix",
      mapped_antigens: ["HZ"],
      lot_number: "AZOSE17AB",
      confidence: 0.98,
      source_region: leftRow(2, 0.375),
    }),
    row({
      id: "b3_vac_15",
      page_section: "Andere Impfungen",
      date_raw: "28.4.21",
      ...full("2021-04-28"),
      vaccine_raw: "Covid Comirnaty",
      mapped_antigens: ["COVID19"],
      has_official_stamp: false,
      notes: "1.",
      confidence: 0.87,
      source_region: leftRow(2, 0.46),
    }),
    row({
      id: "b3_vac_16",
      page_section: "Andere Impfungen",
      date_raw: "26.5.21",
      ...full("2021-05-26"),
      vaccine_raw: "Covid Comirnaty",
      mapped_antigens: ["COVID19"],
      has_official_stamp: false,
      notes: "2.",
      confidence: 0.87,
      source_region: leftRow(2, 0.54),
    }),
    row({
      id: "b3_vac_17",
      page_section: "Andere Impfungen",
      date_raw: "15.12.21",
      ...full("2021-12-15"),
      vaccine_raw: "Covid Comirnaty Booster",
      mapped_antigens: ["COVID19"],
      has_official_stamp: false,
      confidence: 0.88,
      source_region: leftRow(2, 0.625),
    }),
  ];
}

function b4Rows(): VaccinationEntry[] {
  return [
    row({
      id: "b4_vac_01",
      page_section: DTP_DE,
      date_raw: "3.4.81",
      ...full("1981-04-03"),
      vaccine_raw: "DiTe Per Polio",
      mapped_antigens: ["d", "T", "pa", "IPV"],
      has_official_stamp: false,
      confidence: 0.86,
      source_region: rightRow(0, 0.215),
    }),
    row({
      id: "b4_vac_02",
      page_section: DTP_DE,
      date_raw: "8.6.81",
      ...full("1981-06-08"),
      vaccine_raw: "DiTe Per Polio",
      mapped_antigens: ["d", "T", "pa", "IPV"],
      has_official_stamp: false,
      confidence: 0.86,
      source_region: rightRow(0, 0.3),
    }),
    row({
      id: "b4_vac_03",
      page_section: DTP_DE,
      date_raw: "10.8.81",
      ...full("1981-08-10"),
      vaccine_raw: "DiTe Per Polio",
      mapped_antigens: ["d", "T", "pa", "IPV"],
      has_official_stamp: false,
      confidence: 0.86,
      source_region: rightRow(0, 0.385),
    }),
    row({
      id: "b4_vac_04",
      page_section: DTP_DE,
      date_raw: "2.5.86",
      ...full("1986-05-02"),
      vaccine_raw: "DiTe Polio",
      mapped_antigens: ["d", "T", "IPV"],
      has_official_stamp: false,
      confidence: 0.86,
      source_region: rightRow(0, 0.465),
    }),
    row({
      id: "b4_vac_05",
      page_section: DTP_DE,
      date_raw: "1996",
      ...yearOnly(1996),
      vaccine_raw: "dT",
      mapped_antigens: ["d", "T"],
      confidence: 0.8,
      read_status: "needs_review",
      source_region: rightRow(0, 0.55),
    }),
    row({
      id: "b4_vac_06",
      page_section: DTP_DE,
      date_raw: "14.09.2006",
      ...full("2006-09-14"),
      vaccine_raw: "Boostrix Polio",
      mapped_antigens: ["d", "T", "pa", "IPV"],
      lot_number: "AC20B027AB",
      confidence: 0.98,
      source_region: rightRow(0, 0.63),
    }),
    row({
      id: "b4_vac_07",
      page_section: "Frühsommer-Meningoenzephalitis (FSME)",
      date_raw: "02.04.2020",
      ...full("2020-04-02"),
      vaccine_raw: "Encepur N",
      mapped_antigens: ["FSME"],
      lot_number: "309741D",
      confidence: 0.97,
      source_region: leftRow(1, 0.195),
    }),
    row({
      id: "b4_vac_08",
      page_section: "Frühsommer-Meningoenzephalitis (FSME)",
      date_raw: "04.05.2020",
      ...full("2020-05-04"),
      vaccine_raw: "Encepur N",
      mapped_antigens: ["FSME"],
      lot_number: "309741D",
      confidence: 0.97,
      source_region: leftRow(1, 0.28),
    }),
    row({
      id: "b4_vac_09",
      page_section: "Andere Impfungen",
      date_raw: "11.3.02",
      ...full("2002-03-11"),
      vaccine_raw: "Twinrix 720/20",
      mapped_antigens: ["HAV", "HBV"],
      lot_number: "AHABB204AE",
      confidence: 0.96,
      source_region: rightRow(1, 0.225),
    }),
    row({
      id: "b4_vac_10",
      page_section: "Andere Impfungen",
      date_raw: "15.4.02",
      ...full("2002-04-15"),
      vaccine_raw: "Twinrix",
      mapped_antigens: ["HAV", "HBV"],
      confidence: 0.9,
      source_region: rightRow(1, 0.31),
    }),
    row({
      id: "b4_vac_11",
      page_section: "Andere Impfungen",
      date_raw: "7.10.02",
      ...full("2002-10-07"),
      vaccine_raw: "Twinrix",
      mapped_antigens: ["HAV", "HBV"],
      confidence: 0.9,
      source_region: rightRow(1, 0.395),
    }),
    row({
      id: "b4_vac_12",
      page_section: "Andere Impfungen",
      date_raw: "22.6.05",
      ...full("2005-06-22"),
      vaccine_raw: "Mencevax ACWY (Reise)",
      mapped_antigens: ["MEN_ACWY"],
      confidence: 0.92,
      source_region: rightRow(1, 0.48),
    }),
    row({
      id: "b4_vac_13",
      page_section: "Andere Impfungen",
      date_raw: "?.06.2013",
      date_precision: "illegible",
      vaccine_raw: "Dukor.. 2x",
      mapped_antigens: [],
      confidence: 0.34,
      read_status: "unverifiable",
      review_note: "Smudged / partially illegible entry",
      source_region: rightRow(1, 0.565),
    }),
    row({
      id: "b4_vac_14",
      page_section: "Andere Impfungen",
      date_raw: "29.5.21",
      ...full("2021-05-29"),
      vaccine_raw: "Spikevax",
      mapped_antigens: ["COVID19"],
      has_official_stamp: false,
      confidence: 0.89,
      source_region: rightRow(1, 0.65),
    }),
    row({
      id: "b4_vac_15",
      page_section: "Andere Impfungen",
      date_raw: "26.6.21",
      ...full("2021-06-26"),
      vaccine_raw: "Spikevax",
      mapped_antigens: ["COVID19"],
      has_official_stamp: false,
      confidence: 0.89,
      source_region: rightRow(1, 0.73),
    }),
  ];
}

function b5Rows(): VaccinationEntry[] {
  return [
    row({
      id: "b5_vac_01",
      page_section: DTP_FR,
      date_raw: "30.11.07",
      ...full("2007-11-30"),
      vaccine_raw: "Infanrix hexa",
      mapped_antigens: ["d", "T", "pa", "IPV", "Hib", "HBV"],
      lot_number: "A21CA376A",
      confidence: 0.97,
      source_region: rightRow(0, 0.215),
    }),
    row({
      id: "b5_vac_02",
      page_section: DTP_FR,
      date_raw: "31.01.08",
      ...full("2008-01-31"),
      vaccine_raw: "Infanrix hexa",
      mapped_antigens: ["d", "T", "pa", "IPV", "Hib", "HBV"],
      lot_number: "A21CA376A",
      confidence: 0.97,
      source_region: rightRow(0, 0.3),
    }),
    row({
      id: "b5_vac_03",
      page_section: DTP_FR,
      date_raw: "28.03.08",
      ...full("2008-03-28"),
      vaccine_raw: "Infanrix hexa",
      mapped_antigens: ["d", "T", "pa", "IPV", "Hib", "HBV"],
      lot_number: "A21CA412B",
      confidence: 0.97,
      source_region: rightRow(0, 0.385),
    }),
    row({
      id: "b5_vac_04",
      page_section: DTP_FR,
      date_raw: "15.10.08",
      ...full("2008-10-15"),
      vaccine_raw: "Infanrix hexa",
      mapped_antigens: ["d", "T", "pa", "IPV", "Hib", "HBV"],
      lot_number: "A21CA458A",
      confidence: 0.97,
      source_region: rightRow(0, 0.465),
    }),
    row({
      id: "b5_vac_05",
      page_section: DTP_FR,
      date_raw: "12.10.11",
      ...full("2011-10-12"),
      vaccine_raw: "Infanrix DTPa-IPV",
      mapped_antigens: ["d", "T", "pa", "IPV"],
      lot_number: "AC14B102AA",
      confidence: 0.98,
      source_region: rightRow(0, 0.55),
    }),
    row({
      id: "b5_vac_06",
      page_section: DTP_FR,
      date_raw: "04.06.19",
      ...full("2019-06-04"),
      vaccine_raw: "Boostrix",
      mapped_antigens: ["d", "T", "pa"],
      lot_number: "AC37B781AD",
      confidence: 0.98,
      source_region: rightRow(0, 0.635),
    }),
    row({
      id: "b5_vac_07",
      page_section: "Rougeole · Oreillons · Rubéole",
      date_raw: "02.10.08",
      ...full("2008-10-02"),
      vaccine_raw: "Priorix",
      mapped_antigens: ["MMR"],
      lot_number: "A69CB540A",
      confidence: 0.97,
      source_region: leftRow(1, 0.195),
    }),
    row({
      id: "b5_vac_08",
      page_section: "Rougeole · Oreillons · Rubéole",
      date_raw: "08.01.09",
      ...full("2009-01-08"),
      vaccine_raw: "Priorix",
      mapped_antigens: ["MMR"],
      lot_number: "A69CB566C",
      confidence: 0.97,
      source_region: leftRow(1, 0.28),
    }),
    row({
      id: "b5_vac_09",
      page_section: "Autres vaccinations",
      date_raw: "04.06.19",
      ...full("2019-06-04"),
      vaccine_raw: "Menveo",
      mapped_antigens: ["MEN_ACWY"],
      lot_number: "M18036",
      confidence: 0.97,
      source_region: rightRow(1, 0.195),
    }),
    row({
      id: "b5_vac_10",
      page_section: "Autres vaccinations",
      date_raw: "04.06.19",
      ...full("2019-06-04"),
      vaccine_raw: "Gardasil 9",
      mapped_antigens: ["HPV"],
      lot_number: "S014597",
      confidence: 0.97,
      source_region: rightRow(1, 0.28),
    }),
    row({
      id: "b5_vac_11",
      page_section: "Autres vaccinations",
      date_raw: "10.12.19",
      ...full("2019-12-10"),
      vaccine_raw: "Gardasil 9",
      mapped_antigens: ["HPV"],
      lot_number: "S016022",
      confidence: 0.97,
      source_region: rightRow(1, 0.365),
    }),
    row({
      id: "b5_vac_12",
      page_section: "Autres vaccinations",
      date_raw: "10.12.19",
      ...full("2019-12-10"),
      vaccine_raw: "Engerix-B 20",
      mapped_antigens: ["HBV"],
      lot_number: "AHBVC421AF",
      confidence: 0.97,
      source_region: rightRow(1, 0.45),
    }),
    row({
      id: "b5_vac_13",
      page_section: "Autres vaccinations",
      date_raw: "12.09.2026",
      ...full("2026-09-12"),
      vaccine_raw: "Bexsero",
      mapped_antigens: ["MEN_B"],
      lot_number: "AB4K29",
      notes: "1/2",
      confidence: 0.97,
      source_region: rightRow(1, 0.54),
    }),
  ];
}

export function demoSession(id: DemoId): VaccineSessionPayload {
  const s = emptySession(DEMOS.find((d) => d.id === id)?.canton ?? "");
  const coverBirth = R(0, 0.2, 0.34, 0.12, 0.045);
  const coverAllergies = R(0, 0.1, 0.605, 0.37, 0.1);
  const coverRemarks = R(0, 0.1, 0.725, 0.37, 0.13);

  if (id === "B1") {
    s.booklet_pages = [
      page(0, "B1_Meier_p1-2.jpg"),
      page(1, "B1_Meier_p3-4.jpg"),
      page(2, "B1_Meier_p5-6.jpg"),
    ];
    s.patient_extracted = {
      birth_date: field("patient_birth_date", "1992-03-14", 0.97, coverBirth),
      inferred_canton_from_zip: "ZH",
      inferred_canton_region: R(0, 0.21, 0.506, 0.102, 0.04),
      allergies: field("patient_allergies", null, 0.95, coverAllergies),
      remarks: field("patient_remarks", null, 0.95, coverRemarks),
    };
    s.vaccinations_extracted = b1Rows();
  } else if (id === "B2") {
    s.booklet_pages = [page(0, "B2_Rochat_p1-2.jpg"), page(1, "B2_Rochat_p3-4.jpg")];
    s.patient_extracted = {
      birth_date: field("patient_birth_date", "1959-08-02", 0.97, coverBirth),
      inferred_canton_from_zip: "NE",
      inferred_canton_region: R(0, 0.208, 0.494, 0.14, 0.044),
      allergies: field("patient_allergies", null, 0.95, coverAllergies),
      remarks: field("patient_remarks", null, 0.95, coverRemarks),
    };
    s.vaccinations_extracted = b2Rows();
  } else if (id === "B3") {
    s.booklet_pages = [
      page(0, "B3_Zbinden_p1-2.jpg"),
      page(1, "B3_Zbinden_p3-4.jpg"),
      page(2, "B3_Zbinden_p5-6.jpg"),
    ];
    s.patient_extracted = {
      birth_date: field("patient_birth_date", "1948-06-11", 0.97, coverBirth),
      inferred_canton_from_zip: "BE",
      inferred_canton_region: R(0, 0.205, 0.496, 0.095, 0.042),
      allergies: field("patient_allergies", "Penicillin?", 0.88, coverAllergies, true),
      remarks: field("patient_remarks", null, 0.95, coverRemarks),
    };
    s.vaccinations_extracted = b3Rows();
  } else if (id === "B4") {
    s.booklet_pages = [page(0, "B4_Furrer_p1-2.jpg"), page(1, "B4_Furrer_p3-4.jpg")];
    s.patient_extracted = {
      birth_date: field("patient_birth_date", "1981-01-23", 0.96, coverBirth),
      inferred_canton_from_zip: "VS",
      inferred_canton_region: R(0, 0.194, 0.498, 0.09, 0.048),
      allergies: field("patient_allergies", null, 0.95, coverAllergies),
      remarks: field("patient_remarks", null, 0.95, coverRemarks),
    };
    s.vaccinations_extracted = b4Rows();
  } else {
    s.booklet_pages = [page(0, "B5_Morand_p1-2.jpg"), page(1, "B5_Morand_p3-4.jpg")];
    s.patient_extracted = {
      birth_date: field("patient_birth_date", "2007-09-30", 0.98, coverBirth),
      inferred_canton_from_zip: "VD",
      inferred_canton_region: R(0, 0.196, 0.478, 0.122, 0.036),
      allergies: field("patient_allergies", null, 0.95, coverAllergies),
      remarks: field("patient_remarks", null, 0.95, coverRemarks),
    };
    s.vaccinations_extracted = b5Rows();
  }
  const birthIso = s.patient_extracted.birth_date.value;
  const referenceDate = s.session_context.reference_date;
  s.vaccinations_extracted = s.vaccinations_extracted.map((entry) => {
    const parsed = parseRawDate(entry.date_raw, { birthIso, referenceDate });
    const normalized = formatNormalizedDate(parsed);
    if (!normalized) return entry;
    if (parsed.year_inferred) {
      return {
        ...entry,
        date_raw: normalized,
        date_inferred_from: entry.date_raw.trim(),
        ocr_confidence: entry.confidence,
        confidence: applyDateInferenceConfidence(entry.confidence, parsed),
      };
    }
    return normalized !== entry.date_raw ? { ...entry, date_raw: normalized } : entry;
  });
  return s;
}
