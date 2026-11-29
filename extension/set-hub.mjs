// Add the HUB BRO cabinet address to the Chrome extension (three places: manifest.json host_permissions, content_scripts
// for hub.js, HUB_URLS in background.js). Running it again duplicates nothing. See docs/EXTENSION.md, section 4.
//
//   node extension/set-hub.mjs https://client.tailnet.ts.net [extension-folder]
//
// Run it on a COPY of the extension (give the folder as the second argument), not in the code folder: otherwise git
// sees changed files and `git pull` refuses to update.
//
// Default folder: the one this script is in. deploy.sh runs it on one client's copy of the extension.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [raw, dirArg] = process.argv.slice(2);
if (!raw || !/^https?:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(raw)) {
  console.error("need the cabinet address: https://<computer-name>.<tailnet>.ts.net");
  process.exit(2);
}
const pattern = `${raw.replace(/\/+$/, "")}/*`;
const dir = dirArg ?? dirname(fileURLToPath(import.meta.url));

const manifestPath = join(dir, "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const hubScript = (manifest.content_scripts ?? []).find((c) => (c.js ?? []).includes("hub.js"));
if (!hubScript) throw new Error("manifest.json has no content_scripts entry with hub.js");
// The address is already there: leave the file alone (otherwise git sees it as changed and `git pull` fails).
if (!(manifest.host_permissions ?? []).includes(pattern) || !(hubScript.matches ?? []).includes(pattern)) {
  const addTo = (list) => (list.includes(pattern) ? list : [...list, pattern]);
  manifest.host_permissions = addTo(manifest.host_permissions ?? []);
  hubScript.matches = addTo(hubScript.matches ?? []);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
}

const bgPath = join(dir, "background.js");
const bg = readFileSync(bgPath, "utf8");
const m = bg.match(/const HUB_URLS = \[([^\]]*)\];/);
if (!m) throw new Error("background.js has no line const HUB_URLS = [...]");
if (!m[1].includes(`"${pattern}"`)) {
  const items = m[1].trim() ? `${m[1].trim()}, "${pattern}"` : `"${pattern}"`;
  writeFileSync(bgPath, bg.replace(m[0], `const HUB_URLS = [${items}];`));
}
console.log(`extension (${dir}): address ${pattern} added`);
