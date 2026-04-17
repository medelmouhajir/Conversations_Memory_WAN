import type { ChannelType } from './UnifiedMessage';

export interface AgentProfile {
  agentId: string;
  name: string;
  role: string;
  language: string;
  systemPromptBase: string;
  channels: ChannelType[];
  memoryConfig: MemoryConfig;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryConfig {
  maxMessages: number;
  maxAgeSeconds: number;
  maxContextChars: number;
  includeContactSummary: boolean;
}

export const DEFAULT_MEMORY_CONFIG: MemoryConfig = {
  maxMessages: 50,
  maxAgeSeconds: 0,
  maxContextChars: 8000,
  includeContactSummary: true,
};
