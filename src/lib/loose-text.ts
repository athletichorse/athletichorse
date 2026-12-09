/** Loose text match: lower-case, one form of alef/ta marbuta/ya, no Arabic accents. */
export const looseArabic = (x: string) => x.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[ً-ْ]/g, "").trim();
