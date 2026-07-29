import crypto from 'node:crypto';
import type { IMessagePlatform } from '../core/interfaces/IMessagePlatform.js';
import type { IAIProvider } from '../core/interfaces/IAIProvider.js';
import type { IStorage } from '../core/interfaces/IStorage.js';
import type {
  IncomingMessage,
  GeneratedResponse,
  StoredMessage,
  Suggestion,
} from '../core/types.js';

export class Pipeline {
  constructor(
    private platform: IMessagePlatform,
    private provider: IAIProvider,
    private storage: IStorage,
  ) {}

  async handleIncomingMessage(msg: IncomingMessage): Promise<StoredMessage> {
    const conversationId = await this.storage.getOrCreateConversation(
      msg.platform,
      msg.from,
      msg.fromName,
    );

    const stored: StoredMessage = {
      id: msg.id,
      conversationId,
      role: 'received',
      content: msg.content,
      platform: msg.platform,
      contactId: msg.from,
      contactName: msg.fromName,
      createdAt: msg.timestamp,
    };

    await this.storage.saveMessage(stored);
    return stored;
  }

  async generateSuggestion(
    messageId: string,
    userContext?: string,
    messageOverride?: StoredMessage,
  ): Promise<{ suggestion: Suggestion; response: GeneratedResponse }> {
    const message = messageOverride ?? (await this.storage.getMessage(messageId));
    if (!message) throw new Error(`Message ${messageId} not found`);

    const history = await this.storage.getConversation(message.conversationId);
    const recent = history.slice(-10);

    const response = await this.provider.generateResponse({
      messages: recent.map((m) => ({
        role: m.role === 'received' ? 'user' : 'assistant',
        content: m.content,
      })),
      userContext,
      platform: message.platform,
      contactName: message.contactName,
    });

    const suggestion: Suggestion = {
      id: crypto.randomUUID(),
      messageId: message.id,
      provider: response.provider,
      model: response.model,
      suggestedContent: response.content,
      createdAt: new Date(),
    };

    await this.storage.saveSuggestion(suggestion);

    return { suggestion, response };
  }

  async acceptSuggestion(suggestionId: string, msgOverride?: StoredMessage): Promise<string> {
    const suggestion = await this.getSuggestion(suggestionId);
    await this.storage.updateSuggestionFeedback(suggestionId, 'accepted');

    const message = msgOverride ?? (await this.storage.getMessage(suggestion.messageId));
    if (!message) throw new Error('Original message not found');

    await this.storage.markConversationResponded(message.conversationId);

    const sentId = await this.platform.sendMessage({
      to: message.contactId,
      content: suggestion.suggestedContent,
    });

    const sentMessage: StoredMessage = {
      id: sentId,
      conversationId: message.conversationId,
      role: 'sent',
      content: suggestion.suggestedContent,
      platform: message.platform,
      contactId: message.contactId,
      contactName: message.contactName,
      createdAt: new Date(),
    };

    await this.storage.saveMessage(sentMessage);

    return sentId;
  }

  async editAndSend(
    suggestionId: string,
    editedContent: string,
    msgOverride?: StoredMessage,
  ): Promise<string> {
    const suggestion = await this.getSuggestion(suggestionId);
    await this.storage.updateSuggestionFeedback(suggestionId, 'edited', editedContent);

    const message = msgOverride ?? (await this.storage.getMessage(suggestion.messageId));
    if (!message) throw new Error('Original message not found');

    await this.storage.markConversationResponded(message.conversationId);

    const sentId = await this.platform.sendMessage({
      to: message.contactId,
      content: editedContent,
    });

    const sentMessage: StoredMessage = {
      id: sentId,
      conversationId: message.conversationId,
      role: 'sent',
      content: editedContent,
      platform: message.platform,
      contactId: message.contactId,
      contactName: message.contactName,
      createdAt: new Date(),
    };

    await this.storage.saveMessage(sentMessage);

    return sentId;
  }

  async regenerateWithPrompt(
    suggestionId: string,
    editPrompt: string,
    msgOverride?: StoredMessage,
  ): Promise<{ suggestion: Suggestion; response: GeneratedResponse }> {
    const suggestion = await this.getSuggestion(suggestionId);
    const message = msgOverride ?? (await this.storage.getMessage(suggestion.messageId));
    if (!message) throw new Error('Original message not found');

    // Mark the superseded suggestion as rejected so it isn't orphaned with NULL feedback
    await this.storage.updateSuggestionFeedback(suggestionId, 'rejected');

    return this.generateSuggestion(suggestion.messageId, editPrompt, message);
  }

  async rejectSuggestion(suggestionId: string): Promise<void> {
    const suggestion = await this.getSuggestion(suggestionId);
    const msg = await this.storage.getMessage(suggestion.messageId);
    await this.storage.updateSuggestionFeedback(suggestionId, 'rejected');
    if (msg) {
      await this.storage.markConversationResponded(msg.conversationId);
    }
  }

  private async getSuggestion(id: string): Promise<Suggestion> {
    const suggestion = await this.storage.getSuggestion(id);
    if (!suggestion) throw new Error(`Suggestion ${id} not found`);
    return suggestion;
  }
}
