// Disposable directories for a test file. The importing file removes every one
// of them after each of its tests.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach } from "vitest";

/** @type {string[]} */
const directories = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** @param {string} prefix */
export function tempDir(prefix) {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  directories.push(directory);
  return directory;
}

/**
 * A directory holding `files`, keyed by path relative to it.
 * @param {string} prefix
 * @param {Readonly<Record<string, string>>} [files]
 */
export function tempTree(prefix, files = {}) {
  const directory = tempDir(prefix);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  }
  return directory;
}
