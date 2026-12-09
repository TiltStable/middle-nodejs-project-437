import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Creates a disposable public dir with one index.html and one asset, so the
// static plugin has something real to serve in tests
export const createStaticDirFixture = () => {
  const root = mkdtempSync(join(tmpdir(), 'bp437-static-'));
  mkdirSync(join(root, 'assets'), { recursive: true });
  writeFileSync(join(root, 'index.html'), '<!doctype html><html><body>store</body></html>');
  writeFileSync(join(root, 'assets', 'app.js'), 'console.log("app");');

  return {
    dir: root,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
};
