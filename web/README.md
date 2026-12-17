# Web SDK

`@idunio/web` is the browser SDK of Idunio. It records events, page views and who the person is, the consent of the person on each channel and, with its push part, web push, and sends them to the ingestion host of Idunio with a web key. The [SDKs and integrations](https://api.idunio.com/reference/sdks.md) page lists the other ways of using it.

## Turning it on from the product side

An agent or a person does this once per tenant, with the operations of Idunio (API, `idu` or MCP); the site only needs the web key.

1. **A web key.** [keys.create](https://api.idunio.com/reference/keys/keys.create.md) with `"kind": "web"`, the origins of the site in `allowed_origins` (such as `https://shop.example.com` or `https://*.example.com`) and, so the SDK sends before anyone signs in, an `anonymous_identity_type`. The person who creates it sees the secret once and pastes it in the site. Change the origins or the anonymous type later with [keys.update](https://api.idunio.com/reference/keys/keys.update.md). A web key is public by design: it only sends events and SDK data, from the origins it allows.
2. **The identifiers.** [identity_types.list](https://api.idunio.com/reference/identity_types/identity_types.list.md) lists the identifier types of the tenant; the anonymous type of the key and every type passed to `identify` must exist there.
3. **Identity verification.** By default every identifier a web key sends, other than the anonymous one, needs a signature made by the backend of the site with a secret of [identity_verification_secrets.create](https://api.idunio.com/reference/identity_verification_secrets/identity_verification_secrets.create.md); the formula is in [concepts](https://api.idunio.com/reference/concepts.md). [identity_verification.get](https://api.idunio.com/reference/identity_verification/identity_verification.get.md) shows whether it is required, and [identity_verification.set_required](https://api.idunio.com/reference/identity_verification/identity_verification.set_required.md) turns the requirement on or off.
4. **Web push, when used.** [push_web_channel.enable](https://api.idunio.com/reference/push_web_channel/push_web_channel.enable.md) turns the channel on; browsers can subscribe once [push_web_channel.get](https://api.idunio.com/reference/push_web_channel/push_web_channel.get.md) shows `vapid_state` `ready`, and the SDK learns the public key from [sdk_settings.get](https://api.idunio.com/reference/sdk_settings/sdk_settings.get.md) within about a minute. [push_web_messages.send_test](https://api.idunio.com/reference/push_web_messages/push_web_messages.send_test.md) sends a test to one browser, [push_web_subscriptions.list](https://api.idunio.com/reference/push_web_subscriptions/push_web_subscriptions.list.md) lists the browsers of a profile and [push_web_subscriptions.remove](https://api.idunio.com/reference/push_web_subscriptions/push_web_subscriptions.remove.md) stops sending to one.
5. **What arrived.** [quarantine.list](https://api.idunio.com/reference/quarantine/quarantine.list.md) shows the events kept aside and why, [catalog.events](https://api.idunio.com/reference/catalog/catalog.events.md) what the tenant sends, and [profiles.get](https://api.idunio.com/reference/profiles/profiles.get.md) a person with its events.

## Install

### npm

`npm install` takes the latest published version.

```sh
npm install @idunio/web
```

| Import | What it has |
| --- | --- |
| `@idunio/web` | `init`, `track`, `page`, `identify`, `reset`, `flush`, `tracking`, `consent`, `on`, `off`, `debug`, `inspect` and the types |
| `@idunio/web/push` | web push: `isSupported`, `permission`, `canAsk`, `showPrompt`, `declinedSoftPrompt`, `subscribe`, `unsubscribe`, `state`; sites without push never download it |
| `@idunio/web/react` | `IdunioProvider`, `useIdunio` and `usePageViews` for React and Next.js (React 17 or later, an optional peer dependency) |
| `@idunio/web/sw/idunio-sw.js` | the service worker file web push needs, to serve from the origin of the site |

The package is ES modules with TypeScript types and no dependency. Importing and calling init outside a browser touches nothing and does nothing; with debug it says so.

```ts
import { init, track, page } from "@idunio/web";

init({ key: "idu_web_..." });
page();
track("Order Completed", { order_id: "A-1001", total: 59.9, currency: "USD" });
```

### Script tag (plain HTML, no build)

Paste it in the `<head>` of every page. It loads the file of one version from the ingestion host with its `integrity`, the SHA-384 of that exact file, so the browser refuses a changed file. Every published version keeps its address and its file.

The snippet below loads **1.0.3**, the newest version the ingestion host serves as a script; npm has every published version.

```html
<script>
  !function(w,d,v){var q=w.idunio=w.idunio||[];if(q.loaded)return;function stub(path){return function(){q.push([path].concat([].slice.call(arguments)))}}["init","track","page","identify","reset","flush","on","debug"].forEach(function(m){q[m]=stub(m)});q.tracking={set:stub("tracking.set")};q.consent={set:stub("consent.set")};q.push_=q.push=function(){return[].push.apply(q,arguments)};["subscribe","unsubscribe","showPrompt","declinedSoftPrompt"].forEach(function(m){q.push[m]=stub("push."+m)});var s=d.createElement("script");s.async=true;s.crossOrigin="anonymous";s.src="https://ingest.idunio.com/sdk/web/"+v+"/idunio.min.js";s.integrity="sha384-ju4ay8VadtIttsAwTGEMN1VY2z6Pz7weJXy/Z6gM/H7DhDlc/qQN7NRxhlgi0Udw";d.head.appendChild(s)}(window,document,"1.0.3");
  idunio.init({ key: "idu_web_..." });
  idunio.page();
</script>
```

The hash of every version is in `dist/idunio.min.js.integrity` of the npm package of that version: `npm pack @idunio/web@<version>` downloads it. To load another version, change both the version at the end of the snippet and the `integrity`.

Calls made before the file loads wait in a queue and run in order once it loads, so nothing is lost: `init`, `track`, `page`, `identify`, `reset`, `flush`, `on`, `debug`, `tracking.set`, `consent.set`, `push.subscribe`, `push.unsubscribe`, `push.showPrompt`, `push.declinedSoftPrompt`. Push calls work before the load too, with the same names (for example `idunio.push.showPrompt(...)`); `idunio.push_` is the same queue under its former name, kept for pages that use it. Functions that answer a value (`inspect()`, `tracking.get()`, `consent.get()`, `push.isSupported()`, `push.permission()`, `push.canAsk()`, `push.state()`) and `off()` exist only after the load: use them inside `idunio.on("ready", ...)`, which runs once the file has loaded.

With a Content Security Policy, allow the ingestion host: `script-src https://ingest.idunio.com`, `connect-src https://ingest.idunio.com`, and `worker-src 'self'` for the service worker of web push.

### Another environment or host

One package and one file serve every environment. Without `endpoint` the SDK sends to `https://ingest.idunio.com`. A test environment or another host is only another `endpoint`; there is no environment option, and a key works only in the environment that created it.

```ts
init({ key: "idu_web_...", endpoint: "https://ingest.example.com" });
init({ key: "idu_web_...", endpoints: ["https://ingest.example.com", "https://ingest-2.example.com"] });
```

Every ingestion host serves the script tag file at `/sdk/web/<version>/idunio.min.js`, so a script tag that sends elsewhere also loads the file from that host: change the address in `s.src` and pass the same host as `endpoint`.

## Every way of using it

The SDK starts only in the browser: importing it on a server is safe and `init` there does nothing. Each framework calls `init` once and records page views where its router changes the page.

### Plain HTML

The script tag above, then calls anywhere in the page:

```html
<script>
  idunio.track("Order Completed", { order_id: "A-1001", total: 59.9, currency: "USD" });
  idunio.identify({ email: "ana@example.com" }, { signatures: { email: { value: SIGNATURE_FROM_YOUR_SERVER, exp: EXPIRY_FROM_YOUR_SERVER } } });
  idunio.reset();
</script>
```

`identify` with a signature made by the backend of the site; `reset` when the person signs out.

### Next.js, App Router

```tsx
// app/idunio.tsx
"use client";
import { Suspense, type ReactNode } from "react";
import { IdunioProvider, usePageViews } from "@idunio/web/react";
import { usePathname, useSearchParams } from "next/navigation";

function PageViews() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  usePageViews(query ? `${pathname}?${query}` : pathname);
  return null;
}

export function Idunio({ children }: { children: ReactNode }) {
  return (
    <IdunioProvider options={{ key: process.env.NEXT_PUBLIC_IDUNIO_KEY! }}>
      <Suspense fallback={null}><PageViews /></Suspense>
      {children}
    </IdunioProvider>
  );
}
```

Wrap the `body` of `app/layout.tsx`, a server component, with `<Idunio>`. `useSearchParams` must sit inside `Suspense`. `"use client"` goes only on this file.

### Next.js, Pages Router

```tsx
// pages/_app.tsx
import type { AppProps } from "next/app";
import { IdunioProvider, usePageViews } from "@idunio/web/react";
import { useRouter } from "next/router";

function PageViews() {
  const router = useRouter();
  usePageViews(router.asPath);
  return null;
}

export default function App({ Component, pageProps }: AppProps) {
  return (
    <IdunioProvider options={{ key: process.env.NEXT_PUBLIC_IDUNIO_KEY! }}>
      <PageViews />
      <Component {...pageProps} />
    </IdunioProvider>
  );
}
```

For web push in Next.js, serve the service worker without cache:

```js
// next.config.mjs
export default {
  async headers() {
    return [{ source: "/idunio-sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] }];
  },
};
```

With `output: "export"`, `headers()` does not apply: the web server that serves the exported files sends the header.

### Vite and React

```tsx
// src/main.tsx
import { createRoot } from "react-dom/client";
import { IdunioProvider } from "@idunio/web/react";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <IdunioProvider options={{ key: import.meta.env.VITE_IDUNIO_KEY }}>
    <App />
  </IdunioProvider>,
);
```

Then, where the router gives the location (for example `useLocation()` of React Router): `usePageViews(location.pathname + location.search)`. It records one page view each time the value changes.

### Vue 3

```ts
// src/main.ts
import { init, page } from "@idunio/web";

init({ key: import.meta.env.VITE_IDUNIO_KEY });
router.afterEach(() => page());
```

### Nuxt 3

```ts
// plugins/idunio.client.ts (the .client suffix keeps it off the server)
import { init, page } from "@idunio/web";

export default defineNuxtPlugin(() => {
  init({ key: String(useRuntimeConfig().public.idunioKey) });
  useRouter().afterEach(() => page());
});
```

Put the service worker in `public/` and send `Cache-Control: no-cache` for it with `routeRules` of Nitro.

### Angular

```ts
@Injectable({ providedIn: "root" })
export class IdunioService {
  constructor(@Inject(PLATFORM_ID) private platformId: object, private router: Router) {}

  async start(key: string): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) return;
    const sdk = await import("@idunio/web");
    sdk.init({ key });
    if (this.router.navigated) sdk.page();
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => sdk.page());
  }
}
```

`Injectable`, `Inject` and `PLATFORM_ID` come from the main package of Angular, `isPlatformBrowser` from `@angular/common`, `NavigationEnd` and `Router` from `@angular/router`, and `filter` from `rxjs`. `router.navigated` is true when the first navigation ended before the SDK loaded; otherwise `NavigationEnd` records the first page.

For web push, copy the worker with `npx idunio-web copy-sw public` and list it in the `assets` of `angular.json`: `{ "glob": "idunio-sw.js", "input": "public" }`.

## Demos

Every way of using it above has a demo app in the Idunio repository, and each one sends the same six events: Product Viewed, Product Added to Cart, Checkout Started, Order Completed, Search Performed and Newsletter Subscribed. Each demo sends to the test environment of Idunio with a web key of its own.

| Demo | What it shows |
| --- | --- |
| Web, with the script tag | the six events as cards, the sign-in with a signature made by its server (`identify`), another person signing in (the automatic `reset`), `reset`, web push with the soft prompt, a test push confirmed with the authenticator code, the state of `inspect()` and a log of every call |
| Next.js, App Router | the six events, the page views of the router and web push with the id of its subscription, with every page rendered on the server at build time |
| Next.js, Pages Router | the six events, the page views of the router and web push with the id of its subscription, with every page rendered on the server at build time |
| Vite and React | the six events, page views and web push with the id of its subscription |
| Vue 3 | the six events, the page views of the router and web push with the id of its subscription |
| Nuxt 3 | the six events, the plugin that runs in the browser only, the page views of the router and web push with the id of its subscription, with every page rendered on the server at build time |
| Angular | the six events, the page views of the router and web push with the id of its subscription |

## Functions

The same functions exist in the npm package and on `window.idunio` of the script tag.

### `init(options)`

Starts the SDK once per page load; a second `init` does nothing. It never throws: a wrong option is reported to `on("error")` as `invalid_option`.

| Option | Default | What it does |
| --- | --- | --- |
| `key` | required | The web key of the tenant, from `keys.create` with `kind` `web`. It starts with `idu_web_`. |
| `endpoint` | `"https://ingest.idunio.com"` | Address of the ingestion host. A trailing slash is ignored. Pass it only to send to another environment or host. |
| `endpoints` | none | A list of ingestion addresses used in order: a network failure or a 5xx moves the next attempt to the next one. When given, it replaces `endpoint`. |
| `tracking` | `"granted"` | `"pending"` creates, stores and sends nothing until `tracking.set("granted")`; use it while a consent banner waits for the answer. |
| `page_views` | `"manual"` | `"auto"` also records `page_viewed` on route changes of a single-page app (`history.pushState`, `history.replaceState`, `popstate`) when the path or the query changes. `init` itself records none: call `page()` for the first page. |
| `debug` | `false` | `true` writes to the console why something was not sent (the messages are under Debug messages). |
| `service_worker_path` | `"/idunio-sw.js"` | Address of the service worker file on the origin of the site, used by web push. |
| `service_worker_scope` | the folder of the file | Scope the service worker is registered with. Leave it out unless the file is served with `Service-Worker-Allowed` for a wider scope. |

```ts
init({ key: "idu_web_...", page_views: "auto", debug: true });
```

### `track(name, properties?)`

Records one event. `name` has from 1 to 200 characters, no control characters, and never starts with `idunio.`, which only Idunio uses. `properties` is an object; leave it out when there is none. An event outside the limits never enters the queue and is reported as `invalid_event`.

```ts
track("Product Viewed", { sku: "A1", price: 19.9, currency: "USD" });
```

### `page(properties?)`

Records the event `page_viewed` with the address, path, referrer and title of the page in its context. Call it on every page load and, in a single-page app, on every route change, or use `page_views: "auto"`.

```ts
page();
page({ section: "catalog" });
```

### `identify(identifiers, options?)`

Says who the person is. `identifiers` maps identifier types of the tenant to values: from 1 to 20 types matching `^[a-z][a-z0-9_]{0,63}$`, each value a text or a number of at most 512 characters. Options: `signatures` maps a type to the signature the backend of the site made for that value, as the hex text or as `{ value, exp }` with `exp` in Unix seconds; `properties` is an object sent with the identification.

- Identify with another value for the same type resets first: a new anonymous id is made and the second person is never tied to the first.
- A new identifier type is added to the known ones without a reset.
- The same value again is not a change: no reset and no new request.
- The signature of the backend travels with the identification and with every later event, in the top-level field signatures.

The signature is required by default for every identifier other than the anonymous one; the formula is in [concepts](https://api.idunio.com/reference/concepts.md), and the secret never reaches the page.

```ts
identify(
  { email: "ana@example.com" },
  { signatures: { email: { value: SIGNATURE_FROM_YOUR_SERVER, exp: EXPIRY_FROM_YOUR_SERVER } } },
);
```

### `reset()`

Forgets the known identifiers, creates a new anonymous id; queued items keep the identifiers they were created with. Call it when the person signs out.

### `flush()`

Sends everything queued now, without waiting for the timer. Answers a promise that resolves when the attempt ends; it never rejects.

```ts
await flush();
```

### `tracking.set(status)` and `tracking.get()`

`tracking.set` takes `granted`, `denied`; `tracking.get` answers `granted`, `denied`, `pending`.

- `pending`: nothing is created, stored or sent, not even the settings request; calls made while pending are discarded, and only calls made after tracking.set('granted') are recorded.
- `denied`: deletes the queue and the anonymous id; later calls create nothing.
- `granted` starts recording again, with a new anonymous id after a `denied`.

```ts
init({ key: "idu_web_...", tracking: "pending" });
banner.onAccept(() => tracking.set("granted"));
banner.onReject(() => tracking.set("denied"));
```

### `consent.set(channel, status)` and `consent.get(channel)`

Records whether the person accepts messages on one channel. Channels: `push_web`, `push_mobile`, `email`, `sms`, `whatsapp`, `in_app`. Status: `granted`, `denied`. `consent.get` answers the last status set on this browser, or `unset`. Setting the same status again sends nothing. Consent never changes `tracking`.

```ts
consent.set("push_web", "granted");
```

### `on(event, callback)` and `off(event, callback)`

`on("error", callback)` receives `{ code, field?, reason?, origin?, request_id?, message? }` for every problem the SDK finds; the codes are under Errors. `on("ready", callback)` runs once the script tag file has loaded. `off` removes a callback given to `on`. A callback that throws never stops the SDK.

```ts
on("error", (error) => console.warn("idunio", error.code, error.field ?? ""));
```

### `debug(enabled)`

Turns the console messages of `debug` on or off after `init`.

### `inspect()`

Answers the state of the SDK on this browser, for checks and support:

| Key | Value |
| --- | --- |
| `tracking` | `granted`, `denied` or `pending` |
| `anonymous_id` | the anonymous id of this browser, or `null` before it exists |
| `known_identifiers` | the identifiers given to `identify` since the last `reset` |
| `queue_items` | items waiting to be sent |
| `dropped_events` | items dropped because the queue was full or too old |
| `settings_version` | version of the settings the SDK follows, or `null` before the first answer |
| `push_subscription_id` | the web push subscription of this browser, or `null` |

### Web push: `@idunio/web/push`, or `idunio.push` of the script tag

#### `push.isSupported()` and `push.permission()`

`isSupported` is true when web push can work on this browser now. `permission` answers one of:

| Permission | Meaning |
| --- | --- |
| `default` | The person has not answered yet; `canAsk` may say yes and `subscribe` asks the browser. |
| `granted` | Notifications are allowed; `subscribe` subscribes without asking again. |
| `denied` | The person blocked them; the page cannot ask again and `subscribe` answers `push_permission_denied`. |
| `unsupported` | The browser has no service worker, `PushManager` or `Notification`. |
| `requires_install` | iPhone or iPad in a browser tab: the site must be added to the home screen first. |

#### `push.canAsk(options?)`

True only when it is a good moment to ask: tracking is granted, web push is on for the tenant, the permission is `default`, the page views and the seconds reached `ask_after` (page_views counts every page_viewed recorded on this device, kept in the storage of the SDK across page loads, reset() and identify, like the history of the soft prompt; seconds counts from init in the current page load), the soft prompt was answered fewer than `max_prompts` times on this browser, and the last refusal of the soft prompt is older than `wait_days`. Defaults: `{ ask_after: { page_views: 2, seconds: 20 }, wait_days: 7, max_prompts: 3 }`.

#### `push.showPrompt(texts)` and `push.declinedSoftPrompt()`

Shows a dialog of the SDK with the texts of the site, before the box of the browser. It shows nothing, and reports `push_permission_denied`, when the person blocked notifications, and nothing, reporting `push_permission_pending`, while the browser is still asking. The SDK has no text of its own: `title`, `body`, `allow_label` and `later_label` are all required, and a missing one is refused as `invalid_option`. The allow button calls `subscribe`; the other button records the refusal. Call `declinedSoftPrompt()` when the site shows a prompt of its own and the person refuses it. `canAsk()` answers false until the SDK has started, a moment after `init`, so ask it later, for example once the seconds of `ask_after` have passed, as below. The soft prompt needs no click; only `subscribe` does, and the allow button is that click.

```ts
import { canAsk, showPrompt } from "@idunio/web/push";

setTimeout(() => {
  if (canAsk()) {
    showPrompt({
      title: "Get order updates?",
      body: "We can tell you when your order ships.",
      allow_label: "Yes, tell me",
      later_label: "Not now",
    });
  }
}, 20_000);
```

#### `push.subscribe()` and `push.unsubscribe()`

`subscribe` works only inside a click or a key press: it asks the browser when the permission is `default`, registers the service worker and waits until it is active (at most 10000 ms, then `push_subscribe_failed` with `service_worker_timeout`), subscribes with the public key of the tenant and registers the browser, all from that one click. While the browser asks, every other call of the SDK goes on, and a second `subscribe` asks nothing more: it waits for the same answer. `unsubscribe` cancels the subscription of this browser and tells Idunio. Problems are reported to `on("error")`: `push_requires_install`, `push_unsupported`, `push_not_enabled`, `push_requires_gesture`, `push_permission_denied`, and `push_subscribe_failed` when the browser could not be subscribed after the permission was granted.

```ts
import { subscribe } from "@idunio/web/push";

allowButton.addEventListener("click", () => subscribe());
```

#### `push.state()`

Answers `{ permission, is_subscribed, subscription_id, is_asking }` of this browser. `is_asking` is `true` while the permission prompt of the browser is open and not answered yet: the person may have closed its bubble without answering, so a page can say so instead of offering the same question again.

### React: `@idunio/web/react`

- `IdunioProvider({ options, children })` calls `init(options)` once, in the browser only.
- `useIdunio()` answers the same functions as the main import.
- `usePageViews(routeKey)` calls `page()` each time `routeKey` changes; pass the path plus the query of the router.

### Command: `idunio-web copy-sw <folder> [--name idunio-sw.js]`

Copies the service worker of the installed package into a folder the site serves, such as `public`. Run it in `postinstall` or in the build, so the copy is never older than the package.

```json
{ "scripts": { "postinstall": "idunio-web copy-sw public" } }
```

## Web push, step by step

1. **Turn the channel on** for the tenant with [push_web_channel.enable](https://api.idunio.com/reference/push_web_channel/push_web_channel.enable.md) and wait until [push_web_channel.get](https://api.idunio.com/reference/push_web_channel/push_web_channel.get.md) shows `vapid_state` `ready`.
2. **Serve the service worker from the origin of the site.** A service worker only works from the origin of the page, never from another host or a CDN of another origin. With npm, `npx idunio-web copy-sw public` copies it; with the script tag, take `dist/idunio-sw.js` of the same version from `npm pack @idunio/web@<version>`. It does not have to be at the root: pass its address as `service_worker_path` when it is not `/idunio-sw.js`. Serve it with `Content-Type: application/javascript` and `Cache-Control: no-cache` so a new version reaches people. Its scope is its folder; a wider scope needs the header `Service-Worker-Allowed` and `service_worker_scope`, and web push works with a narrow scope too.
3. **Make the site installable for iPhone and iPad.** iOS and iPadOS allow web push only to a site added to the home screen, and Safari adds it as an app only when the page links a web app manifest with `display` `standalone`: the manifest is required, and without it `push.permission()` stays `requires_install` even on the home screen. Serve it from the origin of the site with `Content-Type: application/manifest+json`, link it and an `apple-touch-icon` in the `<head>` of every page, then the person opens the site from the home screen and is asked there. The minimal manifest:

```json
{
  "name": "My shop",
  "short_name": "My shop",
  "start_url": "/",
  "display": "standalone",
  "icons": [{ "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" }]
}
```

```html
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="apple-touch-icon" href="/icon-192.png" />
```

4. **Ask at a good moment.** `canAsk()` says when, `showPrompt(texts)` shows the texts of the site first, and its allow button calls `subscribe()`, which asks the browser. On iPhone and iPad the site must be added to the home screen first.
5. **Check it.** [push_web_messages.send_test](https://api.idunio.com/reference/push_web_messages/push_web_messages.send_test.md) sends a test to one browser and [push_web_subscriptions.list](https://api.idunio.com/reference/push_web_subscriptions/push_web_subscriptions.list.md) lists the browsers of a profile.

The service worker shows each message, records `displayed`, `clicked` and `dismissed` with the token of the message and nothing else about the person, and sends each one at once, retried from its own queue. A click that opens a page adds `idu_click=<token>` to the address of the destination; a click that only focuses an open tab is counted by the service worker alone. The SDK in the page removes `idu_click` from the address bar and records the click once. It remembers the last 200 sends it showed, so a repeated send is marked `is_duplicate`.

## Queue and delivery

- **Queue.** Every call is stored in IndexedDB on the device before it is sent, so it survives a reload or a restart. At most 5000 items and 5 MiB of JSON; the oldest items leave first, and items older than 7 days are dropped. Every dropped item is counted in `context.library.dropped_events` of the items created afterwards.
- **When it sends.** At 20 queued items, every 5 seconds while items wait, on `flush()` and when the page is hidden.
- **Batches.** At most 1000 items and 1 MiB of raw JSON per request; a batch closes before the item that would pass either limit. Each kind of item has its own route; one send goes through them in this order: `identifications`, `channel_consents`, `push_permission_steps`, `push_web_subscriptions`, `push_web_unsubscriptions`, `service_workers`, `message_interactions`, `events`.
- **Compression.** A body of 1 KiB or more goes with `Content-Encoding: gzip`; smaller bodies, and every body on a browser without `CompressionStream`, go raw. The limits count the raw JSON.
- **Leaving the page.** When the page is hidden the SDK sends at most 60 KiB raw, with `keepalive`; the rest stays queued for the next visit.
- **Retries.** The statuses 408, 425, 429, 500, 502, 503, 504 and every network failure are retried after a random wait between 0 and the smaller of 300000 ms and 1000 ms × 2^n, where n is the number of failures in a row (back to 0 after a 202). The wait is never shorter than `Retry-After`, in seconds or as an HTTP date. A 400 drops the batch, a 413 splits it, and a 401, or a 403 for the origin, stops sending (see Errors).
- **Copies.** Each item gets its `message_id`, a UUIDv7, when the function is called, never when a send is tried, so a retry or a second tab sends a copy with the same id.
- **Tabs.** Two tabs share one queue and only one request leaves, because the tab holding the lock sends for both. Without Web Locks two tabs can both send the same items, and the message_id is what makes them copies.
- **Settings.** The SDK asks [sdk_settings.get](https://api.idunio.com/reference/sdk_settings/sdk_settings.get.md) once per page load and keeps the last answer: when the route fails it goes on with it, so sending events never depends on it.

## Errors

No function of the SDK throws. Every problem goes to the callbacks of `on("error")` with a `code`:

| Code | Fields | When | What to do |
| --- | --- | --- | --- |
| `invalid_event` | `field`, `reason` | `track` or `page` got a name or properties outside the limits, or the whole event passed a limit of size, depth or keys. `field` is `name`, `properties` or `context`; `reason` says which rule. The event never enters the queue. | Fix the call; the limits are below. |
| `invalid_identifier` | `field`, `reason` | `identify` got no identifier, too many, a type outside `^[a-z][a-z0-9_]{0,63}$`, or an empty or too long value. `field` is `identifiers` or `identifiers.<type>`. Nothing is stored or sent. | Send each identifier type that exists in the tenant, with a text or number value. |
| `invalid_option` | `field` | `init` got an option it does not know or a value it does not take, or `push.showPrompt` got a missing or empty text. `field` names it. | Use only the options and texts of this page; an environment is chosen with `endpoint`, never with an option of its own. |
| `invalid_consent` | `field`, `reason` | `consent.set` got a channel or a status it does not know. `field` is `channel` or `status`. | Use one of the channels and `granted` or `denied`. |
| `invalid_key` | - | The ingestion host answered 401: the key is wrong, revoked or from another environment. Sending stops and the queue is kept; only the next `init`, on the next page load, tries again. | Check that the key was created in the environment of the endpoint in use, or pass the matching endpoint. |
| `origin_not_allowed` | `origin` | The ingestion host answered 403 because the key does not allow the origin of the page; `origin` names it. Sending stops and the queue is kept. | Add the origin to `allowed_origins` of the key with `keys.update`. |
| `batch_rejected` | `request_id` | The ingestion host refused a batch with 400. The batch is dropped and the queue goes on; `request_id` is the id of that answer. | Report it with `support.report` and the `request_id`. |
| `event_too_large` | - | One item alone was answered 413; it is dropped and the next items go on. | Send fewer or smaller properties. |
| `push_requires_gesture` | - | `push.subscribe` was called outside a click or a key press. The browser is not asked. | Call it from the handler of a click, or let `showPrompt` call it. |
| `push_requires_install` | - | On iPhone or iPad the site is open in a browser tab; push works only after the person adds it to the home screen. | Ask the person to add the site to the home screen (a manifest with `display: standalone`), then ask again from there. |
| `push_unsupported` | - | The browser has no service worker, `PushManager` or `Notification`. | Nothing to do on this browser; `push.isSupported()` is false. |
| `push_permission_denied` | - | The person blocked notifications for the site; the browser does not let the page ask again. `subscribe` asks nothing and `showPrompt` shows nothing. | Only the person can allow them again in the settings of the browser: tell them so, and stop offering push while `push.permission()` is `denied`. |
| `push_permission_pending` | - | `showPrompt` was called while the permission prompt of the browser is still open (`push.state().is_asking`), often because the person closed its bubble without answering. No second soft prompt is shown. | Tell the person the browser is waiting for their answer, next to the address bar. |
| `push_subscribe_failed` | `reason`, `message` | The permission is granted but this browser could not be subscribed. `reason` says where: `service_worker_failed` (the service worker file could not be registered or its installation failed), `service_worker_timeout` (it did not become active in time) or `push_service_failed` (the browser or its push service refused the subscription); `message` is the text of the browser. | Check that the service worker is served from the origin of the page (`npx idunio-web copy-sw public`), then call `subscribe` again from a click; the next page load tries again by itself. |
| `push_not_enabled` | - | Web push is off for the tenant, or its key pair is not ready yet: the settings have no public VAPID key. | Turn it on with `push_web_channel.enable` and wait for `vapid_state` `ready`. |

Reasons of `invalid_event`: `required`, `too_short`, `too_long`, `control_characters`, `reserved_prefix`, `invalid_format`, `too_many`, `too_large`, `too_deep`, `invalid_timestamp`. Reasons of `invalid_identifier`: `required`, `too_long`, `too_many`, `invalid_format`. Reasons of `push_subscribe_failed`: `service_worker_failed`, `service_worker_timeout`, `push_service_failed`.

### Debug messages

With `debug: true` the SDK writes these to the console:

- `Idunio: the key was not accepted by {endpoint} (INVALID_API_KEY). A key works in one environment only: check that this key was created in the environment of this endpoint, or pass the matching endpoint to init.`
- `Idunio: IndexedDB is not available, so events are kept in memory only and are lost when the page closes.`
- `Idunio: init() was called outside a browser and did nothing.`
- `Idunio: the origin {origin} is not allowed by this key. Add this origin to the allowed origins of the key, or use a key that allows it.`
- `Idunio: the browser answered {permission} to the permission of notifications.`
- `Idunio: asking the browser for the permission of notifications.`
- `Idunio: web push could not subscribe this browser ({reason}: {message}).`
- `Idunio: this browser is subscribed to web push; its address goes to Idunio with the next send.`
- `Idunio: web push could not cancel the subscription of this browser ({message}).`
- `Idunio: a robot was detected, so nothing is created or sent.`

## Limits

The SDK checks the same limits as the server before an item enters the queue:

| Limit | Value |
| --- | --- |
| Name of an event | 1 to 200 characters, no control characters, never starting with `idunio.` |
| Identifiers | 1 to 20 per call, types matching `^[a-z][a-z0-9_]{0,63}$`, values of at most 512 characters |
| Whole event | 64 KiB |
| Depth | 10 levels (the event is level 1, properties is level 2) |
| Keys | 500 in the whole event, counting every level |
| One text or key | 8 KiB |

## Events Idunio records

Events whose name starts with `idunio.` are made by Idunio itself, never by the site, and appear on the profile like any event: they can start journeys and fill traits and segments.

Every `idunio.message_*` event carries `channel` (push_web, push_mobile, email, sms, whatsapp, in_app), `category` (marketing, transactional), `send_id`, `subscription_id`, `origin` (journey, test, broadcast), `origin_id`, `journey_id`, `version_id`, `step_id`, `broadcast_id`, `group` (treatment, control), `language`, `browser` (chrome, edge, firefox, safari, other), `os` (macos, windows, linux, ios, ipados, android, other); the table lists only what each one adds.

| Event | Made by | Meaning | Properties |
| --- | --- | --- | --- |
| `idunio.message_requested` | the server, when it sends | A send was asked for one person; asking is not receiving | `provider` |
| `idunio.message_skipped` | the server, when it sends | A send that never went out, with the reason; final | `reason` (no_subscription, opted_out, control_group, frequency_capped, channel_disabled, cancelled) |
| `idunio.message_sent` | the server, when it sends | The service of the channel accepted the message; it does not prove the device showed it | `provider` |
| `idunio.message_failed` | the server, when it sends | The service of the channel refused the message; final | `reason` (subscription_gone, too_large, rejected, provider_auth_rejected), `http_status`, `provider` |
| `idunio.message_expired` | the server, when it sends | The message was not accepted before its time to live ended; final | `reason` (ttl_passed, rate_limited, provider_error, keys_unavailable) |
| `idunio.message_displayed` | the service worker on the device | The device showed the message | `ms_since_requested`, `is_duplicate` |
| `idunio.message_clicked` | the service worker on the device | The person opened the message or one of its buttons; is_machine marks an access that was not a person | `action_id`, `ms_since_displayed`, `via` (service_worker, landing_page, link), `is_machine`, `machine_reason` (head_request, robot_user_agent, too_fast) |
| `idunio.message_dismissed` | the service worker on the device | The person closed the message without opening it | - |
| `idunio.channel_subscribed` | a call of the SDK | A device subscribed to a channel, or renewed its subscription | `channel` (push_web, push_mobile, email, sms, whatsapp, in_app), `subscription_id`, `replaces`, `is_new_browser`, `browser` (chrome, edge, firefox, safari, other), `os` (macos, windows, linux, ios, ipados, android, other) |
| `idunio.channel_unsubscribed` | a call of the SDK | A subscription stopped, with the reason | `channel` (push_web, push_mobile, email, sms, whatsapp, in_app), `subscription_id`, `reason` (by_person, permission_revoked, subscription_gone, replaced, vapid_replaced, removed_by_member) |
| `idunio.push_prompt_shown` | a call of the SDK | The site showed its own question or the question of the browser about push | `prompt` (soft, browser), `browser` (chrome, edge, firefox, safari, other), `os` (macos, windows, linux, ios, ipados, android, other) |
| `idunio.push_prompt_answered` | a call of the SDK | The person answered a question about push | `prompt` (soft, browser), `answer` (accepted, declined, dismissed), `browser` (chrome, edge, firefox, safari, other), `os` (macos, windows, linux, ios, ipados, android, other) |
| `idunio.push_permission_changed` | a call of the SDK | The permission of the browser for push changed | `from` (default, granted, denied), `to` (default, granted, denied), `cause` (prompt, browser_settings), `browser` (chrome, edge, firefox, safari, other), `os` (macos, windows, linux, ios, ipados, android, other) |
| `idunio.service_worker_installed` | a call of the SDK | The service worker of the SDK was installed or updated on a site | `version`, `scope` |
| `idunio.identified` | a call of the SDK | The site or app said who the person is with identify | - |
| `idunio.consent_updated` | a call of the SDK | A person granted or denied one channel, from a device or from the backend of the tenant | `channel` (push_web, push_mobile, email, sms, whatsapp, in_app), `status` (granted, denied), `source` (sdk, api) |

## What works where

The SDK checks what the browser has at run time; nothing depends on a list of browser versions.

| Feature | Needs | Behaviour |
| --- | --- | --- |
| Any call | a browser window | Importing and calling init outside a browser touches nothing and does nothing; with debug it says so. |
| Stored queue | IndexedDB | Without IndexedDB the queue lives in memory, the debug says so once, and a new load starts with a new anonymous id. |
| Compression | `CompressionStream` | Without CompressionStream the SDK sends raw even above 1 KiB. |
| One sender for every tab | Web Locks | Without Web Locks two tabs can both send the same items, and the message_id is what makes them copies. |
| Web push | service worker, `PushManager` and `Notification` | Without service worker, PushManager or Notification the permission is unsupported and subscribe is refused. |
| Web push on iPhone and iPad | the site added to the home screen | On iPhone and iPad push needs the site installed on the home screen; in a normal Safari tab the permission is requires_install and subscribe is refused. |
| Visits of robots | - | With navigator.webdriver true the SDK creates no anonymous id, stores nothing and sends nothing, not even the settings request. A known robot user agent does the same as webdriver. |

Browsers are reported as `chrome`, `edge`, `firefox`, `safari`, `other` and systems as `macos`, `windows`, `linux`, `ios`, `ipados`, `android`, `other`.

## Behaviour proven by the contract cases

Every SDK runs the same conformance cases with a fake clock and a scripted server, and the server runs them against its real routes. Each line is one case, with its name.

### Starting and environments

- Importing and calling init outside a browser touches nothing and does nothing; with debug it says so. (`import-has-no-side-effects`)
- Without an endpoint option the SDK talks to the production ingestion host, for the settings and for the events. (`default-endpoint-ingest`)
- The endpoint option replaces the host for staging and local; a trailing slash is ignored. (`endpoint-override`)
- With a list of endpoints, a network failure or a 5xx moves the next attempt to the next endpoint. (`endpoints-failover`)
- There is no environment flag: the same package reaches staging or production only by the endpoint option, and an environment option is refused. (`one-package-all-environments`)
- When the settings route fails the SDK keeps working with the last answer it stored; ingestion never depends on that route. (`settings-failure-uses-last-response`)

### Events and page views

- The context is filled from the environment: library, device, os, locale, time zone, page and screen; no personal data. (`context-fields`)
- One tracked event is sent as one batch with the wire format of the contract, raw because it is under 1 KiB. (`track-basic`)
- An optional field without a value is left out of the JSON, never null. (`track-without-properties`)
- Page() records the client event page_viewed with the page in the context; no properties when none are given. (`page-event`)
- The default is manual: route changes create no event. (`page-views-manual-default`)
- With page_views auto, route changes of a single-page app record page_viewed after init: pushState, replaceState and popstate, only when the path or query changes; init itself records none. (`page-views-auto-spa`)
- An invalid name never enters the queue and the error names the exact field and reason. (`invalid-name-not-queued`)
- Properties that are not an object never enter the queue. (`invalid-properties-not-queued`)
- A name with the prefix idunio. is refused before the queue; a similar name without the dot is accepted. (`reserved-name-refused`)
- Size, depth, number of keys and text length are checked before the queue with the same limits as the server. (`event-limits-refused`)
- Message_id and timestamp are created in the call; every attempt has its own sent_at. (`message-id-stable-across-retries`)
- A page opened with idu_click records the click once on load and removes only that parameter from the address bar; it is not a page view. (`landing-page-idu-click-recorded`)

### Identity

- The type of the anonymous id comes from the settings of the key; the value is a UUIDv7 created on the device. (`anonymous-type-from-settings`)
- Without anonymous_identity_type nothing is sent until an identify; the waiting items carry the known identifiers when they are sent. (`no-anonymous-type-waits-for-identify`)
- Identify sends the anonymous id with the known ones; later items carry both and earlier items keep what they were created with. (`identify-merges-anonymous`)
- A new identifier type is added to the known ones without a reset. (`identify-new-type-adds-without-reset`)
- The same value again is not a change: no reset and no new request. (`identify-same-value-keeps-anonymous`)
- Identify with another value for the same type resets first: a new anonymous id is made and the second person is never tied to the first. (`identify-different-value-resets`)
- Identifier types and values are checked before anything is stored or sent. (`identify-invalid-identifiers-refused`)
- The signature of the backend travels with the identification and with every later event, in the top-level field signatures. (`identify-signatures-attached`)
- A signature with an expiry is sent as the object the app gave, value and exp, unchanged. (`identify-signature-exp`)
- Reset forgets the known identifiers and creates a new anonymous id; items already queued keep theirs. (`reset-new-anonymous`)

### Tracking and consent

- While tracking is pending nothing is created, stored or sent, not even the settings request; only calls made after granted are recorded. (`tracking-pending-sends-nothing`)
- Denied deletes the queue and the anonymous id and later calls create nothing; granted starts again with a new anonymous id. (`tracking-denied-clears-queue-and-anonymous`)
- Consent is per channel: it goes to its own route, repeating the same status sends nothing, an unknown channel or status is refused, and tracking is not touched. (`consent-per-channel`)

### Queue and delivery

- The 20th queued item schedules a send that runs when the clock moves; 19 items wait for the timer. (`send-at-20-items`)
- A queue with items below 20 is sent every 5 seconds. (`send-every-5-seconds`)
- Flush() sends the queue without waiting for the timer or the 20 items. (`flush-sends-now`)
- A batch has at most 1000 items: 1001 queued items leave in a batch of 1000 and a batch of 1. (`batch-limit-1000`)
- A batch closes before the item that would pass 1 MiB of raw JSON; the limit counts the raw size, even when the body is compressed. (`batch-limit-1mib-raw`)
- A body of 1023 raw bytes goes raw; 1024 and 1025 go with Content-Encoding gzip. (`gzip-at-1kib`)
- Without CompressionStream the SDK sends raw even above 1 KiB. (`gzip-unsupported-sends-raw`)
- A hidden page (visibilitychange) sends a small queue raw with keepalive in one request. (`page-hide-small-queue`)
- On page hide the last flush is raw, keepalive and at most 60 KiB, even above 1 KiB; the rest stays in the queue. (`page-hide-raw-60kib`)
- A queued item survives a restart and keeps its message_id. (`queue-survives-restart`)
- At 5000 items the oldest is dropped and counted in context.library.dropped_events of the items created afterwards. (`queue-full-drops-oldest`)
- At 5 MiB of queued JSON the oldest items are dropped until the queue fits. (`queue-full-5mib`)
- An item older than 7 days is dropped when the queue is read and counted as dropped; one of exactly 7 days minus a millisecond is kept. (`queue-item-expires-after-7-days`)
- Without IndexedDB the queue lives in memory, the debug says so once, and a new load starts with a new anonymous id. (`no-indexeddb-memory-queue`)
- Two tabs share one queue and only one request leaves, because the tab holding the lock sends for both. (`multiple-tabs-one-sender`)
- Without Web Locks two tabs can both send the same items, and the message_id is what makes them copies. (`multiple-tabs-without-locks-same-message-id`)

### Answers of the server

- 408 and 425 are retried with the exponential backoff. (`retry-408-425`)
- A 429 with Retry-After waits the larger of the backoff and the header: nothing is sent one millisecond before. (`retry-429-retry-after`)
- Retry-After may be an HTTP date. (`retry-after-http-date`)
- The wait is the larger of the backoff and Retry-After, in both directions. (`retry-after-never-shortens-backoff`)
- Eleven failures in a row: the wait doubles from 1 s and stops growing at 5 minutes; the random value is the top of the jitter range. (`retry-5xx-jitter-bounds`)
- The jitter is full: the wait is random times the ceiling, so a random value of 0 retries at once. (`retry-jitter-lower-bound`)
- The count of failures goes back to zero after a 202. (`retry-backoff-resets-after-success`)
- A 400 drops the batch with an error that carries the request_id of the answer; the queue keeps working. (`status-400-drops-batch`)
- A 413 splits the batch in two halves, sent one after the other without a wait. (`status-413-splits-batch`)
- One item alone with a 413 is dropped with an error; the next item is sent normally. (`status-413-single-item-dropped`)
- A 401 INVALID_API_KEY stops sending, keeps the queue, tells the app and, in debug, says why; only the next init tries again. (`invalid-key-stops`)
- The debug message names the endpoint in use, so a staging key sent to production, or the other way, is easy to see. (`invalid-key-message-names-the-endpoint`)
- Without debug the error event is emitted and nothing is logged. (`invalid-key-without-debug-is-silent`)
- A 403 ORIGIN_NOT_ALLOWED stops sending and keeps the queue; the error carries the origin and the debug message says to add it to the key. (`origin-not-allowed-stops`)

### Robots

- With navigator.webdriver true the SDK creates no anonymous id, stores nothing and sends nothing, not even the settings request. (`robot-sends-nothing`)
- A known robot user agent does the same as webdriver. (`robot-user-agent-sends-nothing`)

### Script tag

- Every method that returns nothing is queued by the snippet before the library loads and runs in order after; methods that return a value do not exist before the load; ready is emitted after the load. (`snippet-queue-all-methods`)

### Web push

- Without service worker, PushManager or Notification the permission is unsupported and subscribe is refused. (`push-unsupported-browser`)
- On iPhone and iPad push needs the site installed on the home screen; in a normal Safari tab the permission is requires_install and subscribe is refused. (`push-requires-install-on-ios`)
- CanAsk is true only with permission default, enough page views and seconds, and outside the wait after a refusal of our prompt (7 days by default). (`push-can-ask-rules`)
- After the maximum number of prompts (3 by default) canAsk stays false, even after the wait. (`push-can-ask-max-prompts`)
- The page views canAsk counts are kept on the device across page loads, so a site whose every page is a full load reaches the default of 2; the seconds count from init in each load, and reset keeps the count, like the history of the prompt. (`push-can-ask-page-views-survive-restart`)
- The text of the soft prompt is always the customer's: without a title or a body the SDK refuses to show it. (`push-soft-prompt-without-text-refused`)
- With notifications blocked by the person, showPrompt shows no soft prompt, records no step and reports push_permission_denied, and canAsk answers false, so the page can say how to allow them again. (`push-soft-prompt-refused-while-denied`)
- While the permission prompt of the browser is open, a second showPrompt shows no soft prompt and records no step, reports push_permission_pending, and canAsk answers false; push.state() says is_asking. (`push-soft-prompt-refused-while-the-browser-asks`)
- With the soft prompt every step is recorded: ours shown and accepted, the browser box shown and accepted, the permission change, then the registration. (`push-permission-funnel`)
- Subscribe inside a click asks the browser, subscribes with userVisibleOnly and the VAPID key of the settings, and registers the address. (`push-subscribe`)
- While the permission prompt of the browser waits for the person, the rest of the SDK goes on: a track is sent, a second subscribe asks nothing more and reuses the same question, and the answer subscribes once. (`push-browser-prompt-open-holds-nothing`)
- Turned off while the permission prompt of the browser is open, the SDK does not wait for the answer to turn off, and a later allow records the answer without subscribing. (`push-turned-off-while-the-browser-asks`)
- On the first subscribe the service worker the SDK registers is still installing and the browser refuses a subscription without an active worker: the SDK waits for the worker to be active, then subscribes and registers the address, all from the one click. (`push-subscribe-waits-for-the-active-worker`)
- When the browser refuses the subscription after the permission was granted, the SDK reports push_subscribe_failed with the reason and the text of the browser, writes it to the debug log, and the state stays not subscribed. (`push-subscribe-failure-is-reported`)
- When the service worker the SDK registered fails its installation, the SDK does not subscribe and reports push_subscribe_failed with the reason service_worker_failed. (`push-service-worker-installation-fails`)
- When the service worker is still not active 10 seconds after it was registered, the SDK stops waiting, reports push_subscribe_failed with the reason service_worker_timeout, and a later activation subscribes nothing on this page. (`push-service-worker-not-active-in-time`)
- Turned off before the server answered the registration, the SDK unsubscribes the browser and unregisters the address as soon as its subscription_id arrives, so the device keeps no active subscription. (`push-unsubscribe-before-the-answer-unregisters`)
- Turned off after the browser granted the permission but before the service worker is active, the SDK never subscribes: the later activation finds nothing to do and the device keeps no subscription. (`push-turned-off-while-the-worker-installs`)
- Subscribe outside a user gesture is refused with an error; the browser is not asked and nothing is sent. (`push-subscribe-needs-a-click`)
- After denied the browser does not let the page ask again; the SDK says so with an error and does not call the browser. (`push-permission-already-denied`)
- A refusal in the browser box is recorded as declined and as a permission change; nothing is registered. (`push-permission-denied-by-person`)
- When the browser box is closed without an answer the result is dismissed and the permission does not change. (`push-prompt-dismissed`)
- A permission taken away in the browser settings is noticed on the next visit: a permission change with cause browser_settings and an unregister with reason permission_revoked. (`push-permission-revoked`)
- On every init with permission granted an equal subscription sends nothing and touches nothing. (`push-renewal-sends-nothing-when-unchanged`)
- A subscription that failed after the permission was granted is tried again on the next page load: with the permission still granted and no subscription in the browser, init subscribes and registers the address without a new click. (`push-renewal-subscribes-again-after-a-failure`)
- A browser where the soft prompt was accepted and the permission granted but no subscription was ever registered, as the first click of versions before this one left it, is subscribed by init. (`push-renewal-recovers-an-accepted-prompt-without-subscription`)
- A browser where the person turned push off keeps it off: with the permission still granted, init subscribes nothing. (`push-renewal-keeps-push-turned-off`)
- When the key of the existing subscription is not the key of the settings the SDK cancels and subscribes again without asking the person, and registers with replaces. (`push-vapid-key-changed-resubscribes`)
- Reset registers the same subscription again for the new anonymous id. (`push-reset-registers-again`)

### Service worker

- The install event records the version and the scope, once per installation, with the identifiers the page stored. (`service-worker-install-records`)
- The service worker shows the notification and records displayed, clicked and dismissed with the token of the message and nothing else about the person; a button click uses the token of that button. (`interaction-with-token`)
- A send_id among the last shown is displayed again with is_duplicate true; the tag replaces the notification still on screen. (`service-worker-duplicate-is-marked`)
- Idu_click is added to the query of the destination before the fragment, keeping what is already there. (`service-worker-appends-idu-click`)
- When the click focuses a tab that is already open only the POST counts the click and nothing is opened; when no tab matches, a window is opened with idu_click. (`service-worker-focus-counts-only-post`)


---

The same text is served at https://api.idunio.com/reference/sdk-web.md, next to the reference of every operation of Idunio: https://api.idunio.com/reference/index.md.
