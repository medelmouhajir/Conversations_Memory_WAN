export type ChannelType =
  | 'whatsapp'
  | 'telegram'
  | 'sms'
  | 'webchat'
  | 'instagram'
  | 'messenger'
  | 'email';

export type MessageRole = 'user' | 'agent' | 'system';

export interface UnifiedMessage {
  id: string;
  conversationId: string;
  contactId: string;
  contactName?: string;
  channel: ChannelType;
  role: MessageRole;
  content: string;
  attachments?: Attachment[];
  timestamp: string;
  agentId: string;
  metadata?: Record<string, unknown>;
}

export interface Attachment {
  type: 'image' | 'audio' | 'video' | 'document' | 'location';
  url?: string;
  mimeType?: string;
  caption?: string;
}
