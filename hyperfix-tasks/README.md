# hyperfix-tasks

The tasks overview of Hyperfix, a private app.

**Don't install this unless you are its author.** Hyperfix is not public, so the
mod has nothing to connect to. `just install all` leaves it out, along with
`layouts/main-tasks.json`, the personal layout that loads it.

It reads two files:

- `~/.config/hyperfix/url`: the address of your Hyperfix, such as
  `https://hyperfix.example.com`.
- `~/.config/hyperfix/mcp-token`: an API key.

```sh
just install main-tasks   # the layout and every mod it places from this repo
```
