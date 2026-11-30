/** Logs slow server steps (no personal data: labels and durations only), readable in Vercel runtime logs. */
export async function timed<T>(label: string, p: Promise<T> | (() => Promise<T>), thresholdMs = 250): Promise<T> {
  const t = performance.now();
  try {
    return await (typeof p === "function" ? p() : p);
  } finally {
    const ms = Math.round(performance.now() - t);
    if (ms >= thresholdMs) console.log(`perf ${label} ${ms}ms`);
  }
}
