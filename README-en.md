<div align="center">

# Eclipse Tab

Double-click anywhere on your new tab and start writing. Paste a link, drop in an image — Eclipse Tab turns your new tab into a canvas you actually use.

[![Chrome Web Store](https://img.shields.io/badge/Chrome-Available-brightgreen?logo=googlechrome)](https://chromewebstore.google.com/detail/eclipse-tab/lcnmbgidemidmfffplkpflpdpmfdgabp)
[![Edge Add-ons](https://img.shields.io/badge/Edge-Available-blue?logo=microsoftedge)](https://microsoftedge.microsoft.com/addons/detail/eclipse-tab/omlbmhdkajhbcdhjdgjalelbbmjoekfj)
[![Firefox Add-ons](https://img.shields.io/badge/Firefox-Available-orange?logo=firefox)](https://addons.mozilla.org/zh-CN/firefox/addon/eclipse-tab/)
[![Version](https://img.shields.io/badge/version-1.3.0-blue)](public/manifest.json)
[![License](https://img.shields.io/badge/License-GPL%20v3-blue.svg)](LICENSE)

English · [简体中文](README.md)

![Eclipse Tab preview: text stickers and a link card on the new tab page](docs/assets/eclipse-tab-preview.png)

</div>

## Zen Shelf: start with a double-click

Double-click an empty spot to create a text sticker; double-click the sticker to edit it. Press `Ctrl+V` to paste an image, or drag one in and resize it freely. Type a URL and click the link button to turn it into a card with a title and cover.

Drag stickers anywhere — no grids, no folders, no naming things first. `Ctrl+1`–`7` changes the color; `Shift` + click selects several so you can move or delete them together. Drag a sticker to the screen edge to remove it. Swipe left in the recycle bin to restore it, swipe right to delete it for good.

Sticker text supports `[text](https://example.com)` links.

## Three steps to start

1. Double-click an empty area and write a note.
2. Type a URL, click the link button, and get a card with a cover.
3. Press `Ctrl+V` to paste an image onto the page.

They will still be there the next time you open a new tab.

## Handy shortcuts

| Action | Result |
| --- | --- |
| Double-click an empty area | Create a text sticker |
| Double-click a text sticker | Edit its content |
| `Ctrl+V` | Paste a clipboard image onto the page |
| `Shift` + click | Select multiple stickers to move or delete together |
| Drag to the screen edge | Move a sticker to the recycle bin |
| Type a URL → click the link button | Turn it into a link card |
| `Ctrl+1`–`7` | Switch sticker color |
| Right-click a sticker | Edit, copy, export, pin, or delete |
| Swipe left / right in the recycle bin | Restore / delete permanently |

## Install

Install from your browser's extension store:

- [Chrome Web Store](https://chromewebstore.google.com/detail/eclipse-tab/lcnmbgidemidmfffplkpflpdpmfdgabp?utm_source=ext_app_menu)
- [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/eclipse-tab/omlbmhdkajhbcdhjdgjalelbbmjoekfj?hl=zh-cn)
- [Firefox Add-ons](https://addons.mozilla.org/zh-CN/firefox/addon/eclipse-tab/)

<details>
<summary>Install from source (Chrome / Edge)</summary>

```bash
npm install
npm run build
```

Then open `chrome://extensions/` or `edge://extensions/`, enable Developer mode, choose "Load unpacked", and select the generated `dist` folder.

</details>

<details>
<summary>Use with Zen Browser</summary>

Install via the Firefox method above, then open `about:config` and set `zen.urlbar.replace-newtab` to `false`.

</details>

## Data, backup & sync

Eclipse Tab has no backend. Spaces, settings, and stickers are stored locally in your browser (`localStorage` + `IndexedDB`) and are never uploaded automatically.

- **Full backup**: Settings → Export Backup → save the `.zip` file. Restore with Import Backup.
- **A single space**: Right-click the space switcher to import or export JSON, or export all spaces at once.
- **WebDAV sync**: Enter your own server address and credentials in the sync panel. Wallpapers and sticker images are not synced by default; enable them when needed.

Export a full backup before uninstalling the extension or clearing browser data.

## Also included

Multiple spaces (each with its own content and Dock), Dock folders and batch bookmark import, custom wallpapers, and light / dark themes. Hover over the top-left or top-right corner to open settings and Dock editing. Long-press the space switcher and slide to jump between spaces.

## FAQ

**Can I recover a sticker I deleted by accident?**
Yes. Stickers dragged to the screen edge go to the recycle bin. Swipe left to restore, swipe right to delete permanently.

**Where is my data stored?**
Locally in your browser (`localStorage` + `IndexedDB`). Nothing is uploaded to a third-party server.

**What should I do before switching devices or uninstalling?**
Export a full `.zip` backup from Settings, then import it on the new device.

## Contributing

Issues, suggestions, and pull requests are welcome on GitHub.

Thanks to [@SheepTAO](https://github.com/SheepTAO) for the WebDAV sync feature and [@lycohana](https://github.com/lycohana) for hyperlink parsing in text stickers.

Licensed under [GNU GPLv3](LICENSE).

---

Last updated: 2026-11-16 · Version v1.3.0
