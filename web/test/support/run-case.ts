import { contract, expand, matches, subset, type Json } from "./contract.js";
import { World } from "./world.js";

const KNOWN_EXPECTATIONS = new Set([
  "settings_fetches",
  "settings_requests",
  "requests",
  "errors",
  "debug_log",
  "queue",
  "returns",
  "events_emitted",
  "storage_touched",
  "push_actions",
  "notifications",
  "opened_windows",
  "focused_windows",
  "address_bar",
]);

function lowerKeys(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
}

export async function runCase(data: Json): Promise<void> {
  const world = new World(data);
  for (const step of data.steps) {
    await world.run(step);
    await world.settle();
  }
  await world.settle();

  const expect = data.expect as Json;
  const failures: string[] = [];
  for (const key of Object.keys(expect)) {
    if (!KNOWN_EXPECTATIONS.has(key)) failures.push(`the runner does not know the expectation ${key}`);
  }

  if (expect.settings_fetches !== undefined && world.settingsRequests.length !== expect.settings_fetches) {
    failures.push(`settings fetches: ${world.settingsRequests.length}, expected ${expect.settings_fetches}`);
  }

  for (const [at, wanted] of (expect.settings_requests ?? []).entries()) {
    const actual = world.settingsRequests[at];
    if (!actual) {
      failures.push(`settings request ${at} was not made`);
      continue;
    }
    if (actual.method !== wanted.method || actual.url !== wanted.url) failures.push(`settings request ${at}: ${actual.method} ${actual.url}`);
    const headers = lowerKeys(actual.headers);
    for (const [name, value] of Object.entries(wanted.headers ?? {})) {
      if (headers[name.toLowerCase()] !== value) failures.push(`settings request ${at}: header ${name}`);
    }
  }

  const bound = new Map<string, string>();
  const wantedRequests: Json[] = expect.requests ?? [];
  if (world.requests.length !== wantedRequests.length) {
    failures.push(`${world.requests.length} requests were made, expected ${wantedRequests.length}: ${world.requests.map((request) => `${request.method} ${request.url}@${request.at_ms}`).join(", ")}`);
  } else {
    for (const [at, wanted] of wantedRequests.entries()) {
      const actual = world.requests[at]!;
      const label = `request ${at} (${wanted.url})`;
      if (actual.at_ms !== wanted.at_ms) failures.push(`${label}: made at ${actual.at_ms} ms, expected ${wanted.at_ms}`);
      if (actual.method !== wanted.method) failures.push(`${label}: method ${actual.method}`);
      if (actual.url !== wanted.url) failures.push(`${label}: url ${actual.url}`);
      if (actual.encoding !== wanted.encoding) failures.push(`${label}: encoding ${actual.encoding}, expected ${wanted.encoding}`);
      if (actual.keepalive !== wanted.keepalive) failures.push(`${label}: keepalive ${actual.keepalive}`);
      if (wanted.raw_body_bytes !== undefined && actual.rawBytes !== wanted.raw_body_bytes) {
        failures.push(`${label}: ${actual.rawBytes} raw bytes, expected ${wanted.raw_body_bytes}`);
      }
      const headers = lowerKeys(actual.headers);
      for (const [name, value] of Object.entries(wanted.headers ?? {})) {
        if (headers[name.toLowerCase()] !== value) failures.push(`${label}: header ${name}`);
      }
      const problem = matches(expand(wanted.body), JSON.parse(actual.rawBody), bound);
      if (problem) failures.push(`${label}: body ${problem}`);
    }
  }

  if (expect.errors !== undefined) {
    if (world.errors.length !== expect.errors.length) {
      failures.push(`errors: ${JSON.stringify(world.errors)}, expected ${JSON.stringify(expect.errors)}`);
    } else {
      for (const [at, wanted] of expect.errors.entries()) {
        const problem = subset(wanted, world.errors[at]);
        if (problem) failures.push(`error ${at}: ${problem}`);
      }
    }
  }

  if (expect.debug_log !== undefined) {
    const heads = Object.values<string>(contract.debug_messages).map((message) => message.split("{")[0]!);
    const seen = world.logs.filter((line) => heads.some((head) => line.startsWith(head)));
    if (JSON.stringify(seen) !== JSON.stringify(expect.debug_log)) {
      failures.push(`debug log: ${JSON.stringify(seen)}, expected ${JSON.stringify(expect.debug_log)}`);
    }
  }

  if (expect.events_emitted !== undefined && JSON.stringify(world.emitted) !== JSON.stringify(expect.events_emitted)) {
    failures.push(`events emitted: ${JSON.stringify(world.emitted)}`);
  }

  if (expect.push_actions !== undefined && JSON.stringify(world.pushActions) !== JSON.stringify(expect.push_actions)) {
    failures.push(`push actions: ${JSON.stringify(world.pushActions)}`);
  }
  if (expect.notifications !== undefined) {
    const shown = world.notifications.map((entry) => ({ title: entry.title, tag: entry.tag }));
    if (JSON.stringify(shown) !== JSON.stringify(expect.notifications)) failures.push(`notifications: ${JSON.stringify(shown)}`);
  }
  for (const [key, actual] of [
    ["opened_windows", world.openedWindows],
    ["focused_windows", world.focusedWindows],
  ] as const) {
    if (expect[key] !== undefined && JSON.stringify(actual) !== JSON.stringify(expect[key])) failures.push(`${key}: ${JSON.stringify(actual)}`);
  }
  if (expect.address_bar !== undefined && world.address !== expect.address_bar) failures.push(`address bar: ${world.address}`);

  if (expect.storage_touched !== undefined && world.storageTouched !== expect.storage_touched) {
    failures.push(`storage touched: ${world.storageTouched}`);
  }

  for (const [label, wanted] of Object.entries<Json>(expect.returns ?? {})) {
    const problem = subset(wanted, world.returns[label]);
    if (problem) failures.push(`returned value ${label}: ${problem}`);
  }

  if (expect.queue) {
    const rows = await world.store.listItems();
    const queue = expect.queue;
    const bytes = rows.reduce((sum, row) => sum + row.bytes, 0);
    if (queue.items !== undefined && rows.length !== queue.items) failures.push(`queue has ${rows.length} items, expected ${queue.items}`);
    if (queue.bytes_at_most !== undefined && bytes > queue.bytes_at_most) failures.push(`queue has ${bytes} bytes`);
    if (queue.bytes_at_least !== undefined && bytes < queue.bytes_at_least) failures.push(`queue has only ${bytes} bytes`);
    if (queue.dropped_events_at_least !== undefined && world.tab().client.inspect().dropped_events < queue.dropped_events_at_least) {
      failures.push("too few dropped events");
    }
    if (queue.oldest) {
      const problem = subset(queue.oldest, rows[0]?.item.wire);
      if (problem) failures.push(`oldest item: ${problem}`);
    }
    if (queue.newest) {
      const problem = subset(queue.newest, rows[rows.length - 1]?.item.wire);
      if (problem) failures.push(`newest item: ${problem}`);
    }
  }

  if (failures.length > 0) throw new Error(`${data.name}:\n${failures.join("\n")}`);
}
