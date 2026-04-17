import fs from 'fs/promises';
import path from 'path';
import type { IStorage } from './IStorage';
import type { UnifiedMessage, AgentProfile, ContactProfile, ChannelType } from '../models';
import { conversationFileSegment } from './filePaths';

export class FileStorage implements IStorage {
  constructor(private readonly baseDir: string) {}

  private async readJSON<T>(filePath: string, fallback: T): Promise<T> {
    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private async writeJSON(filePath: string, data: unknown): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  private convPath(conversationId: string): string {
    return path.join(
      this.baseDir,
      'conversations',
      `${conversationFileSegment(conversationId)}.json`
    );
  }

  async saveMessage(msg: UnifiedMessage): Promise<void> {
    const p = this.convPath(msg.conversationId);
    const msgs = await this.readJSON<UnifiedMessage[]>(p, []);
    if (!msgs.find((m) => m.id === msg.id)) {
      msgs.push(msg);
      msgs.sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
    }
    await this.writeJSON(p, msgs);
  }

  async getMessages(conversationId: string, limit = 100): Promise<UnifiedMessage[]> {
    const msgs = await this.readJSON<UnifiedMessage[]>(this.convPath(conversationId), []);
    return limit > 0 ? msgs.slice(-limit) : msgs;
  }

  async saveAgentProfile(profile: AgentProfile): Promise<void> {
    await this.writeJSON(path.join(this.baseDir, 'agents', `${profile.agentId}.json`), profile);
  }

  async getAgentProfile(agentId: string): Promise<AgentProfile | null> {
    return this.readJSON<AgentProfile | null>(
      path.join(this.baseDir, 'agents', `${agentId}.json`),
      null
    );
  }

  async saveContactProfile(profile: ContactProfile): Promise<void> {
    await this.writeJSON(
      path.join(this.baseDir, 'contacts', profile.channel, `${profile.contactId}.json`),
      profile
    );
  }

  async getContactProfile(
    contactId: string,
    channel: ChannelType
  ): Promise<ContactProfile | null> {
    return this.readJSON<ContactProfile | null>(
      path.join(this.baseDir, 'contacts', channel, `${contactId}.json`),
      null
    );
  }

  async pruneMessages(conversationId: string, olderThanSeconds: number): Promise<number> {
    const p = this.convPath(conversationId);
    const msgs = await this.readJSON<UnifiedMessage[]>(p, []);
    const cutoff = Date.now() - olderThanSeconds * 1000;
    const kept = msgs.filter((m) => new Date(m.timestamp).getTime() >= cutoff);
    await this.writeJSON(p, kept);
    return msgs.length - kept.length;
  }

  async ping(): Promise<boolean> {
    try {
      await fs.mkdir(this.baseDir, { recursive: true });
      await fs.access(this.baseDir);
      return true;
    } catch {
      return false;
    }
  }
}
