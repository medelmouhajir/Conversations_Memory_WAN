import type { ContactProfile, UnifiedMessage } from '../models';

/** Minimal contact when no profile exists yet (e.g. context-only fetch). */
export function syntheticContactFromMessage(m: UnifiedMessage): ContactProfile {
  const now = new Date().toISOString();
  return {
    contactId: m.contactId,
    channel: m.channel,
    name: m.contactName,
    phone: undefined,
    tags: [],
    notes: [],
    firstSeenAt: now,
    lastSeenAt: now,
    totalMessages: 0,
  };
}
