/**
 * Swiss 4-digit postal code (PLZ / NPA, 1000–9658) to 2-letter Swiss canton code lookup.
 * Covers all 26 cantons (including cantonal border enclaves and Moutier's 2026 transfer to JU)
 * while excluding non-Swiss codes inside the Swiss postal network (Liechtenstein, Büsingen, Campione).
 * Used strictly as a residential postcode suggestion — never overrides the pharmacist's chosen canton.
 */

const EXCLUDED_NON_SWISS = new Set<number>([
  6911, // Campione d'Italia (IT)
  8238, // Büsingen am Hochrhein (DE)
]);

const EXACT_POSTCODES: ReadonlyMap<number, string> = new Map([
  // Geneva / Vaud border
  [1290, "GE"],
  [1291, "VD"],
  [1292, "GE"],
  [1293, "GE"],
  [1294, "GE"],
  // Jura transfer effective 01.01.2026
  [2740, "JU"],
  // Basel-Stadt / Basel-Landschaft / Solothurn border
  [4125, "BS"],
  [4126, "BS"],
  [4143, "SO"],
  [4144, "BL"],
  [4145, "SO"],
  [4146, "SO"],
  // Nidwalden / Obwalden border
  [6052, "NW"],
  [6390, "OW"],
  // Schaffhausen enclave
  [8260, "SH"],
  // Appenzell Ausserrhoden / Innerrhoden / St. Gallen border
  [9035, "AR"],
  [9050, "AI"],
  [9054, "AI"],
  [9057, "AI"],
  [9058, "AI"],
  [9108, "AI"],
  [9113, "SG"],
  [9413, "AI"],
]);

/** Ordered [min, max, canton] ranges (inclusive). More specific sub-ranges appear before broader ones. */
const POSTCODE_RANGES: readonly (readonly [number, number, string])[] = [
  // 1xxx: VD, GE, FR, VS
  [1000, 1197, "VD"],
  [1200, 1258, "GE"],
  [1260, 1279, "VD"],
  [1281, 1288, "GE"],
  [1295, 1299, "VD"],
  [1300, 1469, "VD"],
  [1470, 1489, "FR"],
  [1490, 1540, "VD"],
  [1541, 1545, "FR"],
  [1546, 1561, "VD"],
  [1562, 1568, "FR"],
  [1569, 1619, "VD"],
  [1620, 1658, "FR"],
  [1659, 1660, "VD"],
  [1661, 1797, "FR"],
  [1800, 1867, "VD"],
  [1868, 1899, "VS"],
  [1900, 1999, "VS"],

  // 2xxx: NE, JU, BE, SO
  [2000, 2208, "NE"],
  [2300, 2318, "NE"],
  [2336, 2364, "JU"],
  [2400, 2416, "NE"],
  [2500, 2538, "BE"],
  [2540, 2545, "SO"],
  [2552, 2738, "BE"],
  [2742, 2764, "BE"],
  [2800, 2954, "JU"],

  // 3xxx: BE, FR, VS
  [3000, 3181, "BE"],
  [3182, 3186, "FR"],
  [3202, 3208, "BE"],
  [3210, 3216, "FR"],
  [3225, 3274, "BE"],
  [3280, 3286, "FR"],
  [3292, 3864, "BE"],
  [3900, 3999, "VS"],

  // 4xxx: BS, BL, SO, AG, BE
  [4000, 4059, "BS"],
  [4102, 4113, "BL"],
  [4114, 4118, "SO"],
  [4123, 4124, "BL"],
  [4127, 4142, "BL"],
  [4147, 4153, "BL"],
  [4202, 4204, "BL"],
  [4206, 4221, "SO"],
  [4222, 4225, "BL"],
  [4226, 4229, "SO"],
  [4242, 4247, "BL"],
  [4302, 4334, "AG"],
  [4402, 4497, "BL"],
  [4500, 4658, "SO"],
  [4663, 4665, "AG"],
  [4702, 4719, "SO"],
  [4800, 4856, "AG"],
  [4900, 4955, "BE"],

  // 5xxx: AG, SO border
  [5000, 5011, "AG"],
  [5012, 5015, "SO"],
  [5018, 5746, "AG"],

  // 6xxx: LU, OW, NW, ZG, SZ, UR, TI, GR (Mesolcina)
  [6000, 6053, "LU"],
  [6055, 6078, "OW"],
  [6102, 6295, "LU"],
  [6300, 6345, "ZG"],
  [6353, 6356, "LU"],
  [6362, 6388, "NW"],
  [6402, 6443, "SZ"],
  [6452, 6493, "UR"],
  [6500, 6534, "TI"],
  [6535, 6565, "GR"],
  [6571, 6999, "TI"],

  // 7xxx: GR, SG (Sarganserland)
  [7000, 7299, "GR"],
  [7302, 7307, "GR"],
  [7310, 7326, "SG"],
  [7402, 7748, "GR"],

  // 8xxx: ZH, SH, TG, SG, GL, SZ, AG
  [8000, 8197, "ZH"],
  [8200, 8243, "SH"],
  [8245, 8248, "ZH"],
  [8252, 8280, "TG"],
  [8302, 8353, "ZH"],
  [8355, 8376, "TG"],
  [8400, 8499, "ZH"],
  [8500, 8599, "TG"],
  [8600, 8638, "ZH"],
  [8640, 8646, "SG"],
  [8700, 8714, "ZH"],
  [8716, 8739, "SG"],
  [8750, 8784, "GL"],
  [8800, 8805, "ZH"],
  [8806, 8808, "SZ"],
  [8810, 8825, "ZH"],
  [8832, 8858, "SZ"],
  [8865, 8868, "GL"],
  [8872, 8898, "SG"],
  [8902, 8955, "ZH"],
  [8956, 8967, "AG"],

  // 9xxx: SG, AR, AI, TG (9485–9498 Liechtenstein intentionally omitted)
  [9000, 9038, "SG"],
  [9042, 9044, "AR"],
  [9052, 9056, "AR"],
  [9062, 9064, "AR"],
  [9100, 9116, "AR"],
  [9200, 9213, "SG"],
  [9214, 9225, "TG"],
  [9230, 9314, "SG"],
  [9315, 9327, "TG"],
  [9400, 9405, "SG"],
  [9410, 9428, "AR"],
  [9430, 9484, "SG"],
  [9500, 9536, "SG"],
  [9542, 9565, "TG"],
  [9601, 9658, "SG"],
];

/**
 * Resolve a raw postal code or address fragment containing a 4-digit Swiss PLZ
 * (e.g. "3014", "8003 Zürich", "CH-1201 Genève") to its 2-letter Swiss canton code,
 * or null if not a valid Swiss postal code.
 */
export function cantonFromSwissPostcode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = /\b([1-9]\d{3})\b/.exec(raw);
  if (!match) return null;
  const code = Number(match[1]);
  if (code < 1000 || code > 9658) return null;
  if (EXCLUDED_NON_SWISS.has(code) || (code >= 9485 && code <= 9498)) return null;
  const exact = EXACT_POSTCODES.get(code);
  if (exact) return exact;
  for (const [min, max, canton] of POSTCODE_RANGES) {
    if (code >= min && code <= max) return canton;
  }
  return null;
}
