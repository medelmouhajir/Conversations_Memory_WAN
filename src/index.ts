import express, { type Request } from 'express';
import dotenv from 'dotenv';

dotenv.config();

import { createStorage, parseStorageBackend } from './storage/createStorage';
import { MemoryService } from './core/MemoryService';
import { createRouter } from './api/routes';
import { AdapterRegistry } from './adapters/AdapterRegistry';
import { WhatsAppAdapter } from './adapters/WhatsAppAdapter';
import { TelegramAdapter } from './adapters/TelegramAdapter';

async function bootstrap() {
  const backend = parseStorageBackend(process.env.STORAGE_BACKEND);
  const agentId = process.env.DEFAULT_AGENT_ID ?? 'default';

  const storage = await createStorage(backend, process.env);

  const registry = new AdapterRegistry();
  registry.register(new WhatsAppAdapter(agentId));
  registry.register(new TelegramAdapter(agentId));

  const memory = new MemoryService(storage);

  const app = express();
  app.use(
    express.json({
      verify: (req: Request, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.use((req, res, next) => {
    const key = req.headers['x-api-key'];
    if (process.env.API_KEY && key !== process.env.API_KEY) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    next();
  });

  app.use(
    '/',
    createRouter(memory, storage, registry, {
      whatsappAppSecret: process.env.WHATSAPP_APP_SECRET,
    })
  );

  const port = Number(process.env.PORT ?? 3100);
  app.listen(port, () => {
    console.log(`Memory Skill running on port ${port}`);
    console.log(`Storage backend: ${backend}`);
    console.log(`Registered channels: ${registry.list().join(', ')}`);
  });
}

bootstrap().catch((e) => {
  console.error(e);
  process.exit(1);
});
