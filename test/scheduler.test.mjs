import test from "node:test";
import assert from "node:assert/strict";
import { loadSource } from "./load-source.mjs";

let mod;
let cleanup;
test.before(async () => {
  const loaded = await loadSource("src/scheduler.ts");
  mod = loaded.mod;
  cleanup = loaded.cleanup;
});
test.after(() => cleanup());

test("mapLimit respects the concurrency limit", async () => {
  let active = 0;
  let maxActive = 0;
  const items = [1, 2, 3, 4, 5, 6, 7, 8];
  const result = await mod.mapLimit(items, 2, async (n) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 5));
    active -= 1;
    return n * 10;
  });
  assert.equal(maxActive, 2, "never more than 2 concurrent");
  assert.deepEqual(result, [10, 20, 30, 40, 50, 60, 70, 80]);
});

test("mapLimit preserves input order", async () => {
  const items = [0, 1, 2, 3, 4, 5];
  // Deliberately invert completion time to prove ordering is by index, not finish.
  const result = await mod.mapLimit(items, 3, async (n) => {
    await new Promise((r) => setTimeout(r, 20 - n * 3));
    return n;
  });
  assert.deepEqual(result, [0, 1, 2, 3, 4, 5]);
});

test("mapLimit with limit larger than length runs all", async () => {
  const result = await mod.mapLimit([1, 2, 3], 10, async (n) => n * 2);
  assert.deepEqual(result, [2, 4, 6]);
});

test("mapLimit with empty items returns empty", async () => {
  assert.deepEqual(await mod.mapLimit([], 4, async () => 1), []);
});

test("mapLimit propagates rejections", async () => {
  await assert.rejects(
    mod.mapLimit([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error("boom");
      return n;
    }),
    /boom/,
  );
});
