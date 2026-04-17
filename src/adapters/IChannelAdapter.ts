import type { ChannelType, UnifiedMessage } from '../models';

export interface IChannelAdapter {
  readonly channelType: ChannelType;
  normalize(rawPayload: unknown): UnifiedMessage | null;
}
