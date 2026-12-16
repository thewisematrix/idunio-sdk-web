import type { Client } from "./client.js";
import type { ConsentStatus, IdentifyOptions, Identifiers, InitOptions } from "./types.js";

export function makeApi(client: Client) {
  return {
    init: (options: InitOptions) => client.init(options),
    track: (name: string, properties?: Record<string, unknown>) => client.track(name, properties),
    page: (properties?: Record<string, unknown>) => client.page(properties),
    identify: (identifiers: Identifiers, options?: IdentifyOptions) => client.identify(identifiers, options),
    reset: () => client.reset(),
    flush: () => client.flush(),
    on: (event: string, callback: (payload: unknown) => void) => client.on(event, callback),
    off: (event: string, callback: (payload: unknown) => void) => client.off(event, callback),
    debug: (enabled: boolean) => client.debug(enabled),
    inspect: () => client.inspect(),
    tracking: {
      set: (status: "granted" | "denied") => client.setTracking(status),
      get: () => client.getTracking(),
    },
    consent: {
      set: (channel: string, status: ConsentStatus) => client.setConsent(channel, status),
      get: (channel: string) => client.getConsent(channel),
    },
  };
}

export type Api = ReturnType<typeof makeApi> & { loaded?: boolean } & Record<string, unknown>;
