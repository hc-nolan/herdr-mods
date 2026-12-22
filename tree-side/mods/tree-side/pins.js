// Pinned spaces outlive their terminals. Herdr removes a space with its last pane,
// so a pin remembers enough to list it anyway and make it again. Pure, so it can
// be tested without Herdr.
//
// A pin: { key, id, machine, folder, name, custom, color, index }. `id` is the
// space it is on now; `custom` says the name isn't just the folder's.

import { folderKey } from "./tree.js";

export function pinFor(space, folder, color, index) {
  const base = folder.replace(/\/+$/, "").split("/").pop();
  return { key: space.id, id: space.id, machine: space.machine ?? null, folder, color, index,
    name: space.name, custom: space.name !== base && space.name !== "~" };
}

// Follows each pin to its space. A closed one takes a space since made in its
// folder, else is `closed`. A machine whose layout isn't `ready` is left alone:
// its spaces are only missing, not closed.
export function syncPins(pins, spaces, ready) {
  const byId = new Map(spaces.map((s, i) => [s.id, i]));
  const claimed = new Set(pins.map((p) => p.id).filter((id) => byId.has(id)));
  const closed = [], adopted = [];
  let changed = false;
  const next = pins.map((pin) => {
    let at = byId.get(pin.id);
    let id = pin.id;
    if (at === undefined) {
      if (!ready(pin.machine)) return pin;
      at = spaces.findIndex((s) => !claimed.has(s.id) && (s.machine ?? null) === pin.machine
        && s.folder && folderKey(pin.machine, s.folder) === folderKey(pin.machine, pin.folder));
      if (at < 0) { closed.push(pin); return pin; }
      id = spaces[at].id;
      claimed.add(id);
      adopted.push({ id, color: pin.color });
    }
    // A rename is kept; a name that only follows the folder is not.
    const name = pin.custom && id === pin.id ? spaces[at].name : pin.name;
    if (id === pin.id && at === pin.index && name === pin.name) return pin;
    changed = true;
    return { ...pin, id, index: at, name };
  });
  return { pins: next, closed, adopted, changed };
}
