// What each Tasks tab is showing, so it survives the mod being rebuilt and
// differs from tab to tab. Every copy of the mod shares one store, so each save
// reads it again and changes only its own entry.

const KEY = "views";
/** Closed tabs are never reported, so the oldest entries are dropped past this. */
const MAX_ENTRIES = 100;

function read(storage) {
  try {
    const all = JSON.parse(storage.getItem(KEY));
    return { tabs: all?.tabs ?? {}, spaces: all?.spaces ?? {} };
  } catch {
    return { tabs: {}, spaces: {} };
  }
}

/** A map with `id` moved to the newest end, trimmed to the newest entries. */
function put(map, id, view) {
  const { [id]: _old, ...rest } = map;
  return Object.fromEntries([...Object.entries(rest), [id, view]].slice(-MAX_ENTRIES));
}

/** This tab's view, or for a new tab the one last changed in its space. */
export function loadView(storage, { tab, space }) {
  const all = read(storage);
  return all.tabs[tab] ?? all.spaces[space] ?? null;
}

export function saveView(storage, { tab, space }, view) {
  const all = read(storage);
  if (tab) all.tabs = put(all.tabs, tab, view);
  if (space) all.spaces = put(all.spaces, space, view);
  storage.setItem(KEY, JSON.stringify(all));
}
