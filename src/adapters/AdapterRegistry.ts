import type { IChannelAdapter } from './IChannelAdapter';
import type { ChannelType } from '../models';

export class AdapterRegistry {
  private adapters = new Map<ChannelType, IChannelAdapter>();

  register(adapter: IChannelAdapter): void {
    this.adapters.set(adapter.channelType, adapter);
  }

  get(channel: string): IChannelAdapter | undefined {
    return this.adapters.get(channel as ChannelType);
  }

  list(): ChannelType[] {
    return [...this.adapters.keys()];
  }
}
