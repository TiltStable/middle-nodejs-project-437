import { describe, expect, it } from 'vitest';

import { readDatabaseUrl } from '../src/env.js';

describe('readDatabaseUrl', () => {
  it('throws loudly when DATABASE_URL is missing', () => {
    const previous = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      expect(() => readDatabaseUrl()).toThrow(/DATABASE_URL is not set/);
    } finally {
      if (previous !== undefined) {
        process.env.DATABASE_URL = previous;
      }
    }
  });

  it('throws when the value is not a postgres connection string', () => {
    process.env.DATABASE_URL = 'mysql://user:pw@localhost/db';
    expect(() => readDatabaseUrl()).toThrow(/malformed/);
  });

  it('throws when the value cannot be parsed as a URL at all', () => {
    process.env.DATABASE_URL = 'postgres://[::1:5432/db';
    expect(() => readDatabaseUrl()).toThrow(/malformed/);
  });

  it('returns a valid connection string unchanged', () => {
    const url = 'postgresql://user:pw@127.0.0.1:5433/pcparts';
    process.env.DATABASE_URL = url;
    expect(readDatabaseUrl()).toBe(url);
  });
});
