import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  BATCH,
  CHANNELS,
  DEBUG_MESSAGES,
  DEFAULT_ENDPOINT,
  GZIP_FROM_BYTES,
  INIT_OPTIONS,
  LIMITS,
  PAGE_HIDE_MAX_BYTES,
  QUEUE,
  RETRY,
  ROBOT_MARKERS,
  ROUTES,
  SEND_ORDER,
} from "../src/constants.js";
import { PUSH_DEBUG_MESSAGES, SERVICE_WORKER_WAIT_MS } from "../src/push/types.js";
import { contract } from "./support/contract.js";

describe("constants of the SDK follow contract.json", () => {
  it("batching, compression, retry and queue", () => {
    expect(DEFAULT_ENDPOINT).toBe(contract.default_endpoint);
    expect(BATCH.maxItems).toBe(contract.batch.max_items);
    expect(BATCH.maxRawBytes).toBe(contract.batch.max_raw_bytes);
    expect(BATCH.sendWhenQueued).toBe(contract.batch.send_when_queued_items);
    expect(BATCH.sendEveryMs).toBe(contract.batch.send_every_ms_while_queued);
    expect(GZIP_FROM_BYTES).toBe(contract.compression.gzip_from_raw_bytes);
    expect(PAGE_HIDE_MAX_BYTES).toBe(contract.compression.page_hide.max_raw_bytes);
    expect(RETRY.baseMs).toBe(contract.retry.base_ms);
    expect(RETRY.capMs).toBe(contract.retry.cap_ms);
    expect(QUEUE.maxItems).toBe(contract.queue.max_items);
    expect(QUEUE.maxBytes).toBe(contract.queue.max_bytes);
    expect(QUEUE.maxAgeMs).toBe(contract.queue.max_age_days * 24 * 60 * 60 * 1000);
  });

  it("limits of an event", () => {
    const limits = contract.event_limits;
    expect(LIMITS.nameMaxChars).toBe(limits.name.max_chars);
    expect(LIMITS.reservedPrefix).toBe(limits.name.reserved_prefix);
    expect(LIMITS.identifierTypePattern.source).toBe(limits.identifier_type_pattern);
    expect(LIMITS.identifiersMax).toBe(limits.identifiers.max);
    expect(LIMITS.identifierValueMaxChars).toBe(limits.identifiers.value_max_chars);
    expect(LIMITS.eventMaxBytes).toBe(limits.event_max_bytes);
    expect(LIMITS.maxDepth).toBe(limits.max_depth);
    expect(LIMITS.maxKeys).toBe(limits.max_keys_all_levels);
    expect(LIMITS.textMaxBytes).toBe(limits.text_max_bytes);
  });

  it("routes, send order, channels, options, robots and messages", () => {
    expect([...SEND_ORDER]).toEqual(contract.batch.send_order);
    expect(ROUTES.events.path).toBe(contract.routes["events.batch"].path);
    expect(ROUTES.identifications.path).toBe(contract.routes["sdk_identifications.record"].path);
    expect(ROUTES.channel_consents.path).toBe(contract.routes["channel_consents.record_from_device"].path);
    expect(ROUTES.push_permission_steps.path).toBe(contract.routes["push_permission_steps.record"].path);
    expect(ROUTES.push_web_subscriptions.path).toBe(contract.routes["push_web_subscriptions.register"].path);
    expect(ROUTES.push_web_unsubscriptions.path).toBe(contract.routes["push_web_subscriptions.unregister"].path);
    expect(ROUTES.service_workers.path).toBe(contract.routes["sdk_service_workers.record"].path);
    expect(ROUTES.message_interactions.path).toBe(contract.routes["message_interactions.record"].path);
    expect([...CHANNELS]).toEqual(contract.consent.channels);
    expect([...INIT_OPTIONS]).toEqual(contract.init_options);
    expect([...ROBOT_MARKERS]).toEqual(contract.robots.user_agent_markers);
    expect(DEBUG_MESSAGES.invalidKey("{endpoint}")).toBe(contract.debug_messages.invalid_key);
    expect(DEBUG_MESSAGES.originNotAllowed("{origin}")).toBe(contract.debug_messages.origin_not_allowed);
    expect(DEBUG_MESSAGES.robot).toBe(contract.debug_messages.robot);
    expect(DEBUG_MESSAGES.noIndexedDb).toBe(contract.debug_messages.no_indexeddb);
    expect(DEBUG_MESSAGES.noWindow).toBe(contract.debug_messages.no_window);
    expect(PUSH_DEBUG_MESSAGES.asking).toBe(contract.debug_messages.push_asking);
    expect(SERVICE_WORKER_WAIT_MS).toBe(contract.push.service_worker_wait_ms);
    expect(PUSH_DEBUG_MESSAGES.answered("{permission}")).toBe(contract.debug_messages.push_answered);
    expect(PUSH_DEBUG_MESSAGES.subscribed).toBe(contract.debug_messages.push_subscribed);
    expect(PUSH_DEBUG_MESSAGES.subscribeFailed("{reason}", "{message}")).toBe(contract.debug_messages.push_subscribe_failed);
    expect(PUSH_DEBUG_MESSAGES.unsubscribeFailed("{message}")).toBe(contract.debug_messages.push_unsubscribe_failed);
  });

  it("every error code the SDK reports is an error of the contract", () => {
    const codes = new Set<string>();
    for (const file of ["../src/client.ts", "../src/validate.ts", "../src/push/controller.ts"]) {
      for (const match of readFileSync(new URL(file, import.meta.url), "utf8").matchAll(/code: "([a-z_]+)"/g)) codes.add(match[1]!);
    }
    expect(codes.size).toBeGreaterThan(0);
    for (const code of codes) expect(Object.keys(contract.errors), code).toContain(code);
  });

  it("the default address of the service worker is the one of the contract", () => {
    const path = /private swPath = "([^"]+)";/.exec(readFileSync(new URL("../src/client.ts", import.meta.url), "utf8"))?.[1];
    expect(path).toBe(contract.service_worker.default_path);
  });
});
