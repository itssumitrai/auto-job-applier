import type { Fetch } from "./enrich.ts";

/** A fetch that answers from a route table, so tests never touch live sites. Unknown URLs fail like a dead host. */
export function fakeFetch(routes: Record<string, { status?: number; json?: unknown; html?: string }>) {
  const calls: string[] = [];
  const fetch: Fetch = async (url) => {
    calls.push(url);
    const route = routes[url];
    if (!route) throw new TypeError("fetch failed: getaddrinfo ENOTFOUND");
    const body = route.json !== undefined ? JSON.stringify(route.json) : (route.html ?? "");
    return new Response(body, { status: route.status ?? 200 });
  };
  return { fetch, calls };
}
