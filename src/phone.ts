const MOBILE = /^01[3-9]\d{8}$/;

/** Normalizes +8801XXXXXXXXX / 008801XXXXXXXXX / 8801XXXXXXXXX / 01XXXXXXXXX (spaces, dashes, Bangla digits allowed) to 01XXXXXXXXX. Returns null if invalid. */
export function normalizePhone(input: string): string | null {
  if (typeof input !== "string") return null;
  const ascii = input.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
  let digits = ascii.replace(/[\s\-().]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00880")) digits = digits.slice(2);
  if (digits.startsWith("880")) digits = digits.slice(3);
  if (/^1[3-9]\d{8}$/.test(digits)) digits = "0" + digits;
  return MOBILE.test(digits) ? digits : null;
}

export function isValidPhone(input: string): boolean {
  return normalizePhone(input) !== null;
}
