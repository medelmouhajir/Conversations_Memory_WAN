# Skill: Conversation Memory & Context Persistence
**For OpenClaw AI Agents — Multi-Channel Support (WhatsApp, Telegram, etc.)**

---

## Table of Contents

1. [Overview & Problem Statement](#1-overview--problem-statement)
2. [Architecture Design](#2-architecture-design)
3. [Data Models](#3-data-models)
4. [Storage Backends](#4-storage-backends)
5. [Core Modules](#5-core-modules)
6. [API Endpoints (Express/Fastify)](#6-api-endpoints)
7. [OpenClaw Skill Integration](#7-openclaw-skill-integration)
8. [Channel Adapters](#8-channel-adapters)
9. [Configuration & Environment](#9-configuration--environment)
10. [Deployment](#10-deployment)
11. [Upgrade Paths](#11-upgrade-paths)
12. [Security Considerations](#12-security-considerations)
13. [Testing Guide](#13-testing-guide)

---

## 1. Overview & Problem Statement

### The Problem

OpenClaw AI agents (e.g. Commercial Agents using WhatsApp) lose conversation history after a short context window. Each new message is processed with only the last few turns, causing agents to:

- Forget the client's name, preferences, or previous questions
- Re-ask information already provided
- Break continuity in commercial negotiations

### The Solution

A **stateless memory skill** that:

- **Stores** every message from every conversation to a persistent backend (Redis/PostgreSQL/file)
- **Retrieves** a structured conversation window on each new message
- **Injects** the context back into the agent's prompt before the AI responds
- **Works across channels**: WhatsApp, Telegram, Instagram DM, SMS, Web Chat, etc.
- **Requires no AI/LLM** for storage or retrieval — pure deterministic logic

### Design Principles

| Principle | Implementation |
|---|---|
| No AI for memory ops | Rule-based windowing + timestamp ordering |
| Channel-agnostic | Adapter pattern per channel |
| Pluggable storage | Strategy pattern (Redis / PostgreSQL / File) |
| Stateless service | All state lives in storage, not in-process |
| Upgradable | Version-controlled schema, migration-ready |

---

## 2. Architecture Design

```
┌──────────────────────────────────────────────────────────────────┐
│                        CHANNEL LAYER                             │
│   WhatsApp (Meta API)  │  Telegram (Bot API)  │  SMS / Web       │
└────────────┬───────────┴──────────┬───────────┴────────┬─────────┘
             │                      │                     │
             ▼                      ▼                     ▼
┌──────────────────────────────────────────────────────────────────┐
│                    CHANNEL ADAPTER LAYER                         │
│   normalizeMessage(raw) → UnifiedMessage                         │
│   Each channel has its own adapter implementing IChannelAdapter  │
└────────────────────────────┬─────────────────────────────────────┘
                             │ UnifiedMessage
                             ▼
┌──────────────────────────────────────────────────────────────────┐
│                   MEMORY SKILL SERVICE                           │
│                                                                  │
│  ┌─────────────────┐   ┌──────────────────┐   ┌──────────────┐  │
│  │  MessageStore   │   │  ContextBuilder   │   │ AgentProfile │  │
│  │  (write/read)   │   │  (window logic)   │   │  (metadata)  │  │
│  └────────┬────────┘   └────────┬─────────┘   └──────┬───────┘  │
│           │                     │                     │          │
│           └─────────────────────┴─────────────────────┘          │
│                                 │                                │
│                    ┌────────────▼───────────┐                    │
│                    │   StorageStrategy       │                    │
│                    │  Redis | PG | File      │                    │
│                    └────────────────────────┘                    │
└─────────────────────────────┬────────────────────────────────────┘
                              │ ContextPayload
                              ▼
┌──────────────────────────────────────────────────────────────────┐
│                     OPENCLAW AGENT                               │
│   Receives ContextPayload → injects into system prompt → replies │
└──────────────────────────────────────────────────────────────────┘
```

---

## 3. Data Models

### 3.1 UnifiedMessage

Normalized message format, channel-agnostic.

```typescript
// src/models/UnifiedMessage.ts

export type ChannelType =
  | 'whatsapp'
  | 'telegram'
  | 'sms'
  | 'webchat'
  | 'instagram'
  | 'messenger'
  | 'email';

export type MessageRole = 'user' | 'agent' | 'system';

export interface UnifiedMessage {
  /** Unique ID for this specific message */
  id: string;

  /** Conversation/thread identifier (unique per contact per channel) */
  conversationId: string;

  /** Contact's stable identifier (phone number, telegram userId, etc.) */
  contactId: string;

  /** Human-readable contact name if available */
  contactName?: string;

  /** Which channel this came from */
  channel: ChannelType;

  /** Who sent the message */
  role: MessageRole;

  /** Plain text content of the message */
  content: string;

  /** Optional media attachments */
  attachments?: Attachment[];

  /** ISO 8601 timestamp */
  timestamp: string;

  /** ID of the OpenClaw agent handling this conversation */
  agentId: string;

  /** Arbitrary key-value metadata (e.g. channel-specific IDs) */
  metadata?: Record<string, unknown>;
}

export interface Attachment {
  type: 'image' | 'audio' | 'video' | 'document' | 'location';
  url?: string;
  mimeType?: string;
  caption?: string;
}
```

---

### 3.2 AgentProfile

Persistent profile stored per agent.

```typescript
// src/models/AgentProfile.ts

export interface AgentProfile {
  agentId: string;
  name: string;
  role: string; // e.g. "Commercial Agent", "Support Agent"
  language: string; // e.g. "en", "fr", "ar"
  systemPromptBase: string; // the base system prompt text
  channels: ChannelType[];
  memoryConfig: MemoryConfig;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryConfig {
  /** Max number of recent messages to include in context */
  maxMessages: number; // default: 50

  /** Max age of messages to include (seconds). 0 = unlimited */
  maxAgeSeconds: number; // default: 0

  /** Max total character length of the injected context block */
  maxContextChars: number; // default: 8000

  /** Whether to include a contact summary header in context */
  includeContactSummary: boolean; // default: true
}
```

---

### 3.3 ContactProfile

Accumulated info about a contact across conversations.

```typescript
// src/models/ContactProfile.ts

export interface ContactProfile {
  contactId: string;
  channel: ChannelType;
  name?: string;
  phone?: string;
  language?: string;
  tags: string[]; // e.g. ["lead", "returning", "vip"]
  notes: string[]; // agent or system notes about this contact
  firstSeenAt: string;
  lastSeenAt: string;
  totalMessages: number;
  metadata?: Record<string, unknown>;
}
```

---

### 3.4 ContextPayload

What the skill returns to the OpenClaw agent.

```typescript
// src/models/ContextPayload.ts

export interface ContextPayload {
  conversationId: string;
  agentId: string;
  contact: ContactProfile;
  messages: UnifiedMessage[];
  injectedPrompt: string; // ready-to-inject formatted context string
  stats: {
    totalMessagesInStore: number;
    messagesIncluded: number;
    oldestIncludedTimestamp: string | null;
  };
}
```

---

## 4. Storage Backends

The skill uses a **Strategy Pattern** so you can swap backends without changing any other code.

### 4.1 Interface

```typescript
// src/storage/IStorage.ts

export interface IStorage {
  /** Persist a single message */
  saveMessage(msg: UnifiedMessage): Promise<void>;

  /** Retrieve messages for a conversation, ordered by timestamp ASC */
  getMessages(conversationId: string, limit?: number): Promise<UnifiedMessage[]>;

  /** Save or update an agent profile */
  saveAgentProfile(profile: AgentProfile): Promise<void>;

  /** Retrieve an agent profile */
  getAgentProfile(agentId: string): Promise<AgentProfile | null>;

  /** Save or update a contact profile */
  saveContactProfile(profile: ContactProfile): Promise<void>;

  /** Retrieve a contact profile */
  getContactProfile(contactId: string, channel: ChannelType): Promise<ContactProfile | null>;

  /** Delete messages older than `olderThanSeconds` for a conversation */
  pruneMessages(conversationId: string, olderThanSeconds: number): Promise<number>;

  /** Health check */
  ping(): Promise<boolean>;
}
```

---

### 4.2 Redis Backend

Best for high-throughput, low-latency production use.

```typescript
// src/storage/RedisStorage.ts

import { createClient, RedisClientType } from 'redis';
import type { IStorage } from './IStorage';
import type { UnifiedMessage, AgentProfile, ContactProfile, ChannelType } from '../models';

export class RedisStorage implements IStorage {
  private client: RedisClientType;

  constructor(private readonly redisUrl: string) {
    this.client = createClient({ url: redisUrl }) as RedisClientType;
  }

  async connect(): Promise<void> {
    await this.client.connect();
  }

  private msgKey(conversationId: string): string {
    return `conv:${conversationId}:messages`;
  }

  private agentKey(agentId: string): string {
    return `agent:${agentId}`;
  }

  private contactKey(contactId: string, channel: ChannelType): string {
    return `contact:${channel}:${contactId}`;
  }

  async saveMessage(msg: UnifiedMessage): Promise<void> {
    const key = this.msgKey(msg.conversationId);
    const score = new Date(msg.timestamp).getTime(); // Unix ms as sort score
    await this.client.zAdd(key, { score, value: JSON.stringify(msg) });
  }

  async getMessages(conversationId: string, limit = 100): Promise<UnifiedMessage[]> {
    const key = this.msgKey(conversationId);
    const raw = await this.client.zRange(key, 0, -1); // all, ASC
    const all = raw.map(r => JSON.parse(r) as UnifiedMessage);
    return limit > 0 ? all.slice(-limit) : all;
  }

  async saveAgentProfile(profile: AgentProfile): Promise<void> {
    await this.client.set(this.agentKey(profile.agentId), JSON.stringify(profile));
  }

  async getAgentProfile(agentId: string): Promise<AgentProfile | null> {
    const raw = await this.client.get(this.agentKey(agentId));
    return raw ? (JSON.parse(raw) as AgentProfile) : null;
  }

  async saveContactProfile(profile: ContactProfile): Promise<void> {
    await this.client.set(
      this.contactKey(profile.contactId, profile.channel),
      JSON.stringify(profile)
    );
  }

  async getContactProfile(contactId: string, channel: ChannelType): Promise<ContactProfile | null> {
    const raw = await this.client.get(this.contactKey(contactId, channel));
    return raw ? (JSON.parse(raw) as ContactProfile) : null;
  }

  async pruneMessages(conversationId: string, olderThanSeconds: number): Promise<number> {
    const key = this.msgKey(conversationId);
    const cutoff = Date.now() - olderThanSeconds * 1000;
    return this.client.zRemRangeByScore(key, '-inf', cutoff);
  }

  async ping(): Promise<boolean> {
    try {
      await this.client.ping();
      return true;
    } catch {
      return false;
    }
  }
}
```

---

### 4.3 PostgreSQL Backend

Best for analytics, audit trails, compliance.

```typescript
// src/storage/PostgresStorage.ts

import { Pool } from 'pg';
import type { IStorage } from './IStorage';
import type { UnifiedMessage, AgentProfile, ContactProfile, ChannelType } from '../models';

export class PostgresStorage implements IStorage {
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  /** Run once on startup to create tables if they don't exist */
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

  async saveMessage(msg: UnifiedMessage): Promise<void> {
    await this.pool.query(
      `INSERT INTO messages
        (id, conversation_id, contact_id, contact_name, channel, role,
         content, attachments, timestamp, agent_id, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO NOTHING`,
      [
        msg.id, msg.conversationId, msg.contactId, msg.contactName ?? null,
        msg.channel, msg.role, msg.content,
        msg.attachments ? JSON.stringify(msg.attachments) : null,
        msg.timestamp, msg.agentId,
        msg.metadata ? JSON.stringify(msg.metadata) : null,
      ]
    );
  }

  async getMessages(conversationId: string, limit = 100): Promise<UnifiedMessage[]> {
    const res = await this.pool.query(
      `SELECT * FROM messages WHERE conversation_id = $1
       ORDER BY timestamp ASC
       LIMIT $2`,
      [conversationId, limit]
    );
    return res.rows.map(row => ({
      id: row.id,
      conversationId: row.conversation_id,
      contactId: row.contact_id,
      contactName: row.contact_name,
      channel: row.channel,
      role: row.role,
      content: row.content,
      attachments: row.attachments,
      timestamp: row.timestamp.toISOString(),
      agentId: row.agent_id,
      metadata: row.metadata,
    }));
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
    const res = await this.pool.query(
      'SELECT data FROM agent_profiles WHERE agent_id = $1',
      [agentId]
    );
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

  async getContactProfile(contactId: string, channel: ChannelType): Promise<ContactProfile | null> {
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
```

---

### 4.4 File-Based Backend (Development / Low-volume)

```typescript
// src/storage/FileStorage.ts

import fs from 'fs/promises';
import path from 'path';
import type { IStorage } from './IStorage';
import type { UnifiedMessage, AgentProfile, ContactProfile, ChannelType } from '../models';

export class FileStorage implements IStorage {
  constructor(private readonly baseDir: string) {}

  private async readJSON<T>(filePath: string, fallback: T): Promise<T> {
    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private async writeJSON(filePath: string, data: unknown): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  private convPath(conversationId: string): string {
    return path.join(this.baseDir, 'conversations', `${conversationId}.json`);
  }

  async saveMessage(msg: UnifiedMessage): Promise<void> {
    const p = this.convPath(msg.conversationId);
    const msgs = await this.readJSON<UnifiedMessage[]>(p, []);
    if (!msgs.find(m => m.id === msg.id)) {
      msgs.push(msg);
      msgs.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    }
    await this.writeJSON(p, msgs);
  }

  async getMessages(conversationId: string, limit = 100): Promise<UnifiedMessage[]> {
    const msgs = await this.readJSON<UnifiedMessage[]>(this.convPath(conversationId), []);
    return limit > 0 ? msgs.slice(-limit) : msgs;
  }

  async saveAgentProfile(profile: AgentProfile): Promise<void> {
    await this.writeJSON(path.join(this.baseDir, 'agents', `${profile.agentId}.json`), profile);
  }

  async getAgentProfile(agentId: string): Promise<AgentProfile | null> {
    return this.readJSON<AgentProfile | null>(
      path.join(this.baseDir, 'agents', `${agentId}.json`),
      null
    );
  }

  async saveContactProfile(profile: ContactProfile): Promise<void> {
    await this.writeJSON(
      path.join(this.baseDir, 'contacts', profile.channel, `${profile.contactId}.json`),
      profile
    );
  }

  async getContactProfile(contactId: string, channel: ChannelType): Promise<ContactProfile | null> {
    return this.readJSON<ContactProfile | null>(
      path.join(this.baseDir, 'contacts', channel, `${contactId}.json`),
      null
    );
  }

  async pruneMessages(conversationId: string, olderThanSeconds: number): Promise<number> {
    const p = this.convPath(conversationId);
    const msgs = await this.readJSON<UnifiedMessage[]>(p, []);
    const cutoff = Date.now() - olderThanSeconds * 1000;
    const kept = msgs.filter(m => new Date(m.timestamp).getTime() >= cutoff);
    await this.writeJSON(p, kept);
    return msgs.length - kept.length;
  }

  async ping(): Promise<boolean> {
    try {
      await fs.access(this.baseDir);
      return true;
    } catch {
      return false;
    }
  }
}
```

---

## 5. Core Modules

### 5.1 ContextBuilder

Deterministically builds the context window and formats it for injection.

```typescript
// src/core/ContextBuilder.ts

import type { UnifiedMessage, AgentProfile, ContactProfile, ContextPayload, MemoryConfig } from '../models';

export class ContextBuilder {
  /**
   * Given all messages in a conversation, apply windowing rules
   * and return a ContextPayload ready for the agent.
   */
  build(params: {
    allMessages: UnifiedMessage[];
    agent: AgentProfile;
    contact: ContactProfile;
  }): ContextPayload {
    const { allMessages, agent, contact } = params;
    const cfg: MemoryConfig = agent.memoryConfig;

    let selected = [...allMessages];

    // 1. Age filter
    if (cfg.maxAgeSeconds > 0) {
      const cutoff = Date.now() - cfg.maxAgeSeconds * 1000;
      selected = selected.filter(m => new Date(m.timestamp).getTime() >= cutoff);
    }

    // 2. Count limit (take the most recent N)
    if (cfg.maxMessages > 0) {
      selected = selected.slice(-cfg.maxMessages);
    }

    // 3. Character budget — trim from the oldest until we're under budget
    if (cfg.maxContextChars > 0) {
      let total = selected.reduce((acc, m) => acc + m.content.length, 0);
      while (total > cfg.maxContextChars && selected.length > 1) {
        const removed = selected.shift()!;
        total -= removed.content.length;
      }
    }

    const injectedPrompt = this.formatPrompt(selected, agent, contact, cfg);

    return {
      conversationId: selected[0]?.conversationId ?? '',
      agentId: agent.agentId,
      contact,
      messages: selected,
      injectedPrompt,
      stats: {
        totalMessagesInStore: allMessages.length,
        messagesIncluded: selected.length,
        oldestIncludedTimestamp: selected[0]?.timestamp ?? null,
      },
    };
  }

  private formatPrompt(
    messages: UnifiedMessage[],
    agent: AgentProfile,
    contact: ContactProfile,
    cfg: MemoryConfig
  ): string {
    const lines: string[] = [];

    lines.push('=== CONVERSATION MEMORY ===');

    if (cfg.includeContactSummary) {
      lines.push('--- Contact Info ---');
      lines.push(`Name: ${contact.name ?? 'Unknown'}`);
      lines.push(`Channel: ${contact.channel}`);
      if (contact.phone) lines.push(`Phone: ${contact.phone}`);
      if (contact.tags.length) lines.push(`Tags: ${contact.tags.join(', ')}`);
      if (contact.notes.length) lines.push(`Notes: ${contact.notes.join(' | ')}`);
      lines.push(`First contact: ${contact.firstSeenAt}`);
      lines.push(`Total messages: ${contact.totalMessages}`);
      lines.push('');
    }

    lines.push('--- Conversation History ---');
    for (const msg of messages) {
      const ts = new Date(msg.timestamp).toLocaleString('en-US', {
        dateStyle: 'short',
        timeStyle: 'short',
      });
      const speaker = msg.role === 'agent' ? `[${agent.name}]` : `[${contact.name ?? 'Client'}]`;
      lines.push(`${ts} ${speaker}: ${msg.content}`);
    }
    lines.push('=== END MEMORY ===');

    return lines.join('\n');
  }
}
```

---

### 5.2 MemoryService

Orchestrates storage + context building.

```typescript
// src/core/MemoryService.ts

import { v4 as uuidv4 } from 'uuid';
import type { IStorage } from '../storage/IStorage';
import { ContextBuilder } from './ContextBuilder';
import type {
  UnifiedMessage,
  ContextPayload,
  ContactProfile,
  ChannelType,
} from '../models';

export class MemoryService {
  private builder = new ContextBuilder();

  constructor(private readonly storage: IStorage) {}

  /**
   * Called on every incoming message.
   * Saves the message, updates contact profile, returns full context.
   */
  async processIncoming(msg: UnifiedMessage): Promise<ContextPayload> {
    // Ensure the message has an ID
    if (!msg.id) msg.id = uuidv4();

    // Save message
    await this.storage.saveMessage(msg);

    // Upsert contact profile
    const contact = await this.upsertContact(msg);

    // Get agent profile (must be pre-registered)
    const agent = await this.storage.getAgentProfile(msg.agentId);
    if (!agent) {
      throw new Error(`Agent profile not found: ${msg.agentId}`);
    }

    // Retrieve all stored messages for this conversation
    const allMessages = await this.storage.getMessages(msg.conversationId);

    // Build and return context
    return this.builder.build({ allMessages, agent, contact });
  }

  /**
   * Save the agent's reply message to memory.
   */
  async saveAgentReply(params: {
    conversationId: string;
    agentId: string;
    contactId: string;
    channel: ChannelType;
    content: string;
  }): Promise<void> {
    const msg: UnifiedMessage = {
      id: uuidv4(),
      conversationId: params.conversationId,
      contactId: params.contactId,
      channel: params.channel,
      role: 'agent',
      content: params.content,
      timestamp: new Date().toISOString(),
      agentId: params.agentId,
    };
    await this.storage.saveMessage(msg);
  }

  private async upsertContact(msg: UnifiedMessage): Promise<ContactProfile> {
    const existing = await this.storage.getContactProfile(msg.contactId, msg.channel);
    const now = new Date().toISOString();

    if (existing) {
      const updated: ContactProfile = {
        ...existing,
        name: msg.contactName ?? existing.name,
        lastSeenAt: now,
        totalMessages: existing.totalMessages + 1,
      };
      await this.storage.saveContactProfile(updated);
      return updated;
    }

    const fresh: ContactProfile = {
      contactId: msg.contactId,
      channel: msg.channel,
      name: msg.contactName,
      tags: [],
      notes: [],
      firstSeenAt: now,
      lastSeenAt: now,
      totalMessages: 1,
    };
    await this.storage.saveContactProfile(fresh);
    return fresh;
  }
}
```

---

## 6. API Endpoints

```typescript
// src/api/routes.ts  (Express example — easily portable to Fastify/Hono)

import express from 'express';
import type { MemoryService } from '../core/MemoryService';
import type { IStorage } from '../storage/IStorage';
import type { UnifiedMessage, AgentProfile, ContactProfile } from '../models';

export function createRouter(memory: MemoryService, storage: IStorage) {
  const router = express.Router();

  /**
   * POST /memory/incoming
   * Called by OpenClaw (or channel webhook) when a new message arrives.
   * Returns a ContextPayload with injectedPrompt ready for the agent.
   */
  router.post('/memory/incoming', async (req, res) => {
    try {
      const msg = req.body as UnifiedMessage;
      if (!msg.conversationId || !msg.agentId || !msg.content) {
        return res.status(400).json({ error: 'Missing required fields' });
      }
      const payload = await memory.processIncoming(msg);
      res.json(payload);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * POST /memory/agent-reply
   * Save the agent's outgoing reply to memory.
   */
  router.post('/memory/agent-reply', async (req, res) => {
    try {
      await memory.saveAgentReply(req.body);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /memory/context/:conversationId?agentId=...
   * Fetch current context for a conversation without saving a new message.
   */
  router.get('/memory/context/:conversationId', async (req, res) => {
    try {
      const { conversationId } = req.params;
      const { agentId } = req.query as { agentId: string };
      const messages = await storage.getMessages(conversationId);
      if (!messages.length) return res.json({ messages: [], injectedPrompt: '' });

      const agent = await storage.getAgentProfile(agentId);
      if (!agent) return res.status(404).json({ error: 'Agent not found' });

      const contact = await storage.getContactProfile(
        messages[0].contactId,
        messages[0].channel
      );

      // Re-use ContextBuilder directly
      const { ContextBuilder } = await import('../core/ContextBuilder');
      const builder = new ContextBuilder();
      const payload = builder.build({ allMessages: messages, agent, contact: contact! });
      res.json(payload);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * POST /agents
   * Register or update an agent profile.
   */
  router.post('/agents', async (req, res) => {
    try {
      const profile = req.body as AgentProfile;
      profile.updatedAt = new Date().toISOString();
      profile.createdAt = profile.createdAt ?? profile.updatedAt;
      await storage.saveAgentProfile(profile);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /agents/:agentId
   */
  router.get('/agents/:agentId', async (req, res) => {
    const profile = await storage.getAgentProfile(req.params.agentId);
    if (!profile) return res.status(404).json({ error: 'Not found' });
    res.json(profile);
  });

  /**
   * PATCH /contacts/:channel/:contactId
   * Add notes or tags to a contact.
   */
  router.patch('/contacts/:channel/:contactId', async (req, res) => {
    try {
      const { channel, contactId } = req.params as { channel: string; contactId: string };
      const existing = await storage.getContactProfile(contactId, channel as any);
      if (!existing) return res.status(404).json({ error: 'Contact not found' });

      const { notes, tags } = req.body as { notes?: string[]; tags?: string[] };
      const updated: ContactProfile = {
        ...existing,
        notes: notes ? [...existing.notes, ...notes] : existing.notes,
        tags: tags ? [...new Set([...existing.tags, ...tags])] : existing.tags,
      };
      await storage.saveContactProfile(updated);
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /health
   */
  router.get('/health', async (_req, res) => {
    const storageOk = await storage.ping();
    res.status(storageOk ? 200 : 503).json({ storage: storageOk });
  });

  return router;
}
```

---

## 7. OpenClaw Skill Integration

### 7.1 How OpenClaw uses this skill

OpenClaw skills are HTTP-callable tools exposed to the agent. Register the Memory Skill so that every Commercial Agent calls it before composing a reply.

### 7.2 Skill definition (OpenClaw YAML)

```yaml
# openclaw-skill-conversation-memory.yaml

name: conversation_memory
description: >
  Retrieves and stores conversation history for the current contact.
  Always call this at the start of processing a new message to get
  the full context of previous interactions.

trigger: on_message_received   # or: always

http:
  method: POST
  url: ${MEMORY_SKILL_URL}/memory/incoming
  headers:
    Content-Type: application/json
    X-Api-Key: ${MEMORY_SKILL_API_KEY}
  body:
    conversationId: "{{conversation.id}}"
    contactId: "{{contact.id}}"
    contactName: "{{contact.name}}"
    channel: "{{channel.type}}"
    role: "user"
    content: "{{message.text}}"
    timestamp: "{{message.timestamp}}"
    agentId: "{{agent.id}}"
    metadata:
      rawMessageId: "{{message.raw_id}}"

output_mapping:
  # Inject the formatted history into the agent system prompt
  inject_system: "{{response.injectedPrompt}}"
```

### 7.3 Agent prompt template (OpenClaw)

```
You are {{agent.name}}, a commercial agent for [Company Name].

{{injectedPrompt}}

--- Current Message ---
Client: {{message.text}}

Reply in {{agent.language}}. Be professional. Reference previous context when relevant.
```

### 7.4 Save reply webhook

After the agent sends its reply, call:

```
POST /memory/agent-reply
{
  "conversationId": "{{conversation.id}}",
  "agentId": "{{agent.id}}",
  "contactId": "{{contact.id}}",
  "channel": "{{channel.type}}",
  "content": "{{agent.reply.text}}"
}
```

---

## 8. Channel Adapters

Each channel adapter normalizes the raw webhook payload into a `UnifiedMessage`.

### 8.1 Interface

```typescript
// src/adapters/IChannelAdapter.ts

import type { UnifiedMessage } from '../models';

export interface IChannelAdapter {
  readonly channelType: string;
  normalize(rawPayload: unknown): UnifiedMessage | null;
}
```

---

### 8.2 WhatsApp Adapter (Meta Cloud API)

```typescript
// src/adapters/WhatsAppAdapter.ts

import { v4 as uuidv4 } from 'uuid';
import type { IChannelAdapter } from './IChannelAdapter';
import type { UnifiedMessage } from '../models';

export class WhatsAppAdapter implements IChannelAdapter {
  readonly channelType = 'whatsapp';

  constructor(private readonly defaultAgentId: string) {}

  normalize(raw: any): UnifiedMessage | null {
    try {
      const entry = raw?.entry?.[0];
      const change = entry?.changes?.[0];
      const value = change?.value;
      const msg = value?.messages?.[0];
      if (!msg) return null;

      const contact = value?.contacts?.[0];
      const phone = msg.from; // WhatsApp phone number

      const content =
        msg.type === 'text'
          ? msg.text?.body ?? ''
          : msg.type === 'image'
          ? `[Image: ${msg.image?.caption ?? 'no caption'}]`
          : msg.type === 'audio'
          ? '[Audio message]'
          : msg.type === 'document'
          ? `[Document: ${msg.document?.filename ?? 'file'}]`
          : msg.type === 'location'
          ? `[Location: lat=${msg.location?.latitude}, lng=${msg.location?.longitude}]`
          : `[Unsupported message type: ${msg.type}]`;

      return {
        id: msg.id ?? uuidv4(),
        conversationId: `whatsapp:${phone}`,
        contactId: phone,
        contactName: contact?.profile?.name,
        channel: 'whatsapp',
        role: 'user',
        content,
        timestamp: new Date(parseInt(msg.timestamp) * 1000).toISOString(),
        agentId: this.defaultAgentId,
        metadata: { waMessageId: msg.id, phoneNumberId: value?.metadata?.phone_number_id },
      };
    } catch {
      return null;
    }
  }
}
```

---

### 8.3 Telegram Adapter

```typescript
// src/adapters/TelegramAdapter.ts

import { v4 as uuidv4 } from 'uuid';
import type { IChannelAdapter } from './IChannelAdapter';
import type { UnifiedMessage } from '../models';

export class TelegramAdapter implements IChannelAdapter {
  readonly channelType = 'telegram';

  constructor(private readonly defaultAgentId: string) {}

  normalize(raw: any): UnifiedMessage | null {
    try {
      const msg = raw?.message ?? raw?.edited_message;
      if (!msg) return null;

      const from = msg.from;
      const chatId = String(msg.chat.id);
      const userId = String(from.id);

      const content =
        msg.text ??
        (msg.photo ? `[Photo${msg.caption ? ': ' + msg.caption : ''}]` : null) ??
        (msg.document ? `[Document: ${msg.document.file_name ?? 'file'}]` : null) ??
        (msg.voice ? '[Voice message]' : null) ??
        (msg.location
          ? `[Location: lat=${msg.location.latitude}, lng=${msg.location.longitude}]`
          : null) ??
        '[Unsupported message]';

      return {
        id: String(msg.message_id),
        conversationId: `telegram:${chatId}`,
        contactId: userId,
        contactName: [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username,
        channel: 'telegram',
        role: 'user',
        content,
        timestamp: new Date(msg.date * 1000).toISOString(),
        agentId: this.defaultAgentId,
        metadata: { chatId, username: from.username, chatType: msg.chat.type },
      };
    } catch {
      return null;
    }
  }
}
```

---

### 8.4 Adapter Registry

```typescript
// src/adapters/AdapterRegistry.ts

import type { IChannelAdapter } from './IChannelAdapter';

export class AdapterRegistry {
  private adapters = new Map<string, IChannelAdapter>();

  register(adapter: IChannelAdapter): void {
    this.adapters.set(adapter.channelType, adapter);
  }

  get(channel: string): IChannelAdapter | undefined {
    return this.adapters.get(channel);
  }

  list(): string[] {
    return [...this.adapters.keys()];
  }
}
```

Adding a new channel = creating one new adapter class + `registry.register(new MyChannelAdapter(...))`.

---

## 9. Configuration & Environment

```env
# .env

# Storage backend: "redis" | "postgres" | "file"
STORAGE_BACKEND=redis

# Redis (if STORAGE_BACKEND=redis)
REDIS_URL=redis://localhost:6379

# PostgreSQL (if STORAGE_BACKEND=postgres)
DATABASE_URL=postgresql://user:pass@localhost:5432/memory_skill

# File (if STORAGE_BACKEND=file)
FILE_STORAGE_DIR=./data

# Service
PORT=3100
API_KEY=your-secret-key-here

# Optional: default agent ID if not provided by channel webhook
DEFAULT_AGENT_ID=agent_commercial_01
```

### 9.1 Bootstrap / Entry Point

```typescript
// src/index.ts

import express from 'express';
import dotenv from 'dotenv';
dotenv.config();

import { RedisStorage } from './storage/RedisStorage';
import { PostgresStorage } from './storage/PostgresStorage';
import { FileStorage } from './storage/FileStorage';
import { MemoryService } from './core/MemoryService';
import { createRouter } from './api/routes';
import { AdapterRegistry } from './adapters/AdapterRegistry';
import { WhatsAppAdapter } from './adapters/WhatsAppAdapter';
import { TelegramAdapter } from './adapters/TelegramAdapter';

async function bootstrap() {
  // Storage
  let storage;
  const backend = process.env.STORAGE_BACKEND ?? 'file';
  const agentId = process.env.DEFAULT_AGENT_ID ?? 'default';

  if (backend === 'redis') {
    const s = new RedisStorage(process.env.REDIS_URL!);
    await s.connect();
    storage = s;
  } else if (backend === 'postgres') {
    const s = new PostgresStorage(process.env.DATABASE_URL!);
    await s.migrate();
    storage = s;
  } else {
    storage = new FileStorage(process.env.FILE_STORAGE_DIR ?? './data');
  }

  // Channel adapters
  const registry = new AdapterRegistry();
  registry.register(new WhatsAppAdapter(agentId));
  registry.register(new TelegramAdapter(agentId));
  // registry.register(new SmsAdapter(agentId));

  const memory = new MemoryService(storage);

  // Express app
  const app = express();
  app.use(express.json());

  // API key guard
  app.use((req, res, next) => {
    const key = req.headers['x-api-key'];
    if (process.env.API_KEY && key !== process.env.API_KEY) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    next();
  });

  app.use('/', createRouter(memory, storage));

  app.listen(Number(process.env.PORT ?? 3100), () => {
    console.log(`Memory Skill running on port ${process.env.PORT ?? 3100}`);
    console.log(`Storage backend: ${backend}`);
    console.log(`Registered channels: ${registry.list().join(', ')}`);
  });
}

bootstrap().catch(console.error);
```

---

## 10. Deployment

### 10.1 Project Structure

```
conversation-memory-skill/
├── src/
│   ├── adapters/
│   │   ├── IChannelAdapter.ts
│   │   ├── AdapterRegistry.ts
│   │   ├── WhatsAppAdapter.ts
│   │   └── TelegramAdapter.ts
│   ├── api/
│   │   └── routes.ts
│   ├── core/
│   │   ├── ContextBuilder.ts
│   │   └── MemoryService.ts
│   ├── models/
│   │   ├── UnifiedMessage.ts
│   │   ├── AgentProfile.ts
│   │   ├── ContactProfile.ts
│   │   └── ContextPayload.ts
│   ├── storage/
│   │   ├── IStorage.ts
│   │   ├── RedisStorage.ts
│   │   ├── PostgresStorage.ts
│   │   └── FileStorage.ts
│   └── index.ts
├── .env
├── package.json
├── tsconfig.json
└── docker-compose.yml
```

### 10.2 package.json

```json
{
  "name": "conversation-memory-skill",
  "version": "1.0.0",
  "main": "dist/index.js",
  "scripts": {
    "build": "tsc",
    "start": "node dist/index.js",
    "dev": "ts-node-dev --respawn src/index.ts"
  },
  "dependencies": {
    "dotenv": "^16.0.0",
    "express": "^4.18.0",
    "pg": "^8.11.0",
    "redis": "^4.6.0",
    "uuid": "^9.0.0"
  },
  "devDependencies": {
    "@types/express": "^4.17.0",
    "@types/pg": "^8.0.0",
    "@types/uuid": "^9.0.0",
    "ts-node-dev": "^2.0.0",
    "typescript": "^5.0.0"
  }
}
```

### 10.3 tsconfig.json

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "lib": ["ES2020"],
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "skipLibCheck": true
  },
  "include": ["src"]
}
```

### 10.4 Docker Compose (with Redis)

```yaml
version: '3.9'
services:
  memory-skill:
    build: .
    ports:
      - "3100:3100"
    environment:
      STORAGE_BACKEND: redis
      REDIS_URL: redis://redis:6379
      API_KEY: your-secret-key
      DEFAULT_AGENT_ID: agent_commercial_01
    depends_on:
      - redis

  redis:
    image: redis:7-alpine
    volumes:
      - redis_data:/data
    command: redis-server --appendonly yes

volumes:
  redis_data:
```

### 10.5 Dockerfile

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY dist ./dist
EXPOSE 3100
CMD ["node", "dist/index.js"]
```

---

## 11. Upgrade Paths

| Upgrade | How to implement |
|---|---|
| **New channel** (e.g. Instagram DM, SMS) | Create `InstagramAdapter.ts` implementing `IChannelAdapter`, register it. No other files change. |
| **New storage backend** (e.g. MongoDB) | Create `MongoStorage.ts` implementing `IStorage`. Add a branch in `index.ts`. |
| **Per-conversation config** | Add `conversationConfig` to `UnifiedMessage.metadata`, override in `ContextBuilder.build()` |
| **Semantic search / RAG** | Add a `VectorStorage` layer alongside `IStorage`. `ContextBuilder` can call it for relevant older messages. |
| **Multi-agent hand-off** | Store `agentId` per message. `ContextBuilder` flags agent switches in the injected prompt. |
| **Analytics dashboard** | Add a `/stats` route querying PostgreSQL aggregates or Redis counters. |
| **Message encryption at rest** | Wrap `IStorage.saveMessage` / `getMessages` in an `EncryptedStorageDecorator`. |
| **Webhook validation** | Add per-channel signature verification middleware (e.g. `X-Hub-Signature-256` for WhatsApp). |

---

## 12. Security Considerations

| Concern | Recommendation |
|---|---|
| API authentication | All endpoints require `X-Api-Key` header |
| WhatsApp webhook verification | Validate `X-Hub-Signature-256` using your `WHATSAPP_APP_SECRET` |
| Telegram bot token | Keep in `.env`, never expose in code |
| PII in logs | Strip `content` from logs in production; log only `id`, `conversationId`, `channel` |
| Redis password | Set `requirepass` in Redis config; include in `REDIS_URL` |
| HTTPS | Deploy behind Nginx/Caddy with TLS; never expose port 3100 directly |
| Rate limiting | Add `express-rate-limit` per `contactId` to prevent abuse |
| Data retention | Implement a periodic cron calling `pruneMessages()` per your data policy |

---

## 13. Testing Guide

### Manual test: register an agent

```bash
curl -X POST http://localhost:3100/agents \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: your-secret-key" \
  -d '{
    "agentId": "agent_commercial_01",
    "name": "Youssef",
    "role": "Commercial Agent",
    "language": "fr",
    "systemPromptBase": "You are a professional commercial agent.",
    "channels": ["whatsapp", "telegram"],
    "memoryConfig": {
      "maxMessages": 50,
      "maxAgeSeconds": 0,
      "maxContextChars": 8000,
      "includeContactSummary": true
    }
  }'
```

### Manual test: simulate incoming message

```bash
curl -X POST http://localhost:3100/memory/incoming \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: your-secret-key" \
  -d '{
    "id": "msg_001",
    "conversationId": "whatsapp:+212600000001",
    "contactId": "+212600000001",
    "contactName": "Ahmed",
    "channel": "whatsapp",
    "role": "user",
    "content": "Bonjour, je veux commander 10 unités du produit A",
    "timestamp": "2025-04-17T10:00:00Z",
    "agentId": "agent_commercial_01"
  }'
```

**Expected response**: A `ContextPayload` with `injectedPrompt` containing the formatted conversation history ready to inject into the agent's prompt.

### Health check

```bash
curl http://localhost:3100/health -H "X-Api-Key: your-secret-key"
# → {"storage": true}
```

---

*Skill version: 1.0.0 — Built for OpenClaw Commercial Agents — Channel-agnostic, No-AI memory layer*