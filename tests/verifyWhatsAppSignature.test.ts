import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
import type { Request } from 'express';
import { verifyMetaWhatsAppSignature } from '../src/api/verifyWhatsAppSignature';

describe('verifyMetaWhatsAppSignature', () => {
  it('returns true when secret is unset', () => {
    const req = { headers: {}, rawBody: Buffer.from('{}') } as Request & { rawBody?: Buffer };
    expect(verifyMetaWhatsAppSignature(undefined, req)).toBe(true);
  });

  it('accepts valid sha256 signature', () => {
    const secret = 'testsecret';
    const body = Buffer.from('{"hello":1}');
    const sig =
      'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
    const req = {
      headers: { 'x-hub-signature-256': sig },
      rawBody: body,
    } as unknown as Request & { rawBody?: Buffer };
    expect(verifyMetaWhatsAppSignature(secret, req)).toBe(true);
  });

  it('rejects wrong signature', () => {
    const secret = 'testsecret';
    const body = Buffer.from('payload');
    const req = {
      headers: { 'x-hub-signature-256': 'sha256=deadbeef' },
      rawBody: body,
    } as unknown as Request & { rawBody?: Buffer };
    expect(verifyMetaWhatsAppSignature(secret, req)).toBe(false);
  });
});
