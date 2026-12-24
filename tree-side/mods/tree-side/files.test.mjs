import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerHooks } from "node:module";

// "herdr" only exists inside the app.
registerHooks({ resolve: (name, context, next) => name === "herdr"
  ? { url: "data:text/javascript,export const exec = () => {}", shortCircuit: true } : next(name, context) });
const { LIST, parseListing, editorArgv } = await import("./files.js");

test("lists several folders in one run, odd names and missing ones too", () => {
  const dir = mkdtempSync(join(tmpdir(), "tree-side-"));
  mkdirSync(join(dir, "sub"));
  mkdirSync(join(dir, ".git"));
  writeFileSync(join(dir, "a\nb"), "");
  writeFileSync(join(dir, ".hid"), "");
  writeFileSync(join(dir, "sub", "..data"), ""); // the last glob: the run still succeeds
  const found = parseListing(execFileSync("sh", ["-c", LIST, "x", dir, join(dir, "gone"), join(dir, "sub")]).toString());
  rmSync(dir, { recursive: true });
  assert.deepEqual(found.get(dir).entries.sort((a, b) => a.name.localeCompare(b.name)),
    [{ name: ".hid", dir: false }, { name: "a\nb", dir: false }, { name: "sub", dir: true }]);
  assert.equal(found.get(join(dir, "gone")).missing, true);
  assert.deepEqual(found.get(join(dir, "sub")).entries, [{ name: "..data", dir: false }]);
});

test("the editor gets the path as its own argument", () => {
  const run = (env) => execFileSync(editorArgv("a b;c")[0], editorArgv("a b;c").slice(1), { env: { PATH: process.env.PATH, ...env } }).toString();
  assert.equal(run({ EDITOR: "echo -n" }), "a b;c");
  assert.equal(run({ VISUAL: "echo", EDITOR: "false" }), "a b;c\n");
  assert.equal(editorArgv("/f", "hx")[2], 'exec hx "$1"');
});
