// The side panels the tab row and the rail offer buttons for.
import { layout, props, shared } from "herdr";
import { findNode } from "./sidebar.js";

export const RAIL = "panel-rail";

function findExtra(node) {
  if (node?.content?.mod === "herdr-tabs" && node.content.props?.panels) return node.content.props.panels;
  for (const child of node?.children ?? []) {
    const found = findExtra(child);
    if (found) return found;
  }
  return null;
}

// Panels beyond the built-in ones: [{ id, label, icon, width }] from the props of
// either herdr-tabs block, so a layout names them once.
export const extraPanels = (root = layout()) => props()?.panels ?? findExtra(root) ?? [];

export function panelList(root, extra) {
  const body = findNode(root, "panel-body");
  // PRs and Builds are offered only where the layout places them.
  const placed = ["pulls", "builds"].filter(id => findNode(body, id));
  const enabled = new Set([...(shared("workspace.panels") ?? ["files", "changes"]), ...extra.map(panel => panel.id), ...placed]);
  return [
    { id: "files", label: "Files", icon: "mods/files/file.svg", width: 64 },
    { id: "changes", label: "Changes", icon: "mods/changes/changes.svg", width: 86 },
    ...extra.map(panel => ({ ...panel, width: panel.width ?? 72 })),
    { id: "pulls", label: "PRs", icon: "mods/pulls/icon.svg", width: 54 },
    { id: "builds", label: "Builds", icon: "mods/builds/icon.svg", width: 70 },
  ].filter(panel => enabled.has(panel.id));
}
