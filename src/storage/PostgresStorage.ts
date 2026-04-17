import { Pool } from 'pg';
import type { IStorage } from './IStorage';
import type { UnifiedMessage, AgentProfile, ContactProfile, ChannelType } from '../models';

function rowToMessage(row: Record<string, unknown>): UnifiedMessage {
  const ts = row.timestamp as Date | string;
  return {
    id: row.id as string,
    conversationId: row.conversation_id as string,
    contactId: row.contact_id as string,
    contactName: (row.contact_name as string) ?? undefined,
    channel: row.channel as UnifiedMessage['channel'],
    role: row.role as UnifiedMessage['role'],
    content: row.content as string,
    attachments: row.attachments as UnifiedMessage['attachments'],
    timestamp: ts instanceof Date ? ts.toISOString() : String(ts),
    agentId: row.agent_id as string,
    metadata: row.metadata as Record<string, unknown> | undefined,
  };
}

export class PostgresStorage implements IStorage {
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  async migrate(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        contact_id TEXT NOT NULL,
        contact_name TEXT,
        channel TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        attachments JSONB,
        timestamp TIMESTAMPTZ NOT NULL,
        agent_id TEXT NOT NULL,
        metadata JSONB
      );
      CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, timestamp ASC);
      CREATE INDEX IF NOT EXISTS idx_messages_contact ON messages(contact_id, channel);

      CREATE TABLE IF NOT EXISTS agent_profiles (
        agent_id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS contact_profiles (
        contact_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (contact_id, channel)
      );
    `);
  }

  async end(): Promise<void> {
    await this.pool.end();
  }

  async saveMessage(msg: UnifiedMessage): Promise<void> {
    await this.pool.query(
      `INSERT INTO messages
        (id, conversation_id, contact_id, contact_name, channel, role,
         content, attachments, timestamp, agent_id, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO NOTHING`,
      [
        msg.id,
        msg.conversationId,
        msg.contactId,
        msg.contactName ?? null,
        msg.channel,
        msg.role,
        msg.content,
        msg.attachments ? JSON.stringify(msg.attachments) : null,
        msg.timestamp,
        msg.agentId,
        msg.metadata ? JSON.stringify(msg.metadata) : null,
      ]
    );
  }

  /** Most recent `limit` messages, ascending by timestamp. */
  async getMessages(conversationId: string, limit = 100): Promise<UnifiedMessage[]> {
    if (limit <= 0) {
      const res = await this.pool.query(
        `SELECT * FROM messages WHERE conversation_id = $1 ORDER BY timestamp ASC`,
        [conversationId]
      );
      return res.rows.map((row) => rowToMessage(row));
    }
    const res = await this.pool.query(
      `SELECT * FROM (
         SELECT * FROM messages WHERE conversation_id = $1
         ORDER BY timestamp DESC
         LIMIT $2
       ) sub ORDER BY timestamp ASC`,
      [conversationId, limit]
    );
    return res.rows.map((row) => rowToMessage(row));
  }

  async saveAgentProfile(profile: AgentProfile): Promise<void> {
    await this.pool.query(
      `INSERT INTO agent_profiles (agent_id, data, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (agent_id) DO UPDATE SET data = $2, updated_at = NOW()`,
      [profile.agentId, JSON.stringify(profile)]
    );
  }

  async getAgentProfile(agentId: string): Promise<AgentProfile | null> {
    const res = await this.pool.query('SELECT data FROM agent_profiles WHERE agent_id = $1', [
      agentId,
    ]);
    return res.rows[0] ? (res.rows[0].data as AgentProfile) : null;
  }

  async saveContactProfile(profile: ContactProfile): Promise<void> {
    await this.pool.query(
      `INSERT INTO contact_profiles (contact_id, channel, data, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (contact_id, channel) DO UPDATE SET data = $3, updated_at = NOW()`,
      [profile.contactId, profile.channel, JSON.stringify(profile)]
    );
  }

  async getContactProfile(
    contactId: string,
    channel: ChannelType
  ): Promise<ContactProfile | null> {
    const res = await this.pool.query(
      'SELECT data FROM contact_profiles WHERE contact_id = $1 AND channel = $2',
      [contactId, channel]
    );
    return res.rows[0] ? (res.rows[0].data as ContactProfile) : null;
  }

  async pruneMessages(conversationId: string, olderThanSeconds: number): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanSeconds * 1000).toISOString();
    const res = await this.pool.query(
      'DELETE FROM messages WHERE conversation_id = $1 AND timestamp < $2',
      [conversationId, cutoff]
    );
    return res.rowCount ?? 0;
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
