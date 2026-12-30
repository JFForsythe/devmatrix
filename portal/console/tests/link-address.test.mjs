// A link may preselect a panel only while nothing is paired.
// Run from portal/console after `npm ci`: node --test tests/link-address.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(mkdtempSync(path.join(tmpdir(), "dmx-link-")), "transport.mjs");
const built = spawnSync(path.join(root, "node_modules/.bin/esbuild"), [path.join(root, "src/transport.ts"), "--bundle", "--format=esm",
  "--platform=neutral", '--define:import.meta.env.MODE="hosted"', `--outfile=${out}`, "--log-level=error"], { encoding: "utf8" });
assert.equal(built.status, 0, built.stderr);

const PANEL = "http://192.168.1.77";
const TOKEN = "token-of-the-paired-panel";

async function open(search, paired = true) {
  const store = new Map(paired ? [["dmx_token", TOKEN], ["dmx_device_address", PANEL], ["dmx_device_serial", "DMX-0042"]] : []);
  const calls = [];
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k) };
  globalThis.window = { location: { search, hash: "", pathname: "/" }, history: { replaceState() {} }, setTimeout, clearTimeout };
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), authorization: new Headers(init.headers).get("authorization") || "" });
    return new Response(JSON.stringify({ device: "DMX-0042" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const { ConsoleTransport } = await import(pathToFileURL(out).href + "?n=" + Math.random());
  const transport = new ConsoleTransport();
  try { await transport.info(); } catch {}
  return { calls, store, transport };
}

test("a link naming another address leaves an existing pairing as it is", async () => {
  const { calls, store } = await open("?device=" + encodeURIComponent("https://other.example"));
  assert.deepEqual(calls.filter((c) => !c.url.startsWith(PANEL)), [], "a request left for an address that is not the paired panel");
  assert.equal(store.get("dmx_device_address"), PANEL);
  assert.equal(store.get("dmx_token"), TOKEN);
});

test("a link still preselects a panel while nothing is paired, and the paired panel's own link still works", async () => {
  const fresh = await open("?device=192.168.1.90", false);
  assert.equal(fresh.store.get("dmx_device_address"), "http://192.168.1.90");
  assert.ok(fresh.calls.every((c) => !c.authorization.includes(TOKEN)));
  const same = await open("?device=" + encodeURIComponent(PANEL));
  assert.ok(same.calls.some((c) => c.url.startsWith(PANEL) && c.authorization.includes(TOKEN)));
});
