// Peeks at any terminal named "unlock" (opened by request-unlock) as soon as it
// appears, so the passphrase prompt comes to you. Draws nothing.
import { View, div } from "gpui-kit";
import { checking, run, terminals } from "herdr";

export default class UnlockPeek extends View {
  init(_props, cx) {
    const seen = new Set();
    cx.timer.every(500, () => {
      if (checking()) return;
      for (const t of terminals()) {
        if (t.name !== "unlock" || seen.has(t.address)) continue;
        seen.add(t.address);
        run("terminal.peek", { terminal: t.address });
      }
    });
  }

  render() {
    return div();
  }
}
