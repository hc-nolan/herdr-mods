// Listing folders and opening files, on this computer or another machine. The
// listing script is adapted from Herdr's shipped files mod (Apache-2.0). See NOTICE.
import { exec } from "herdr";

const PER_FOLDER = 500;
// For each folder: "D path" then "d name" or "f name", or "M path" if it isn't
// there; every field ends in NUL, so any name gets through.
export const LIST = 'for dir; do if [ ! -d "$dir" ]; then printf "M\\0%s\\0" "$dir"; continue; fi; printf "D\\0%s\\0" "$dir"; n=0; base=${dir%/}; for p in "$base"/* "$base"/.[!.]* "$base"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); if [ "$n" -gt 500 ]; then break; fi; done; done; exit 0';

export function parseListing(stdout) {
  const fields = stdout.split("\0"), out = new Map();
  let listing = null;
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [kind, value] = [fields[i], fields[i + 1]];
    if (kind === "D" || kind === "M") {
      listing = { entries: [], missing: kind === "M", limited: false };
      out.set(value, listing);
    } else if (listing.entries.length < PER_FOLDER) listing.entries.push({ name: value, dir: kind === "d" });
    else listing.limited = true;
  }
  return out;
}

// Path -> listing, in one run.
export async function listFolders(paths, on) {
  const r = await exec("sh", ["-c", LIST, "tree-side", ...paths], { on });
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list these folders");
  return parseListing(r.stdout);
}

// The editor in a terminal, on the file's machine. "env": what $VISUAL or $EDITOR
// say there, asking the interactive shell when they aren't exported. Not a login
// shell: its startup may stop to ask for a passphrase.
export function editorArgv(path, editor = "env") {
  const script = editor === "env"
    ? 'e=${VISUAL:-$EDITOR}; [ -n "$e" ] || e=$("${SHELL:-sh}" -ic \'printf "\\n%s" "${VISUAL:-$EDITOR}"\' 2>/dev/null </dev/null | tail -n 1); exec ${e:-vi} "$1"'
    : `exec ${editor} "$1"`;
  return ["sh", "-c", script, "tree-side", path];
}
