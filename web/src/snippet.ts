import type { Api } from "./api.js";
import type { Client } from "./client.js";
import { DEFAULT_ENDPOINT } from "./constants.js";

export interface SnippetOptions {
  version: string;
  integrity: string;
  baseUrl?: string;
}

const STUBBED = ["init", "track", "page", "identify", "reset", "flush", "on", "debug"];
const STUBBED_PUSH = ["subscribe", "unsubscribe", "showPrompt", "declinedSoftPrompt"];

const INTEGRITY = /^sha(256|384|512)-[A-Za-z0-9+/]+=*$/;

export function renderSnippet(options: SnippetOptions): string {
  if (!INTEGRITY.test(options.integrity)) {
    throw new Error("the snippet needs the integrity hash of the version (sha384-...)");
  }
  const base = (options.baseUrl ?? DEFAULT_ENDPOINT).replace(/\/+$/, "");
  const names = STUBBED.map((name) => `"${name}"`).join(",");
  const pushNames = STUBBED_PUSH.map((name) => `"${name}"`).join(",");
  return [
    "!function(w,d,v){var q=w.idunio=w.idunio||[];if(q.loaded)return;",
    'function stub(path){return function(){q.push([path].concat([].slice.call(arguments)))}}',
    `[${names}].forEach(function(m){q[m]=stub(m)});`,
    'q.tracking={set:stub("tracking.set")};q.consent={set:stub("consent.set")};',
    "q.push_=q.push=function(){return[].push.apply(q,arguments)};",
    `[${pushNames}].forEach(function(m){q.push[m]=stub("push."+m)});`,
    'var s=d.createElement("script");s.async=true;s.crossOrigin="anonymous";',
    `s.src="${base}/sdk/web/"+v+"/idunio.min.js";`,
    `s.integrity="${options.integrity}";d.head.appendChild(s)}(window,document,"${options.version}");`,
  ].join("");
}

function resolvePath(api: Record<string, unknown>, path: string): ((...args: unknown[]) => unknown) | null {
  let target: unknown = api;
  for (const part of path.split(".")) {
    if (typeof target !== "object" || target === null) return null;
    target = (target as Record<string, unknown>)[part];
  }
  return typeof target === "function" ? (target as (...args: unknown[]) => unknown) : null;
}

export function replayEntry(entry: unknown, api: Api): void {
  if (!Array.isArray(entry) || typeof entry[0] !== "string") return;
  const call = resolvePath(api, entry[0]);
  if (!call) return;
  try {
    call(...entry.slice(1));
  } catch {
    return;
  }
}

export function activateStub(queue: unknown, api: Api, client: Client): void {
  const entries: unknown[] = Array.isArray(queue) ? Array.prototype.slice.call(queue) : [];
  for (const entry of entries) replayEntry(entry, api);
  api.loaded = true;
  client.ready();
}

export function takeOverQueue(queue: unknown, api: Api): { push(...entries: unknown[]): number } {
  const entries: unknown[] = Array.isArray(queue) ? Array.prototype.slice.call(queue) : [];
  for (const entry of entries) replayEntry(entry, api);
  return {
    push(...more: unknown[]): number {
      for (const entry of more) replayEntry(entry, api);
      return more.length;
    },
  };
}
