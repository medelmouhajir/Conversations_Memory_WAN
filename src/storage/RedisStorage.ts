import { createClient, type RedisClientType } from 'redis';
import type { IStorage } from './IStorage';
import type { UnifiedMessage, AgentProfile, ContactProfile, ChannelType } from '../models';

/**
 * ZSET timeline (member = message id, score = unix ms) + HASH bodies for dedupe by id.
 */
export class RedisStorage implements IStorage {
  private client: RedisClientType;

  constructor(private readonly redisUrl: string) {
    this.client = createClient({ url: redisUrl }) as RedisClientType;
  }

  async connect(): Promise<void> {
    await this.client.connect();
  }

  async disconnect(): Promise<void> {
    if (this.client.isOpen) await this.client.quit();
  }

  private tlKey(conversationId: string): string {
    return `conv:${conversationId}:tl`;
  }

  private hKey(conversationId: string): string {
    return `conv:${conversationId}:h`;
  }

  private agentKey(agentId: string): string {
    return `agent:${agentId}`;
  }

  private contactKey(contactId: string, channel: ChannelType): string {
    return `contact:${channel}:${contactId}`;
  }

  async saveMessage(msg: UnifiedMessage): Promise<void> {
    const score = new Date(msg.timestamp).getTime();
    const tl = this.tlKey(msg.conversationId);
    const h = this.hKey(msg.conversationId);
    const body = JSON.stringify(msg);
    await this.client.hSet(h, msg.id, body);
    await this.client.zAdd(tl, { score, value: msg.id });
  }

  async getMessages(conversationId: string, limit = 100): Promise<UnifiedMessage[]> {
    const tl = this.tlKey(conversationId);
    const h = this.hKey(conversationId);
    let ids: string[];
    if (limit > 0) {
      ids = await this.client.zRange(tl, -limit, -1);
    } else {
      ids = await this.client.zRange(tl, 0, -1);
    }
    if (ids.length === 0) return [];
    const bodies = await this.client.hmGet(h, ids);
    const out: UnifiedMessage[] = [];
    for (let i = 0; i < ids.length; i++) {
      const raw = bodies[i];
      if (raw) out.push(JSON.parse(raw) as UnifiedMessage);
    }
    return out;
  }

  async saveAgentProfile(profile: AgentProfile): Promise<void> {
    await this.client.set(this.agentKey(profile.agentId), JSON.stringify(profile));
  }

  async getAgentProfile(agentId: string): Promise<AgentProfile | null> {
    const raw = await this.client.get(this.agentKey(agentId));
    return raw ? (JSON.parse(raw) as AgentProfile) : null;
  }

  async saveContactProfile(profile: ContactProfile): Promise<void> {
    await this.client.set(
      this.contactKey(profile.contactId, profile.channel),
      JSON.stringify(profile)
    );
  }

  async getContactProfile(
    contactId: string,
    channel: ChannelType
  ): Promise<ContactProfile | null> {
    const raw = await this.client.get(this.contactKey(contactId, channel));
    return raw ? (JSON.parse(raw) as ContactProfile) : null;
  }

  async pruneMessages(conversationId: string, olderThanSeconds: number): Promise<number> {
    const tl = this.tlKey(conversationId);
    const h = this.hKey(conversationId);
    const cutoff = Date.now() - olderThanSeconds * 1000;
    const ids = await this.client.zRangeByScore(tl, '-inf', cutoff);
    if (ids.length === 0) return 0;
    await this.client.zRem(tl, ids);
    await this.client.hDel(h, ids);
    return ids.length;
  }

  async ping(): Promise<boolean> {
    try {
      await this.client.ping();
      return true;
    } catch {
      return false;
    }
  }
}
