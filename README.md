# Word Projector

Church projection software to display Bible, Songs, or Slide shows on one or more screens. A vibecode rewrite of [SoftProjector](http://softprojector.org) using Go/React for macOS, Windows and Linux.

<p align="center">
  <img src="docs/screenshot.png" alt="Word Projector screenshot" width="800">
</p>

## Install

Download the latest release for your system and unpack it. The links always give the newest version; older ones are on [Releases](../../releases), where the files carry the version in their name (`WordProjector-<version>-macos-arm64.zip`).

| System | Download |
|---|---|
| macOS (Apple Silicon) | [`WordProjector-macos-arm64.zip`](https://github.com/frifox/wordprojector/releases/latest/download/WordProjector-macos-arm64.zip) |
| macOS (Intel) | [`WordProjector-macos-x64.zip`](https://github.com/frifox/wordprojector/releases/latest/download/WordProjector-macos-x64.zip) |
| Windows (arm64) | [`WordProjector-windows-arm64.zip`](https://github.com/frifox/wordprojector/releases/latest/download/WordProjector-windows-arm64.zip) |
| Windows (x64) | [`WordProjector-windows-x64.zip`](https://github.com/frifox/wordprojector/releases/latest/download/WordProjector-windows-x64.zip) |
| Linux (arm64) | [`WordProjector-linux-arm64.tar.gz`](https://github.com/frifox/wordprojector/releases/latest/download/WordProjector-linux-arm64.tar.gz) |
| Linux (x64) | [`WordProjector-linux-x64.tar.gz`](https://github.com/frifox/wordprojector/releases/latest/download/WordProjector-linux-x64.tar.gz) |

No installation is necessary - Word Projector can run as-is from any location. However, for convenience, on first launch you will be presented with an option to install it.

## Data

You can download Bibles and Songbooks from **Edit → Books → Import from Cloud** or import your own files directly.

Database, downloaded books and the log live here:

* macOS: `~/Library/Application Support/WordProjector`
* Windows: `%APPDATA%\WordProjector`
* Linux: `~/.local/share/WordProjector`

Use another folder with `--data <folder>`, or put `wordprojector.sqlite` next to the
program for a portable copy.

## Using it

* One screen: the presentation covers it when something is shown. With more
  screens, each can show its own projector window.
* A theme's background (**Edit → Themes → Background**) and the slides of a slide show can be video files as well as pictures. They play over
  and over, without sound. The window plays what the computer can play, so the formats depend on the system (Windows plays most,
  Matroska `.mkv` files with H.264 video included); a video that cannot be played is not added, and you are told.
* Any browser can be a display or a remote: turn on **Settings → Remote → Enable Public Access** and open `http://<computer>:<port>/`.
* Run without windows, as a web server only:
  `WordProjector --headless --listen 0.0.0.0:8777`.

## Build from source

You need Go 1.26+ and Node 22+. Linux also needs
`libgtk-3-dev libwebkit2gtk-4.1-dev`; macOS needs the Xcode command line tools.

```bash
make all      # build for all OS, dist/<system>-<architecture>
make macos    # build for specific OS
make install  # macOS: build, bundle, and install app into /Applications
make test
make dev      # run API on :8777, Vite on :5173
```