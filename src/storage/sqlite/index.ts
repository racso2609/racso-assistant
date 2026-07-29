import Database from 'better-sqlite3';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { mkdirSync } from 'node:fs';
import crypto from 'node:crypto';
import type { StoredMessage, Suggestion, Conversation, FeedbackType } from '../../core/types.js';
import type { IStorage } from '../../core/interfaces/IStorage.js';
import { StorageError } from '../../core/errors.js';

const DB_DIR = join(homedir(), '.config', 'message-assistant');
const DB_PATH = join(DB_DIR, 'messages.db');

export class SQLiteStorage implements IStorage {
  private db: Database.Database;

  constructor() {
    mkdirSync(DB_DIR, { recursive: true });
    this.db = new Database(DB_PATH);
    this.db.pragma('journal_mode = WAL');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      PRAGMA foreign_keys = ON;

      DELETE FROM messages WHERE id IS NULL;
      DELETE FROM suggestions WHERE message_id IS NULL;

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        platform TEXT NOT NULL,
        contact_id TEXT NOT NULL,
        contact_name TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(platform, contact_id)
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id),
        role TEXT NOT NULL CHECK(role IN ('received', 'sent', 'ai_suggestion')),
        content TEXT NOT NULL,
        platform TEXT NOT NULL,
        contact_id TEXT NOT NULL,
        contact_name TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS suggestions (
        id TEXT PRIMARY KEY,
        message_id TEXT NOT NULL REFERENCES messages(id),
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        suggested_content TEXT NOT NULL,
        final_content TEXT,
        feedback TEXT CHECK(feedback IN ('accepted', 'edited', 'rejected')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
      CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);
      CREATE INDEX IF NOT EXISTS idx_suggestions_message ON suggestions(message_id);
    `);

    // Add responded_at column only if missing (ALTER throws if it already exists)
    const columns = this.db.prepare('PRAGMA table_info(messages)').all() as { name: string }[];
    const hasRespondedAt = columns.some((c) => c.name === 'responded_at');
    if (!hasRespondedAt) {
      this.db.exec('ALTER TABLE messages ADD COLUMN responded_at TEXT');
    }
  }
  async getOrCreateConversation(
    platform: string,
    contactId: string,
    contactName: string,
  ): Promise<string> {
    const existing = this.db
      .prepare('SELECT id FROM conversations WHERE platform = ? AND contact_id = ?')
      .get(platform, contactId) as { id: string } | undefined;

    if (existing) {
      this.db
        .prepare(
          "UPDATE conversations SET updated_at = datetime('now'), contact_name = ? WHERE id = ?",
        )
        .run(contactName, existing.id);
      return existing.id;
    }

    const id = crypto.randomUUID();
    this.db
      .prepare(
        'INSERT INTO conversations (id, platform, contact_id, contact_name) VALUES (?, ?, ?, ?)',
      )
      .run(id, platform, contactId, contactName);
    return id;
  }

  async saveMessage(message: StoredMessage): Promise<void> {
    if (!message.id) {
      throw new StorageError(`Cannot save message with null/empty id`);
    }
    this.db
      .prepare(
        `INSERT INTO messages (id, conversation_id, role, content, platform, contact_id, contact_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        message.id,
        message.conversationId,
        message.role,
        message.content,
        message.platform,
        message.contactId,
        message.contactName,
        message.createdAt.toISOString(),
      );
  }

  async getConversation(conversationId: string): Promise<StoredMessage[]> {
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
      .all(conversationId) as any[];

    return rows.map(this.rowToMessage);
  }

  async getConversationByContact(platform: string, contactId: string): Promise<StoredMessage[]> {
    const conv = this.db
      .prepare('SELECT id FROM conversations WHERE platform = ? AND contact_id = ?')
      .get(platform, contactId) as { id: string } | undefined;

    if (!conv) return [];
    return this.getConversation(conv.id);
  }

  async saveSuggestion(suggestion: Suggestion): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO suggestions (id, message_id, provider, model, suggested_content, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        suggestion.id,
        suggestion.messageId,
        suggestion.provider,
        suggestion.model,
        suggestion.suggestedContent,
        suggestion.createdAt.toISOString(),
      );
  }

  async updateSuggestionFeedback(
    id: string,
    feedback: FeedbackType,
    finalContent?: string,
  ): Promise<void> {
    this.db
      .prepare(
        `UPDATE suggestions
         SET feedback = ?, final_content = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(feedback, finalContent ?? null, id);
  }

  async getConversations(): Promise<Conversation[]> {
    const rows = this.db
      .prepare(
        `SELECT c.*,
                (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message,
                (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id) as message_count
         FROM conversations c
         ORDER BY c.updated_at DESC`,
      )
      .all() as any[];

    return rows.map((r: any) => ({
      id: r.id,
      platform: r.platform,
      contactId: r.contact_id,
      contactName: r.contact_name,
      lastMessageAt: new Date(r.updated_at),
      messageCount: r.message_count,
      lastMessage: r.last_message,
    }));
  }

  async markConversationResponded(conversationId: string): Promise<void> {
    this.db
      .prepare(
        "UPDATE messages SET responded_at = datetime('now') WHERE conversation_id = ? AND responded_at IS NULL",
      )
      .run(conversationId);
  }

  async getPendingMessages(): Promise<StoredMessage[]> {
    const rows = this.db
      .prepare(
        `SELECT m.* FROM messages m
         WHERE m.role = 'received'
         AND m.responded_at IS NULL
         ORDER BY m.created_at ASC`,
      )
      .all() as any[];

    return rows.map(this.rowToMessage);
  }

  async getMessage(id: string): Promise<StoredMessage | null> {
    const row = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as any;
    if (!row) return null;
    return this.rowToMessage(row);
  }

  async getSuggestion(id: string): Promise<Suggestion | null> {
    const row = this.db.prepare('SELECT * FROM suggestions WHERE id = ?').get(id) as any;
    if (!row) return null;
    return {
      id: row.id,
      messageId: row.message_id,
      provider: row.provider,
      model: row.model,
      suggestedContent: row.suggested_content,
      finalContent: row.final_content ?? undefined,
      feedback: row.feedback ?? undefined,
      createdAt: new Date(row.created_at),
      updatedAt: row.updated_at ? new Date(row.updated_at) : undefined,
    };
  }

  async close(): Promise<void> {
    this.db.close();
  }

  private rowToMessage(row: any): StoredMessage {
    return {
      id: row.id,
      conversationId: row.conversation_id,
      role: row.role,
      content: row.content,
      platform: row.platform,
      contactId: row.contact_id,
      contactName: row.contact_name,
      createdAt: new Date(row.created_at),
    };
  }
}
