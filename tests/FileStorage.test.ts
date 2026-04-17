import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { FileStorage } from '../src/storage/FileStorage';
import type { UnifiedMessage } from '../src/models';

describe('FileStorage', () => {
  let baseDir: string;
  let storage: FileStorage;

  beforeEach(async () => {
    baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mem-skill-'));
    storage = new FileStorage(baseDir);
  });

  afterEach(async () => {
    await fs.rm(baseDir, { recursive: true, force: true });
  });

  it('dedupes messages by id and returns chronological order', async () => {
    const conv = 'whatsapp:+100';
    const m1: UnifiedMessage = {
      id: 'x',
      conversationId: conv,
      contactId: '+100',
      channel: 'whatsapp',
      role: 'user',
      content: 'first',
      timestamp: '2026-01-01T10:00:00Z',
      agentId: 'a',
    };
    const m2: UnifiedMessage = { ...m1, id: 'y', content: 'second', timestamp: '2026-01-01T10:01:00Z' };
    await storage.saveMessage(m2);
    await storage.saveMessage(m1);
    await storage.saveMessage({ ...m1, content: 'duplicate' });
    const list = await storage.getMessages(conv, 0);
    expect(list.map((m) => m.content)).toEqual(['first', 'second']);
  });

  it('getMessages limit returns most recent slice', async () => {
    const conv = 't:1';
    for (let i = 0; i < 5; i++) {
      await storage.saveMessage({
        id: `id${i}`,
        conversationId: conv,
        contactId: 'c',
        channel: 'telegram',
        role: 'user',
        content: `m${i}`,
        timestamp: `2026-01-01T10:0${i}:00Z`,
        agentId: 'a',
      });
    }
    const last2 = await storage.getMessages(conv, 2);
    expect(last2.map((m) => m.content)).toEqual(['m3', 'm4']);
  });
});
