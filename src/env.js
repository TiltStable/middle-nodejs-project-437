import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

// Loads .env from the project root (not the current directory, so running
// `node src/server.js` from anywhere works); real environment variables
// always win because process.loadEnvFile never overwrites existing ones
export const loadEnv = () => {
  const envPath = join(projectRoot, '.env');
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
};

// The connection string comes from the environment only. A missing value or
// a malformed .env line (a line without "=" is silently skipped by
// loadEnvFile on recent Node versions) must fail loudly and point at the
// real cause instead of falling back to pg defaults
export const readDatabaseUrl = () => {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set: export it, or put a single "DATABASE_URL=postgres://..." line in .env',
    );
  }
  if (!/^postgres(ql)?:\/\//.test(url)) {
    throw new Error(
      'DATABASE_URL is malformed: expected a postgres:// or postgresql:// connection string',
    );
  }
  try {
    new URL(url);
  } catch {
    throw new Error('DATABASE_URL is malformed: the value does not parse as a URL');
  }
  return url;
};
