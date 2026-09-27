import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

// Pure-JS SHA-256 (runs in Jest and React Native alike): hex digest of the UTF-8 bytes of `s`.
export const sha256Hex = (s: string) => bytesToHex(sha256(utf8ToBytes(s)));
