import type { StoredMessage, Suggestion, Conversation, FeedbackType } from '../types.js';

export interface IStorage {
  saveMessage(message: StoredMessage): Promise<void>;
  getConversation(conversationId: string): Promise<StoredMessage[]>;
  getConversationByContact(platform: string, contactId: string): Promise<StoredMessage[]>;
  saveSuggestion(suggestion: Suggestion): Promise<void>;
  updateSuggestionFeedback(
    id: string,
    feedback: FeedbackType,
    finalContent?: string,
  ): Promise<void>;
  getConversations(): Promise<Conversation[]>;
  getOrCreateConversation(
    platform: string,
    contactId: string,
    contactName: string,
  ): Promise<string>;
  getMessage(id: string): Promise<StoredMessage | null>;
  getSuggestion(id: string): Promise<Suggestion | null>;
  getPendingMessages(): Promise<StoredMessage[]>;
  markConversationResponded(conversationId: string): Promise<void>;
  close(): Promise<void>;
}
