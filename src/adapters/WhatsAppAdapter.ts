import { v4 as uuidv4 } from 'uuid';
import type { IChannelAdapter } from './IChannelAdapter';
import type { UnifiedMessage } from '../models';

export class WhatsAppAdapter implements IChannelAdapter {
  readonly channelType = 'whatsapp' as const;

  constructor(private readonly defaultAgentId: string) {}

  normalize(raw: unknown): UnifiedMessage | null {
    try {
      const r = raw as Record<string, unknown>;
      const entry = (r?.entry as unknown[])?.[0] as Record<string, unknown> | undefined;
      const change = (entry?.changes as unknown[])?.[0] as Record<string, unknown> | undefined;
      const value = change?.value as Record<string, unknown> | undefined;
      const msg = (value?.messages as unknown[])?.[0] as Record<string, unknown> | undefined;
      if (!msg) return null;

      const contact = (value?.contacts as unknown[])?.[0] as Record<string, unknown> | undefined;
      const profile = contact?.profile as Record<string, unknown> | undefined;
      const phone = msg.from as string;

      const type = msg.type as string;
      let content = '';
      if (type === 'text') {
        const text = msg.text as Record<string, unknown> | undefined;
        content = (text?.body as string) ?? '';
      } else if (type === 'image') {
        const image = msg.image as Record<string, unknown> | undefined;
        content = `[Image: ${(image?.caption as string) ?? 'no caption'}]`;
      } else if (type === 'audio') {
        content = '[Audio message]';
      } else if (type === 'document') {
        const doc = msg.document as Record<string, unknown> | undefined;
        content = `[Document: ${(doc?.filename as string) ?? 'file'}]`;
      } else if (type === 'location') {
        const loc = msg.location as Record<string, unknown> | undefined;
        content = `[Location: lat=${loc?.latitude}, lng=${loc?.longitude}]`;
      } else {
        content = `[Unsupported message type: ${type}]`;
      }

      const ts = msg.timestamp as string;
      const waId = (msg.id as string) ?? uuidv4();

      return {
        id: waId,
        conversationId: `whatsapp:${phone}`,
        contactId: phone,
        contactName: profile?.name as string | undefined,
        channel: 'whatsapp',
        role: 'user',
        content,
        timestamp: new Date(parseInt(ts, 10) * 1000).toISOString(),
        agentId: this.defaultAgentId,
        metadata: {
          waMessageId: msg.id,
          phoneNumberId: (value?.metadata as Record<string, unknown> | undefined)?.phone_number_id,
        },
      };
    } catch {
      return null;
    }
  }
}
