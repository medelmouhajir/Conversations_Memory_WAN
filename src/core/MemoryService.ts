import { v4 as uuidv4 } from 'uuid';
import type { IStorage } from '../storage/IStorage';
import { ContextBuilder } from './ContextBuilder';
import type { UnifiedMessage, ContextPayload, ContactProfile, ChannelType } from '../models';
import { AgentNotFoundError } from '../errors';

export class MemoryService {
  private builder = new ContextBuilder();

  constructor(private readonly storage: IStorage) {}

  async processIncoming(msg: UnifiedMessage): Promise<ContextPayload> {
    if (!msg.id) msg.id = uuidv4();

    await this.storage.saveMessage(msg);

    const contact = await this.upsertContact(msg);

    const agent = await this.storage.getAgentProfile(msg.agentId);
    if (!agent) {
      throw new AgentNotFoundError(msg.agentId);
    }

    const allMessages = await this.storage.getMessages(msg.conversationId, 0);

    return this.builder.build({
      allMessages,
      agent,
      contact,
      fallbackConversationId: msg.conversationId,
    });
  }

  async saveAgentReply(params: {
    conversationId: string;
    agentId: string;
    contactId: string;
    channel: ChannelType;
    content: string;
  }): Promise<void> {
    const msg: UnifiedMessage = {
      id: uuidv4(),
      conversationId: params.conversationId,
      contactId: params.contactId,
      channel: params.channel,
      role: 'agent',
      content: params.content,
      timestamp: new Date().toISOString(),
      agentId: params.agentId,
    };
    await this.storage.saveMessage(msg);
  }

  private async upsertContact(msg: UnifiedMessage): Promise<ContactProfile> {
    const existing = await this.storage.getContactProfile(msg.contactId, msg.channel);
    const now = new Date().toISOString();

    if (existing) {
      const updated: ContactProfile = {
        ...existing,
        name: msg.contactName ?? existing.name,
        lastSeenAt: now,
        totalMessages: existing.totalMessages + 1,
      };
      await this.storage.saveContactProfile(updated);
      return updated;
    }

    const fresh: ContactProfile = {
      contactId: msg.contactId,
      channel: msg.channel,
      name: msg.contactName,
      tags: [],
      notes: [],
      firstSeenAt: now,
      lastSeenAt: now,
      totalMessages: 1,
    };
    await this.storage.saveContactProfile(fresh);
    return fresh;
  }
}
