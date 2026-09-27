import { encrypt, decrypt } from '../crypto';

const bytes = new TextEncoder().encode('hello kompas');
test('round trip', () => { expect(new TextDecoder().decode(decrypt(encrypt(bytes, 'pw'), 'pw'))).toBe('hello kompas'); });
test('wrong passphrase', () => { expect(() => decrypt(encrypt(bytes, 'pw'), 'nope')).toThrow('wrong-passphrase'); });
test('tampered → corrupt', () => { const b = encrypt(bytes, 'pw'); b[b.length - 1] ^= 1; expect(() => decrypt(b, 'pw')).toThrow(/wrong-passphrase|corrupt/); });
test('magic header', () => { expect(new TextDecoder().decode(encrypt(bytes, 'pw').slice(0, 4))).toBe('KMP1'); });
test('not a backup → corrupt', () => { expect(() => decrypt(new TextEncoder().encode('plain text, not a backup at all'), 'pw')).toThrow('corrupt'); });
