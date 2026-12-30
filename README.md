# Svara

A desktop app that dubs video into other languages, on your own computer. It finds who speaks when, writes down every line, translates it, speaks it with a new voice and mixes that with the original music and effects. The original video is never changed.

An optional server adds team sign-in and project sharing.

| Folder | What it is |
|---|---|
| `ui/` | The interface |
| `desktop/` | The app and its speech engine (Tauri 2, Rust) |
| `packs/` | [Language packs](packs), one file per language, downloaded by the app |
| `server/` | Sign-in, organizations and sharing (Rust, PostgreSQL) |
| `deploy/` | Docker setup with automatic https |
| `installer/` | Scripts that build an installer for Windows, macOS or Linux |
| `builds/` | [Ready-made installers](builds) for Windows, macOS and Linux |
| `docs/` | [Server setup](docs/server-setup.md), [certificates](docs/certificates.md) |

## Languages

The app starts empty. It downloads the speech tools once (about 0.8 GB), and each language when you first use it (0.1 to 0.6 GB). After that it works offline.

| | Languages |
|---|---|
| Understands, translates and speaks | English, Hindi, Telugu, Tamil, Bengali, Marathi, Gujarati, Spanish, French, German, Japanese, Korean, Arabic |
| Understands and speaks, but you add the translation | Kannada, Malayalam |
| Understands only | Punjabi |

## Limits

- Voices are ready-made. The app suggests one close in pitch to each speaker, but it does not copy the original person's voice.
- Speech recognition and translation make mistakes. Check every line before you publish.
- Emotion, singing and lip movement are not reproduced.
- Everything runs on the processor. On a slower computer, finding the dialogue takes about as long as the video itself, and speech recognition needs about 3 GB of free memory.
- Subtitles inside the original video are not carried over to an export.

## Licenses of the parts it downloads

Before using dubbed video commercially, check these:

| Part | License |
|---|---|
| Translation (VoxNexus MT) | Free for personal, academic and non-commercial use. A business with yearly revenue up to 1 million US dollars must register with VoxNexus first; a larger one needs a paid license. The app shows these terms before the download. |
| Voices: Supertonic | OpenRAIL-M, which forbids some harmful uses |
| Voices: Google and Venkatesh | CC BY-SA 4.0 and CC BY 4.0, which ask for credit |
| Speech recognition, speaker detection, separation | MIT and Apache 2.0 |
| FFmpeg, eSpeak NG | GPL 3.0, downloaded separately and not part of the installer |

## Run it

```sh
cd desktop && npm install && npm run ui && npm run dev
```

The app works without a server. To try team features on your own computer, with a pretend sign-in provider and an empty database on a throwaway PostgreSQL (this resets the password of its `svara_app` user):

```sh
cd server && cargo build
DATABASE_ADMIN_URL=postgres://postgres:PASSWORD@localhost/svara_demo node tests/e2e.mjs --demo
# choose who signs in next:
curl "http://127.0.0.1:9101/person?sub=u1&email=ana@acme.test&name=Ana"
```

Then sign in with server `http://127.0.0.1:8099` and organization `acme`.

## Build an installer

Run the script for the system you are on. Each one checks for the build tools, offers to install what's missing, bundles the code and puts one installer in `installer/output`.

| System | Run | You get |
|---|---|---|
| Windows 10 or 11 | Double-click `installer\build-windows.bat` | A setup `.exe` |
| macOS 11 or newer | `bash installer/build-macos.sh` | A `.dmg` for Apple silicon and Intel |
| Linux | `bash installer/build-linux.sh` | `.deb`, `.rpm` or AppImage, to suit your system |

An installer has to be built on the system it is for. To get all three without owning all three, run the **Installer scripts** workflow in the Actions tab. These installers aren't signed; see [certificates](docs/certificates.md) for signed releases.

## Test it

```sh
cd server && cargo test && DATABASE_ADMIN_URL=<empty database> node tests/e2e.mjs
cd desktop/src-tauri && cargo test
```

To let the app dub a sample video by itself, start it with `SVARA_CHECK_AUTO=1`, `SVARA_CHECK=tests/sample-hindi.mp4` and `SVARA_CHECK_OUT=<folder>`, plus `SVARA_DATA=<empty folder>` to keep it away from your own projects. The result is in `check.txt`. The **Installer scripts** workflow does this on Windows, macOS and Linux.

## How organizations are kept apart

1. Every table has row-level security. The server's database user can't bypass it, and the server refuses to start with one that can.
2. Every request runs in a transaction locked to the caller's organization.
3. Links between tables include the organization, so rows from two organizations can't be connected.

## Not built yet

- Two people editing at the same moment: the second save asks which version to keep. There is no live co-editing.
- Video and audio files aren't uploaded. Teammates need their own copy of the media.
- No request rate limiting. Add it at your proxy or firewall before opening the server to the internet.
- No automatic account removal (SCIM), automatic app updates, or self-service organization sign-up.
