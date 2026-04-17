import type { IChannelAdapter } from './IChannelAdapter';
import type { UnifiedMessage } from '../models';

export class TelegramAdapter implements IChannelAdapter {
  readonly channelType = 'telegram' as const;

  constructor(private readonly defaultAgentId: string) {}

  normalize(raw: unknown): UnifiedMessage | null {
    try {
      const r = raw as Record<string, unknown>;
      const msg = (r?.message ?? r?.edited_message) as Record<string, unknown> | undefined;
      if (!msg) return null;

      const from = msg.from as Record<string, unknown>;
      const chat = msg.chat as Record<string, unknown>;
      const chatId = String(chat.id);
      const userId = String(from.id);

      const content =
        (msg.text as string) ??
        (msg.photo
          ? `[Photo${msg.caption ? ': ' + String(msg.caption) : ''}]`
          : null) ??
        (msg.document
          ? `[Document: ${((msg.document as Record<string, unknown>).file_name as string) ?? 'file'}]`
          : null) ??
        (msg.voice ? '[Voice message]' : null) ??
        (msg.location
          ? `[Location: lat=${(msg.location as Record<string, unknown>).latitude}, lng=${(msg.location as Record<string, unknown>).longitude}]`
          : null) ??
        '[Unsupported message]';

      const first = (from.first_name as string) ?? '';
      const last = (from.last_name as string) ?? '';
      const displayName = [first, last].filter(Boolean).join(' ') || (from.username as string);

      return {
        id: String(msg.message_id),
        conversationId: `telegram:${chatId}`,
        contactId: userId,
        contactName: displayName,
        channel: 'telegram',
        role: 'user',
        content: String(content),
        timestamp: new Date((msg.date as number) * 1000).toISOString(),
        agentId: this.defaultAgentId,
        metadata: {
          chatId,
          username: from.username,
          chatType: chat.type,
        },
      };
    } catch {
      return null;
    }
  }
}
