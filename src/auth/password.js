import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';

import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);

// Cost parameters travel with the hash so a future change does not
// invalidate stored passwords
const SCRYPT = { N: 16384, r: 8, p: 1, keyLength: 64 };
const SALT_LENGTH = 16;

// Stored format: scrypt:N:r:p:saltHex:hashHex — salt and cost params live
// in the same string as the hash
export const hashPassword = async (password) => {
  const salt = randomBytes(SALT_LENGTH);
  const derived = await scrypt(password, salt, SCRYPT.keyLength, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
  });
  return [
    'scrypt',
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString('hex'),
    derived.toString('hex'),
  ].join(':');
};

// timingSafeEqual needs equal-length buffers: both sides are keyLength
// bytes when the stored string parses. A malformed stored string cannot
// match anything real and is rejected — but Buffer.from(x, 'hex') silently
// truncates at the first bad byte, so byte lengths must be checked
// explicitly: a corrupted hash would otherwise derive a 0-length key and
// accept ANY password (timingSafeEqual of two empty buffers is true)
export const verifyPassword = async (password, stored) => {
  const parts = stored.split(':');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, n, r, p, saltHex, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  const salt = Buffer.from(saltHex, 'hex');
  if (expected.length !== SCRYPT.keyLength || salt.length !== SALT_LENGTH) {
    return false;
  }
  // Corrupted cost parameters must reject too, not throw a 500: N stays a
  // power of two in a sane range (the ceiling keeps the bit trick int32-safe)
  const N = Number(n);
  const rCost = Number(r);
  const pCost = Number(p);
  const validCost =
    Number.isInteger(N) &&
    N >= 2 &&
    N <= 2 ** 20 &&
    (N & (N - 1)) === 0 &&
    Number.isInteger(rCost) &&
    rCost >= 1 &&
    Number.isInteger(pCost) &&
    pCost >= 1;
  if (!validCost) {
    return false;
  }
  try {
    const derived = await scrypt(password, salt, expected.length, { N, r: rCost, p: pCost });
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
};
