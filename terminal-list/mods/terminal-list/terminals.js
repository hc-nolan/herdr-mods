// Plain terminals, shaped like Herdr's agent entries so one list can hold both.

/** A shell at its prompt is idle; anything else in the foreground is work. */
export function terminalStatus(k) {
  if (k.status === "error") return "blocked";
  if (k.status) return k.status;
  if (!k.program?.shell) return "working";
  const pid = k.foreground?.pid;
  return pid && k.pid && pid !== k.pid ? "working" : "idle";
}

/**
 * Entries for the live terminals that have a pane and aren't in `agents`.
 * Terminals without a pane are background workers Herdr keeps hidden.
 */
export function plainTerminals(terminals, panes, spaces, agents) {
  const taken = new Set(agents.map(a => a.address));
  const panesBy = new Map(panes.filter(p => p.terminal).map(p => [p.terminal, p]));
  const tabs = new Map(spaces.flatMap(s => (s.tabs ?? []).map((tab, i) => [tab.id, { space: s, tab, i }])));
  return terminals.flatMap(k => {
    const pane = panesBy.get(k.address);
    const at = pane && tabs.get(pane.tab);
    if (!at || k.state !== "live" || taken.has(k.address)) return [];
    const status = terminalStatus(k);
    const running = status === "idle" ? null : k.foreground?.name;
    return [{
      address: k.address, pane: pane.pane, space: at.space.id, space_name: at.space.name,
      tab: pane.tab, tab_index: at.i, tab_name: at.tab.name,
      status, program: k.program, title: pane.title, focused: pane.focused,
      pinned: Boolean(k.labels?.["herdr.pinned"]), seq: 0, plain: true,
      // A name someone gave it says more than the program running in it.
      what: pane.name || (at.tab.named && at.tab.name) || running || k.program?.name || k.address,
    }];
  });
}
