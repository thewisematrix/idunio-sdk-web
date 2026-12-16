import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const tag = process.argv[2] ?? "";
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const constants = readFileSync("src/constants.ts", "utf8");
const library = /LIBRARY = \{ name: "idunio-web", version: "([^"]+)" \}/.exec(constants)?.[1];
const failures = [];

const publicRepository = "https://github.com/thewisematrix/idunio-sdk-web";
if (pkg.repository?.url !== `git+${publicRepository}.git` || pkg.repository?.directory !== "web") {
  failures.push(`repository must be git+${publicRepository}.git with directory web, the public repository the release mirrors this folder into`);
}
if (pkg.homepage !== `${publicRepository}#readme`) failures.push(`homepage must be ${publicRepository}#readme`);
if (pkg.bugs?.url !== `${publicRepository}/issues`) failures.push(`bugs.url must be ${publicRepository}/issues`);
if (pkg.license !== "Apache-2.0") failures.push(`the license is ${pkg.license}, not Apache-2.0`);
if (!Array.isArray(pkg.keywords) || pkg.keywords.length === 0) failures.push("keywords are missing: npm search finds the package by them");
for (const file of ["README.md", "LICENSE"]) {
  if (!existsSync(file)) failures.push(`${file} is missing: npm shows it on the package page`);
}
if (existsSync("LICENSE") && !readFileSync("LICENSE", "utf8").includes("Apache License\n                           Version 2.0, January 2004")) {
  failures.push("LICENSE is not the text of the Apache License 2.0");
}
if (pkg.private === true) failures.push("the package is private: it must stay public on npm");
if (pkg.publishConfig?.access !== "public") failures.push("publishConfig.access must be public");
if (pkg.publishConfig?.provenance !== undefined) {
  failures.push("publishConfig.provenance must not be set: npm refuses it from a private repository, and adds it by itself from a public one");
}
if (tag !== `sdk-web-v${pkg.version}`) failures.push(`the tag ${tag} is not sdk-web-v${pkg.version}`);
if (library !== pkg.version) failures.push(`src/constants.ts says ${library}, package.json says ${pkg.version}`);

const sri = (file) => `sha384-${createHash("sha384").update(readFileSync(file)).digest("base64")}`;
const files = { "idunio.min.js": "dist/idunio.min.js", "idunio-sw.js": "dist/idunio-sw.js" };
const hashes = {};
for (const [name, file] of Object.entries(files)) {
  if (!existsSync(file) || !existsSync(`${file}.integrity`)) {
    failures.push(`${file} or its integrity file is missing: build first`);
    continue;
  }
  hashes[name] = sri(file);
  if (readFileSync(`${file}.integrity`, "utf8").trim() !== hashes[name]) failures.push(`${file}.integrity does not match the file`);
}
for (const entry of ["dist/index.js", "dist/push.js", "dist/react.js", "dist/snippet-render.mjs", "README.md"]) {
  if (!existsSync(entry)) failures.push(`${entry} is missing`);
}

const shipped = [
  /^package\.json$/,
  /^(README\.md|LICENSE)$/,
  /^bin\/(copy-sw\.mjs|copy-sw\.d\.mts|idunio-web\.mjs)$/,
  /^dist\/(index|push|react)\.js$/,
  /^dist\/chunks\/chunk-[A-Z0-9]+\.js$/,
  /^dist\/snippet-render\.mjs$/,
  /^dist\/(idunio\.min\.js|idunio-sw\.js)(\.integrity)?$/,
  /^dist\/types\/(?!browser-entry\.d\.ts$|sw\/entry\.d\.ts$)[a-z/-]+\.d\.ts$/,
];
const pack = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { encoding: "utf8" });
if (pack.status !== 0) {
  failures.push(`npm pack --dry-run failed: ${pack.stderr.trim()}`);
} else {
  const packed = JSON.parse(pack.stdout)[0].files.map((file) => file.path);
  for (const file of ["README.md", "LICENSE"]) {
    if (!packed.includes(file)) failures.push(`${file} would not ship in the package`);
  }
  for (const file of packed) {
    if (!shipped.some((pattern) => pattern.test(file))) failures.push(`${file} would ship in the package, and it is not part of it`);
  }
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log(`@idunio/web ${pkg.version}`);
console.log(
  process.env.REPOSITORY_PRIVATE === "false"
    ? "  provenance: npm adds it by itself, because the repository is public"
    : "  provenance: none, because npm gives it only to releases from a public repository",
);
for (const [name, hash] of Object.entries(hashes)) console.log(`  ${name}: ${hash}`);
