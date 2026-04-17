import type { UnifiedMessage, AgentProfile, ContactProfile, ContextPayload } from '../models';
import type { MemoryConfig } from '../models';
import { DEFAULT_MEMORY_CONFIG } from '../models';

function mergeMemoryConfig(cfg: MemoryConfig | undefined): MemoryConfig {
  if (!cfg) return { ...DEFAULT_MEMORY_CONFIG };
  return {
    maxMessages: cfg.maxMessages ?? DEFAULT_MEMORY_CONFIG.maxMessages,
    maxAgeSeconds: cfg.maxAgeSeconds ?? DEFAULT_MEMORY_CONFIG.maxAgeSeconds,
    maxContextChars: cfg.maxContextChars ?? DEFAULT_MEMORY_CONFIG.maxContextChars,
    includeContactSummary:
      cfg.includeContactSummary ?? DEFAULT_MEMORY_CONFIG.includeContactSummary,
  };
}

export class ContextBuilder {
  build(params: {
    allMessages: UnifiedMessage[];
    agent: AgentProfile;
    contact: ContactProfile;
    /** Used when there are no messages (e.g. empty context). */
    fallbackConversationId?: string;
  }): ContextPayload {
    const { allMessages, agent, contact, fallbackConversationId } = params;
    const cfg = mergeMemoryConfig(agent.memoryConfig);

    let selected = [...allMessages];

    if (cfg.maxAgeSeconds > 0) {
      const cutoff = Date.now() - cfg.maxAgeSeconds * 1000;
      selected = selected.filter((m) => new Date(m.timestamp).getTime() >= cutoff);
    }

    if (cfg.maxMessages > 0) {
      selected = selected.slice(-cfg.maxMessages);
    }

    if (cfg.maxContextChars > 0) {
      let total = selected.reduce((acc, m) => acc + m.content.length, 0);
      while (total > cfg.maxContextChars && selected.length > 1) {
        const removed = selected.shift()!;
        total -= removed.content.length;
      }
    }

    const injectedPrompt = this.formatPrompt(selected, agent, contact, cfg);

    return {
      conversationId:
        selected[0]?.conversationId ?? fallbackConversationId ?? '',
      agentId: agent.agentId,
      contact,
      messages: selected,
      injectedPrompt,
      stats: {
        totalMessagesInStore: allMessages.length,
        messagesIncluded: selected.length,
        oldestIncludedTimestamp: selected[0]?.timestamp ?? null,
      },
    };
  }

  private formatPrompt(
    messages: UnifiedMessage[],
    agent: AgentProfile,
    contact: ContactProfile,
    cfg: MemoryConfig
  ): string {
    const lines: string[] = [];

    lines.push('=== CONVERSATION MEMORY ===');

    if (cfg.includeContactSummary) {
      lines.push('--- Contact Info ---');
      lines.push(`Name: ${contact.name ?? 'Unknown'}`);
      lines.push(`Channel: ${contact.channel}`);
      if (contact.phone) lines.push(`Phone: ${contact.phone}`);
      if (contact.tags.length) lines.push(`Tags: ${contact.tags.join(', ')}`);
      if (contact.notes.length) lines.push(`Notes: ${contact.notes.join(' | ')}`);
      lines.push(`First contact: ${contact.firstSeenAt}`);
      lines.push(`Total messages: ${contact.totalMessages}`);
      lines.push('');
    }

    lines.push('--- Conversation History ---');
    for (const msg of messages) {
      const ts = new Date(msg.timestamp).toLocaleString('en-US', {
        dateStyle: 'short',
        timeStyle: 'short',
      });
      const speaker = msg.role === 'agent' ? `[${agent.name}]` : `[${contact.name ?? 'Client'}]`;
      lines.push(`${ts} ${speaker}: ${msg.content}`);
    }
    lines.push('=== END MEMORY ===');

    return lines.join('\n');
  }
}
