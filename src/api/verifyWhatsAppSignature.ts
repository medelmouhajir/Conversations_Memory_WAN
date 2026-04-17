import crypto from 'crypto';
import type { Request } from 'express';

export function verifyMetaWhatsAppSignature(
  secret: string | undefined,
  req: Request & { rawBody?: Buffer }
): boolean {
  if (!secret) return true;
  const sig = req.headers['x-hub-signature-256'];
  if (typeof sig !== 'string' || !req.rawBody?.length) return false;
  const expected =
    'sha256=' + crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');
  if (sig.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}
