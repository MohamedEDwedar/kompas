import { strFromU8 } from 'fflate';

// A statement file's bytes → text: UTF-8, or latin-1 (byte → char) when that is not valid UTF-8 (Rabobank's CSV).
// ponytail: latin-1, not Windows-1252: a 0x80–0x9F byte (€, curly quotes) becomes a control char; map them if one shows up.
// The bytes are checked here, not by looking for U+FFFD in the result: without a TextDecoder (Hermes), fflate's own
// decoder reads invalid UTF-8 into other characters without a replacement char.
export function decodeStatement(bytes: Uint8Array): string {
  return validUtf8(bytes) ? strFromU8(bytes) : strFromU8(bytes, true);
}
function validUtf8(b: Uint8Array): boolean {
  for (let i = 0; i < b.length; ) {
    const c = b[i++];
    const n = c < 0x80 ? 0 : c >= 0xc2 && c < 0xe0 ? 1 : c >= 0xe0 && c < 0xf0 ? 2 : c >= 0xf0 && c < 0xf5 ? 3 : -1;
    if (n < 0) return false;
    for (let k = 0; k < n; k++) if (i >= b.length || (b[i++] & 0xc0) !== 0x80) return false;
  }
  return true;
}
