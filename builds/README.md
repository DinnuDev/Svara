# Installers

Each version has its own folder. Current version: [v2.0.0](v2.0.0).

| System | File | How to install |
|---|---|---|
| Windows 10 or 11 | `.exe` | Double-click it. If Windows shows a blue warning, choose **More info**, then **Run anyway**. |
| macOS 11 or newer | `.dmg` | Open it and drag Svara to Applications. If macOS blocks the first start, go to System Settings, Privacy & Security, and choose **Open Anyway**. |
| Ubuntu or Debian | `.deb` | `sudo apt install ./Svara_2.0.0_amd64.deb` |

The warnings appear because these files aren't signed yet. See [certificates](../docs/certificates.md).

To check a download, compare it with `SHA256SUMS.txt` in the same folder.

Version 2 is the first one that really dubs video. Version 1 only showed how the app would look, with made-up sample data, and its projects can’t be opened in version 2.

## Add a new version

1. Raise the version in `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml` and `desktop/package.json`.
2. In the Actions tab, open **Installer scripts**, choose **Run workflow** and tick **Save the installers in the repository**.
