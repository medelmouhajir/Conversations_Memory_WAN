import { FileStorage } from './FileStorage';
import { PostgresStorage } from './PostgresStorage';
import { RedisStorage } from './RedisStorage';
import type { IStorage } from './IStorage';

export type StorageBackend = 'file' | 'redis' | 'postgres';

export async function createStorage(
  backend: StorageBackend,
  env: NodeJS.ProcessEnv
): Promise<IStorage> {
  if (backend === 'redis') {
    const url = env.REDIS_URL;
    if (!url) throw new Error('REDIS_URL is required when STORAGE_BACKEND=redis');
    const s = new RedisStorage(url);
    await s.connect();
    return s;
  }
  if (backend === 'postgres') {
    const url = env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is required when STORAGE_BACKEND=postgres');
    const s = new PostgresStorage(url);
    await s.migrate();
    return s;
  }
  const dir = env.FILE_STORAGE_DIR ?? './data';
  return new FileStorage(dir);
}

export function parseStorageBackend(raw: string | undefined): StorageBackend {
  const v = (raw ?? 'file').toLowerCase();
  if (v === 'redis' || v === 'postgres' || v === 'file') return v;
  return 'file';
}
