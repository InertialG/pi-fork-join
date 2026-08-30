import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Load a pi-fork-join `.ts` source module for testing.
 *
 * Node strips types from `.ts` by default, but does not resolve relative
 * `./x.js` imports to `./x.ts`. This helper reads the source, rewrites relative
 * `.js` import specifiers to `.ts`, optionally substitutes external module
 * imports with inline stub modules (used to fake `@earendil-works/...` for
 * pure-module tests), and imports the rewritten copy from a temp dir.
 */
export async function loadSource(relPath, { stubDeps = {} } = {}) {
  const sourcePath = path.join(process.cwd(), relPath);
  let source = fs.readFileSync(sourcePath, "utf-8");

  // Rewrite relative `./x.js` -> `./x.ts`.
  source = source.replace(/(from\s+["'])(\.\/[^"']+)\.js(["'])/g, "$1$2.ts$3");

  // Substitute external module imports with inline stub modules.
  const stubPaths = new Map();
  let stubIndex = 0;
  for (const from of Object.keys(stubDeps)) {
    const stubName = `stub-${stubIndex++}.mjs`;
    stubPaths.set(from, stubName);
    const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    source = source.replace(
      new RegExp(`from\\s+["']${escaped}["']`),
      `from "./${stubName}"`,
    );
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-fork-join-test-"));

  // Copy src/*.ts into the temp root so relative `./types.ts`-style imports
  // resolve. (Pure modules only import each other + type-only external deps.)
  const srcDir = path.join(process.cwd(), "src");
  for (const file of fs.readdirSync(srcDir)) {
    fs.copyFileSync(path.join(srcDir, file), path.join(tmpDir, file));
  }

  for (const [from, stubName] of stubPaths) {
    fs.writeFileSync(path.join(tmpDir, stubName), stubDeps[from]);
  }

  const modPath = path.join(tmpDir, "module.ts");
  fs.writeFileSync(modPath, source);
  const mod = await import(`${pathToFileURL(modPath).href}?t=${Date.now()}`);
  return { mod, cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }) };
}
