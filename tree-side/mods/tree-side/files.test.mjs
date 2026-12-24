import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerHooks } from "node:module";

// "herdr" only exists inside the app.
registerHooks({ resolve: (name, context, next) => name === "herdr"
  ? { url: "data:text/javascript,export const exec = () => {}", shortCircuit: true } : next(name, context) });
const { LIST, STATUS, parseListing, parseStatus, editorArgv } = await import("./files.js");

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

test("git marks reach the files right in each folder, through a symlink too", () => {
  const dir = mkdtempSync(join(tmpdir(), "tree-side-"));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const git = (...args) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { env });
  mkdirSync(join(dir, "sub"));
  git("init", "-q");
  for (const name of ["changed", "gone", "sub/changed"]) writeFileSync(join(dir, name), "");
  git("add", ".");
  git("commit", "-qm", "x");
  writeFileSync(join(dir, "changed"), "1");
  writeFileSync(join(dir, "sub", "changed"), "1");
  writeFileSync(join(dir, "sub", "new file"), "");
  rmSync(join(dir, "gone"));
  symlinkSync(join(dir, "sub"), join(dir, "link"));
  const folders = [dir, join(dir, "link"), join(dir, "nowhere")];
  const found = parseStatus(execFileSync("sh", ["-c", STATUS, "x", dir, ...folders], { env, stdio: "pipe" }).toString(), folders);
  rmSync(dir, { recursive: true });
  assert.deepEqual(found.get(dir), { changed: "M", gone: "D", link: "A" });
  assert.deepEqual(found.get(join(dir, "link")), { changed: "M", "new file": "A" });
  assert.deepEqual(found.get(join(dir, "nowhere")), {});
});

test("unmerged files are conflicts, however they got there", () => {
  const codes = ["AA", "DD", "AU", "UA", "DU", "UD", "UU", "AM", "AD", " D", "??", " M"];
  const found = parseStatus(["", ...codes.map((xy, i) => `${xy} f${i}`), ""].join("\0"), ["/r"]);
  assert.equal(Object.values(found.get("/r")).join(""), "UUUUUUUAADAM");
});
