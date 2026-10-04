import type { Answer, Question } from '../types';
import { jevFake } from './jev.fake';

// Test support, never imported by app code: each adapter's fake HTTP peer, so tests of call sites speak the neutral
// types (classifier/testing.ts) while the real adapter still builds and parses the wire. A new provider adds its fake.

export interface FakeRequest { url: string; state: any; questions: Record<string, Question> }
export type FakeFailure = 'auth' | 'rateLimited' | 'unavailable' | 'invalid' | 'badReply' | 'tooLarge';

export interface FakeResponse { ok: boolean; status: number; headers: { get(h: string): string | null }; json(): Promise<unknown>; text(): Promise<string> }

export interface ProviderFake {
  /** Whether this request (by URL) is one the adapter sent. */
  owns(url: string): boolean;
  /** The adapter's request body → the neutral request it was built from. */
  request(url: string, body: string): FakeRequest;
  /** Neutral answers → the provider's reply (answering model `model`). */
  reply(answers: Record<string, Answer>, model: string): FakeResponse;
  /** A failure as the provider would send it; `retryAfterS` for a rate limit. */
  failure(f: FakeFailure, retryAfterS?: number): FakeResponse;
}

export const FAKES: Record<string, ProviderFake> = { 'typesafe-jev': jevFake };
