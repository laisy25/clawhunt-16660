# Third-party notices

TIDEMARK is an original engineering sample. No third-party game code, art,
audio, fonts, maps, or datasets are included in this repository.

## Runtime dependencies

| Component | Version | License | Use |
| --- | --- | --- | --- |
| Node.js | >= 20 (tested 24.14.0) | MIT | JavaScript runtime; not redistributed |
| `ws` | 8.23.4 (pinned in package.json) | MIT | WebSocket server for the authoritative Node process; installed with `npm ci` |

## Test / developer tools

| Component | Version | License | Use |
| --- | --- | --- | --- |
| Google Chrome / Chromium | local installation | Optional browser test tool | Headless multi-page smoke test; not redistributed |
| Git | local installation | GPL-2.0 (development only) | Version history; not linked or redistributed |

## Notes

* `ws` is installed from the npm registry as a declared dependency. Its license
  text is included in its npm package and is also available at
  <https://github.com/websockets/ws/blob/master/LICENSE>.
* Node.js is the runtime environment. The project does not ship a Node binary.
* System fonts are referenced by CSS/canvas font-family names only; no font
  files are distributed.
* All SVG artwork, canvas drawings, synthesized WebAudio tones, map data,
  documentation, and test fixtures in this repository were created for this
  sample. They are dedicated to the public domain under CC0 1.0 as described in
  `CONTENT-LICENSE.md`, except source files licensed under MIT in `LICENSE`.
