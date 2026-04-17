import type { ChannelType } from './UnifiedMessage';

export interface ContactProfile {
  contactId: string;
  channel: ChannelType;
  name?: string;
  phone?: string;
  language?: string;
  tags: string[];
  notes: string[];
  firstSeenAt: string;
  lastSeenAt: string;
  totalMessages: number;
  metadata?: Record<string, unknown>;
}
