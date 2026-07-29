export type PlatformType = 'whatsapp' | 'telegram' | 'messenger';

export type PlatformStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export type MessageRole = 'received' | 'sent' | 'ai_suggestion';

export type FeedbackType = 'accepted' | 'edited' | 'rejected';

export type ProviderName = 'gemini' | 'anthropic';

export interface IncomingMessage {
  id: string;
  platform: string;
  from: string;
  fromName: string;
  content: string;
  timestamp: Date;
  conversationId: string;
}

export interface OutgoingMessage {
  to: string;
  content: string;
}

export interface StoredMessage {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  platform: string;
  contactId: string;
  contactName: string;
  createdAt: Date;
}

export interface GenerateParams {
  messages: { role: 'user' | 'assistant'; content: string }[];
  userContext?: string;
  platform: string;
  contactName: string;
}

export interface GeneratedResponse {
  content: string;
  model: string;
  provider: string;
}

export interface Suggestion {
  id: string;
  messageId: string;
  provider: string;
  model: string;
  suggestedContent: string;
  finalContent?: string;
  feedback?: FeedbackType;
  createdAt: Date;
  updatedAt?: Date;
}

export interface Conversation {
  id: string;
  platform: string;
  contactId: string;
  contactName: string;
  lastMessageAt: Date;
  messageCount: number;
  lastMessage?: string;
}

export interface AppConfig {
  gemini?: {
    apiKey: string;
    model?: string;
  };
  anthropic?: {
    apiKey: string;
    model?: string;
  };
  google?: {
    clientId: string;
    clientSecret: string;
    refreshToken?: string;
  };
  defaultProvider: ProviderName;
  whatsapp?: {
    sessionPath?: string;
  };
}
