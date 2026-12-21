/** Normalises a phone number to digits with country code. National numbers are read as Spanish. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const digits = input
    .trim()
    .replace(/^00/, "+")
    .replace(/[^\d+]/g, "");
  const bare = digits.replace(/\+/g, "");
  if (bare.length < 6) return null;
  if (digits.startsWith("+")) return bare;
  return bare.length === 9 ? `34${bare}` : bare;
}

export function normalizeEmail(input: string | null | undefined): string | null {
  const value = input?.trim().toLowerCase();
  return value ? value : null;
}

export function maskPhone(phone: string | null): string | null {
  return phone ? `••• ••• ${phone.replace(/\D/g, "").slice(-3)}` : null;
}

export function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const [user = "", domain = ""] = email.split("@");
  return `${user.slice(0, 1)}•••@${domain}`;
}

export function initials(name: string): string {
  const words = name
    .replace(/^(Dra?\.)\s+/i, "")
    .split(/\s+/)
    .filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase();
}
