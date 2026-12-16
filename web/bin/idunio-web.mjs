#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { copySw } from "./copy-sw.mjs";

const usage = `idunio-web copy-sw <folder> [--name idunio-sw.js]

Copies the service worker of the installed @idunio/web into <folder> (for example public/),
so the site serves it from its own origin. Run it from postinstall or from the build, so the
file never stays older than the package.`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { name: { type: "string", default: "idunio-sw.js" }, help: { type: "boolean", short: "h" } },
});

if (values.help || positionals.length === 0) {
  console.log(usage);
  process.exit(values.help ? 0 : 1);
}

const [command, folder] = positionals;
if (command !== "copy-sw" || !folder) {
  console.error(usage);
  process.exit(1);
}

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist/idunio-sw.js");
try {
  console.log(`copied ${copySw(path.resolve(folder), values.name, source)}`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
