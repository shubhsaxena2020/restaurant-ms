/** Indian mobile numbers: stored as 10 digits starting 6-9. 5000xxxxxx (nobody's mobile) is the demo data range. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let d = String(input).replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^([6-9]\d{9}|5000\d{6})$/.test(d) ? d : null;
}

export function formatPhone(p: string | null | undefined): string {
  if (!p) return "—";
  return p.length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : p;
}

/** Free WhatsApp click-to-chat link (no API, no cost): opens WhatsApp with the text prefilled. */
export function waLink(phone: string, text: string): string {
  return `https://wa.me/91${phone}?text=${encodeURIComponent(text)}`;
}

/** Fill {placeholders} in a template; unknown placeholders are left visible so staff notice them. */
export function fillTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
