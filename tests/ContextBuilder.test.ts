import { describe, it, expect } from 'vitest';
import { ContextBuilder } from '../src/core/ContextBuilder';
import type { AgentProfile, ContactProfile, UnifiedMessage } from '../src/models';

const agentBase: AgentProfile = {
  agentId: 'a1',
  name: 'Agent',
  role: 'Sales',
  language: 'en',
  systemPromptBase: 'Be helpful',
  channels: ['whatsapp'],
  memoryConfig: {
    maxMessages: 50,
    maxAgeSeconds: 0,
    maxContextChars: 8000,
    includeContactSummary: true,
  },
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const contact: ContactProfile = {
  contactId: 'c1',
  channel: 'whatsapp',
  name: 'Client',
  tags: [],
  notes: [],
  firstSeenAt: '2026-01-01T00:00:00Z',
  lastSeenAt: '2026-01-01T00:00:00Z',
  totalMessages: 3,
};

function msg(id: string, content: string, ts: string, role: 'user' | 'agent' = 'user'): UnifiedMessage {
  return {
    id,
    conversationId: 'conv1',
    contactId: 'c1',
    channel: 'whatsapp',
    role,
    content,
    timestamp: ts,
    agentId: 'a1',
  };
}

describe('ContextBuilder', () => {
  it('returns empty selection stats when no messages', () => {
    const b = new ContextBuilder();
    const out = b.build({
      allMessages: [],
      agent: agentBase,
      contact,
      fallbackConversationId: 'conv1',
    });
    expect(out.messages).toEqual([]);
    expect(out.stats.totalMessagesInStore).toBe(0);
    expect(out.stats.messagesIncluded).toBe(0);
    expect(out.conversationId).toBe('conv1');
    expect(out.injectedPrompt).toContain('=== CONVERSATION MEMORY ===');
  });

  it('keeps only last N messages by maxMessages', () => {
    const b = new ContextBuilder();
    const agent = {
      ...agentBase,
      memoryConfig: { ...agentBase.memoryConfig, maxMessages: 2 },
    };
    const all = [
      msg('1', 'a', '2026-01-01T10:00:00Z'),
      msg('2', 'b', '2026-01-01T10:01:00Z'),
      msg('3', 'c', '2026-01-01T10:02:00Z'),
    ];
    const out = b.build({ allMessages: all, agent, contact });
    expect(out.messages.map((m) => m.content)).toEqual(['b', 'c']);
    expect(out.stats.totalMessagesInStore).toBe(3);
    expect(out.stats.messagesIncluded).toBe(2);
  });

  it('drops messages older than maxAgeSeconds', () => {
    const b = new ContextBuilder();
    const agent = {
      ...agentBase,
      memoryConfig: { ...agentBase.memoryConfig, maxAgeSeconds: 3600 },
    };
    const old = msg('1', 'old', '2000-01-01T10:00:00Z');
    const recent = msg('2', 'new', new Date().toISOString());
    const out = b.build({ allMessages: [old, recent], agent, contact });
    expect(out.messages).toHaveLength(1);
    expect(out.messages[0].content).toBe('new');
  });

  it('trims by maxContextChars from oldest while keeping at least one', () => {
    const b = new ContextBuilder();
    const agent = {
      ...agentBase,
      memoryConfig: { ...agentBase.memoryConfig, maxContextChars: 10, maxMessages: 0 },
    };
    const all = [
      msg('1', 'aaaaaaaaaa', '2026-01-01T10:00:00Z'),
      msg('2', 'bb', '2026-01-01T10:01:00Z'),
    ];
    const out = b.build({ allMessages: all, agent, contact });
    expect(out.messages.length).toBeGreaterThanOrEqual(1);
    const totalChars = out.messages.reduce((s, m) => s + m.content.length, 0);
    expect(totalChars).toBeLessThanOrEqual(10);
  });
});
