import { api } from "./default-client.js";

export const init = api.init;
export const track = api.track;
export const page = api.page;
export const identify = api.identify;
export const reset = api.reset;
export const flush = api.flush;
export const on = api.on;
export const off = api.off;
export const debug = api.debug;
export const inspect = api.inspect;
export const tracking = api.tracking;
export const consent = api.consent;

export type {
  ConsentStatus,
  IdentifyOptions,
  Identifiers,
  InitOptions,
  InspectState,
  SdkError,
  Signature,
  Signatures,
  TrackingStatus,
} from "./types.js";
