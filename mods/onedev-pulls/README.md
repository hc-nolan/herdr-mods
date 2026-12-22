# onedev-pulls

Pull requests from OneDev and GitHub in one tab. Open it from the command
palette: "Pull requests".

- OneDev: reads `server-url` and `access-token` from `~/.config/tod/config`,
  the file the `tod` CLI uses.
- GitHub: uses the `gh` CLI, so run `gh auth login` first.

Props: `api`, `web`, `configPath`, and `sources` (for example `["github"]`).
