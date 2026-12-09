import { cpSync, mkdirSync, rmSync } from 'node:fs';

// Builds public/ from the frontend package bundle. Plain node:fs so the
// same command works under Windows cmd, Git Bash and Alpine sh in the
// image — the npm-script shell differs between those, and shell builtins
// like mkdir would misbehave (mkdir -p creates a literal "-p" dir)
rmSync('public', { recursive: true, force: true });
mkdirSync('public', { recursive: true });
cpSync('node_modules/@hexlet/js-online-store-frontend/dist', 'public', { recursive: true });
