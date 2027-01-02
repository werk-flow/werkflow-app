// GSM 03.38 default alphabet and extension table. One character outside them
// switches the whole message to UTF-16 code units (UCS-2 billing).
const basic = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡' +
    'ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
);
const extended = new Set('\f^{}\\[~]|€');

/** An escape sequence or a surrogate pair has to fit entirely in one part. */
export function smsParts(text: string): number {
  const characters = Array.from(text);
  const gsm = characters.every((character) => basic.has(character) || extended.has(character));
  const capacity = gsm ? 153 : 67;
  let total = 0;
  let used = 0;
  let parts = 1;
  for (const character of characters) {
    const units = gsm && extended.has(character) ? 2 : character.length;
    total += units;
    if (used + units > capacity) {
      parts++;
      used = 0;
    }
    used += units;
  }
  return total <= (gsm ? 160 : 70) ? 1 : parts;
}
