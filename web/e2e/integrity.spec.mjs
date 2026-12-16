import { readFileSync } from "node:fs";
import http from "node:http";

import { expect, test } from "@playwright/test";

import { renderSnippet } from "../dist/snippet-render.mjs";

const bundle = readFileSync(new URL("../dist/idunio.min.js", import.meta.url));
const integrity = readFileSync(new URL("../dist/idunio.min.js.integrity", import.meta.url), "utf8").trim();

function serve(tampered) {
  return new Promise((resolve) => {
    const server = http.createServer((request, response) => {
      if (request.url === "/sdk/web/1.0.0/idunio.min.js") {
        response.writeHead(200, { "Content-Type": "text/javascript", "Access-Control-Allow-Origin": "*" });
        response.end(tampered ? Buffer.concat([bundle, Buffer.from(";window.tampered=true")]) : bundle);
        return;
      }
      const base = `http://127.0.0.1:${server.address().port}`;
      const snippet = renderSnippet({ version: "1.0.0", integrity, baseUrl: base });
      response.writeHead(200, { "Content-Type": "text/html" });
      response.end(`<!doctype html><html><head><script>${snippet}</script></head><body></body></html>`);
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

test("the file with the right hash loads", async ({ page }) => {
  const server = await serve(false);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await expect.poll(() => page.evaluate(() => window.idunio && window.idunio.loaded === true)).toBe(true);
  server.close();
});

test("a changed file does not load", async ({ page }) => {
  const server = await serve(true);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.idunio.loaded === true || window.tampered === true)).toBe(false);
  server.close();
});
