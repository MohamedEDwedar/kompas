import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { chatMessages } from '../schema';
import { amsterdamDay } from '@/lib/dates';

// Phase 8 (phone spec §13): one chat thread per Amsterdam calendar day — a new day starts a fresh conversation.
// ponytail: explicit threads when the owner asks for them.
export type ChatRole = (typeof chatMessages.$inferSelect)['role'];
export interface ChatMessageRow { id: number; threadId: string; role: ChatRole; content: string; toolName: string | null; createdAt: string }

export const threadIdFor = (now: Date): string => amsterdamDay(now);
export async function currentThreadId(_db: Db, now: Date): Promise<string> {
  return threadIdFor(now);
}
export async function appendMessage(db: Db, m: { threadId: string; role: ChatRole; content: string; toolName?: string | null }, now: Date): Promise<number> {
  const [row] = await db.insert(chatMessages).values({ threadId: m.threadId, role: m.role, content: m.content, toolName: m.toolName ?? null, createdAt: now.toISOString() }).returning({ id: chatMessages.id });
  return row.id;
}
export async function listMessages(db: Db, threadId: string): Promise<ChatMessageRow[]> {
  return db.select().from(chatMessages).where(eq(chatMessages.threadId, threadId)).orderBy(asc(chatMessages.id));
}
