// The web build has no keystore: an in-memory store (it never held a secret before either).
export { memory as keystore } from '../memory';
