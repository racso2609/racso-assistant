import type { PlatformType, PlatformStatus, IncomingMessage, OutgoingMessage } from '../types.js';

export interface IMessagePlatform {
  readonly name: string;
  readonly platformType: PlatformType;

  connect(): Promise<void>;
  disconnect(): Promise<void>;
  sendMessage(message: OutgoingMessage): Promise<string>;
  onMessage(callback: (message: IncomingMessage) => void): void;
  getStatus(): PlatformStatus;
}
