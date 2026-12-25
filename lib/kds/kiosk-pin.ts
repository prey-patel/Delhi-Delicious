import crypto from 'node:crypto';

export function isValidSixDigitPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{6}$/.test(pin);
}

export function hashKioskPin(pin: string, existingSalt?: string): { hash: string; salt: string } {
  if (!isValidSixDigitPin(pin)) {
    throw new Error('Kitchen PIN must be exactly 6 digits.');
  }
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyKioskPinHash(pin: string, expectedHash: string, salt: string): boolean {
  if (!isValidSixDigitPin(pin) || !expectedHash || !salt) {
    return false;
  }
  try {
    const derivedBuf = crypto.scryptSync(pin, salt, 64);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (derivedBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}
