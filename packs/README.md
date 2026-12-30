# Language packs

The app reads these files straight from this folder on GitHub, so a change here reaches people without a new version of the app.

| File | What it is |
|---|---|
| `index.json` | The list of languages |
| `core.json` | The tools every language needs, for each system |
| `<language>.json` | One language: what it can do, its voices, and the parts to download |

Each part has an address, a size, a SHA-256 checksum and a license. The app only uses a download whose checksum matches. Voices come from [this repository's releases](../../../releases/tag/voices-1); the other parts come from the projects that make them.

## Add or change a language

1. Edit the list at the top of `tools/build_packs.py`. Use only voices whose license allows sharing.
2. In the Actions tab, run **Language packs**. It converts the voices, measures their pitch, publishes them and rewrites the JSON files.

To try packs from somewhere else, start the app with `SVARA_PACKS=<web address of a folder>/`.
