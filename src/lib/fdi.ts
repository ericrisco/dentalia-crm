import { type Unit } from "./domain";

/** ISO 3950 (FDI) notation. Quadrants run clockwise from the patient's upper right. */
export const PERMANENT_UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28] as const;
export const PERMANENT_LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38] as const;
export const PRIMARY_UPPER = [55, 54, 53, 52, 51, 61, 62, 63, 64, 65] as const;
export const PRIMARY_LOWER = [85, 84, 83, 82, 81, 71, 72, 73, 74, 75] as const;

export function isFdiTooth(value: number): boolean {
  if (!Number.isInteger(value)) return false;
  const quadrant = Math.floor(value / 10);
  const position = value % 10;
  if (quadrant >= 1 && quadrant <= 4) return position >= 1 && position <= 8;
  if (quadrant >= 5 && quadrant <= 8) return position >= 1 && position <= 5;
  return false;
}

export function isPrimaryTooth(tooth: number): boolean {
  return Math.floor(tooth / 10) >= 5;
}

export function isFrontTooth(tooth: number): boolean {
  return tooth % 10 <= 3;
}

/** M mesial, D distal, O occlusal or I incisal, V vestibular, L lingual or P palatal. */
export const SURFACES = ["M", "O", "I", "D", "V", "L", "P"] as const;
export type Surface = (typeof SURFACES)[number];

/** Surfaces that exist on a tooth: incisal only in front, palatal only above, lingual only below. */
export function surfacesOf(tooth: number): Surface[] {
  const quadrant = Math.floor(tooth / 10);
  const upper = [1, 2, 5, 6].includes(quadrant);
  return ["M", isFrontTooth(tooth) ? "I" : "O", "D", "V", upper ? "P" : "L"];
}

export type ToothProblem =
  "tooth_required" | "tooth_invalid" | "tooth_not_applicable" | "surface_required" | "surface_invalid";

/** Checks that the anatomy of a line matches the unit the procedure is sold by. */
export function checkAnatomy(
  unit: Unit,
  tooth: number | null,
  surfaces: readonly string[],
): ToothProblem | null {
  const perTooth = unit === "tooth" || unit === "surface";
  if (!perTooth) return tooth === null && surfaces.length === 0 ? null : "tooth_not_applicable";
  if (tooth === null) return "tooth_required";
  if (!isFdiTooth(tooth)) return "tooth_invalid";
  if (unit === "surface" && surfaces.length === 0) return "surface_required";
  const allowed: string[] = surfacesOf(tooth);
  return surfaces.every((s) => allowed.includes(s)) ? null : "surface_invalid";
}
