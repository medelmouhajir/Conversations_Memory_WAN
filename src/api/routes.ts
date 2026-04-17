import express from 'express';
import rateLimit from 'express-rate-limit';
import type { MemoryService } from '../core/MemoryService';
import { ContextBuilder } from '../core/ContextBuilder';
import { syntheticContactFromMessage } from '../core/contactFromMessage';
import type { IStorage } from '../storage/IStorage';
import type { UnifiedMessage, AgentProfile, ContactProfile, ChannelType } from '../models';
import type { AdapterRegistry } from '../adapters/AdapterRegistry';
import { AgentNotFoundError } from '../errors';
import { verifyMetaWhatsAppSignature } from './verifyWhatsAppSignature';

const webhookLimiter = rateLimit({
  windowMs: 60_000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
});

export function createRouter(
  memory: MemoryService,
  storage: IStorage,
  registry: AdapterRegistry,
  options?: { whatsappAppSecret?: string }
) {
  const router = express.Router();
  const secret = options?.whatsappAppSecret;

  router.post('/memory/incoming', async (req, res) => {
    try {
      const msg = req.body as UnifiedMessage;
      if (!msg.conversationId || !msg.agentId || !msg.content) {
        return res.status(400).json({ error: 'Missing required fields' });
      }
      const payload = await memory.processIncoming(msg);
      res.json(payload);
    } catch (err: unknown) {
      if (err instanceof AgentNotFoundError) {
        return res.status(404).json({ error: err.message });
      }
      const message = err instanceof Error ? err.message : 'Unknown error';
      res.status(500).json({ error: message });
    }
  });

  router.post('/memory/agent-reply', async (req, res) => {
    try {
      await memory.saveAgentReply(req.body);
      res.json({ ok: true });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      res.status(500).json({ error: message });
    }
  });

  router.get('/memory/context/:conversationId', async (req, res) => {
    try {
      const { conversationId } = req.params;
      const { agentId } = req.query as { agentId?: string };
      if (!agentId) {
        return res.status(400).json({ error: 'agentId query parameter is required' });
      }
      const messages = await storage.getMessages(conversationId, 0);
      if (!messages.length) {
        return res.json({
          conversationId,
          agentId,
          contact: null,
          messages: [],
          injectedPrompt: '',
          stats: {
            totalMessagesInStore: 0,
            messagesIncluded: 0,
            oldestIncludedTimestamp: null,
          },
        });
      }

      const agent = await storage.getAgentProfile(agentId);
      if (!agent) {
        return res.status(404).json({ error: 'Agent not found' });
      }

      const first = messages[0];
      let contact = await storage.getContactProfile(first.contactId, first.channel);
      if (!contact) {
        contact = syntheticContactFromMessage(first);
      }

      const builder = new ContextBuilder();
      const payload = builder.build({
        allMessages: messages,
        agent,
        contact,
        fallbackConversationId: conversationId,
      });
      res.json(payload);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      res.status(500).json({ error: message });
    }
  });

  router.post('/agents', async (req, res) => {
    try {
      const profile = req.body as AgentProfile;
      profile.updatedAt = new Date().toISOString();
      profile.createdAt = profile.createdAt ?? profile.updatedAt;
      await storage.saveAgentProfile(profile);
      res.json({ ok: true });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      res.status(500).json({ error: message });
    }
  });

  router.get('/agents/:agentId', async (req, res) => {
    const profile = await storage.getAgentProfile(req.params.agentId);
    if (!profile) return res.status(404).json({ error: 'Not found' });
    res.json(profile);
  });

  router.patch('/contacts/:channel/:contactId', async (req, res) => {
    try {
      const { channel, contactId } = req.params;
      const existing = await storage.getContactProfile(contactId, channel as ChannelType);
      if (!existing) return res.status(404).json({ error: 'Contact not found' });

      const { notes, tags } = req.body as { notes?: string[]; tags?: string[] };
      const updated: ContactProfile = {
        ...existing,
        notes: notes ? [...existing.notes, ...notes] : existing.notes,
        tags: tags ? [...new Set([...existing.tags, ...tags])] : existing.tags,
      };
      await storage.saveContactProfile(updated);
      res.json(updated);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      res.status(500).json({ error: message });
    }
  });

  router.post(
    '/webhooks/:channel',
    webhookLimiter,
    async (req, res) => {
      try {
        const { channel } = req.params;
        if (channel === 'whatsapp' && !verifyMetaWhatsAppSignature(secret, req)) {
          return res.status(401).json({ error: 'Invalid webhook signature' });
        }

        const adapter = registry.get(channel);
        if (!adapter) {
          return res.status(400).json({ error: `Unknown channel: ${channel}` });
        }

        const msg = adapter.normalize(req.body);
        if (!msg) {
          return res.status(400).json({ error: 'Could not normalize webhook payload' });
        }

        const payload = await memory.processIncoming(msg);
        res.json(payload);
      } catch (err: unknown) {
        if (err instanceof AgentNotFoundError) {
          return res.status(404).json({ error: err.message });
        }
        const message = err instanceof Error ? err.message : 'Unknown error';
        res.status(500).json({ error: message });
      }
    }
  );

  router.get('/health', async (_req, res) => {
    const storageOk = await storage.ping();
    res.status(storageOk ? 200 : 503).json({ storage: storageOk });
  });

  return router;
}
