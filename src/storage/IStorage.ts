import type { AgentProfile, ChannelType, ContactProfile, UnifiedMessage } from '../models';

export interface IStorage {
  saveMessage(msg: UnifiedMessage): Promise<void>;
  getMessages(conversationId: string, limit?: number): Promise<UnifiedMessage[]>;
  saveAgentProfile(profile: AgentProfile): Promise<void>;
  getAgentProfile(agentId: string): Promise<AgentProfile | null>;
  saveContactProfile(profile: ContactProfile): Promise<void>;
  getContactProfile(contactId: string, channel: ChannelType): Promise<ContactProfile | null>;
  pruneMessages(conversationId: string, olderThanSeconds: number): Promise<number>;
  ping(): Promise<boolean>;
}
