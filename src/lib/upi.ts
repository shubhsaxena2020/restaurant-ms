/** UPI deep links (NPCI "upi://pay"): opens any UPI app with the payee, amount and note filled in. */
const VPA = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,64}$/;

export const isValidVpa = (v: string) => VPA.test(v);

export function upiLink(input: { vpa: string; payee: string; amountPaise: number; note: string }): string | null {
  if (!isValidVpa(input.vpa) || input.amountPaise <= 0) return null;
  const q = new URLSearchParams({ pa: input.vpa, pn: input.payee.slice(0, 50), am: (input.amountPaise / 100).toFixed(2), cu: "INR", tn: input.note.slice(0, 60) });
  return `upi://pay?${q.toString()}`;
}
