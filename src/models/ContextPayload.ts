import type { ContactProfile } from './ContactProfile';
import type { UnifiedMessage } from './UnifiedMessage';

export interface ContextPayload {
  conversationId: string;
  agentId: string;
  contact: ContactProfile;
  messages: UnifiedMessage[];
  injectedPrompt: string;
  stats: {
    totalMessagesInStore: number;
    messagesIncluded: number;
    oldestIncludedTimestamp: string | null;
  };
}
