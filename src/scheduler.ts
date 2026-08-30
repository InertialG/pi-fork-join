/**
 * A bounded async worker pool (mapLimit).
 *
 * Runs `fn` over `items` with at most `limit` concurrent executions. Unlike an
 * unbounded `Promise.all`, this keeps the number of in-flight forks bounded and
 * guarantees strict concurrency limiting for deterministic behavior.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const safeLimit = Math.max(1, Math.min(limit, items.length));
  const results = new Array<R>(items.length);
  let next = 0;

  const worker = async (): Promise<void> => {
    while (true) {
      const idx = next;
      if (idx >= items.length) return;
      next += 1;
      results[idx] = await fn(items[idx], idx);
    }
  };

  await Promise.all(Array.from({ length: safeLimit }, worker));
  return results;
}
