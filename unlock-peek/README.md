# unlock-peek

Pops up any terminal named `unlock` as soon as it opens, so you can type a
passphrase that a script or agent is waiting for without looking for it. The mod draws nothing but has to be placed in
the layout to run: add this to the root's `children`.

```json
{ "id": "unlock-peek", "type": "block", "size": { "px": 0 }, "content": { "mod": "unlock-peek" } }
```

![unlock-peek](preview.png)
