import { pathToFileURL } from "node:url";

// Polls `<baseUrl>/api/health` until it answers 200 with `{"status":"ok"}`.
export async function checkHealth(
  baseUrl,
  { attempts = 6, delayMs = 10_000, timeoutMs = 10_000, fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {} } = {},
) {
  const url = `${baseUrl.replace(/\/+$/, "")}/api/health`;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
      const body = response.ok ? await response.json() : null;
      if (body?.status === "ok") return true;
      log(`Attempt ${attempt}/${attempts}: unhealthy response (HTTP ${response.status})`);
    } catch (error) {
      log(`Attempt ${attempt}/${attempts}: ${error.message}`);
    }
    if (attempt < attempts) await sleep(delayMs);
  }
  return false;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const baseUrl = process.argv[2];
  if (!baseUrl) {
    console.error("Usage: node health-check.js <base-url>");
    process.exit(2);
  }
  const healthy = await checkHealth(baseUrl, { log: console.log });
  console.log(healthy ? "Healthy" : "Health check failed");
  process.exit(healthy ? 0 : 1);
}
