<div align="center">

# Eclipse Tab

Double-click anywhere on your new tab to jot down a note, save a link, or paste an image — bringing a clean Dock launcher and a freeform canvas together on your new tab page.

[![Chrome Web Store](https://img.shields.io/badge/Chrome-Available-brightgreen?logo=googlechrome)](https://chromewebstore.google.com/detail/eclipse-tab/lcnmbgidemidmfffplkpflpdpmfdgabp)
[![Edge Add-ons](https://img.shields.io/badge/Edge-Available-blue?logo=microsoftedge)](https://microsoftedge.microsoft.com/addons/detail/eclipse-tab/omlbmhdkajhbcdhjdgjalelbbmjoekfj)
[![Firefox Add-ons](https://img.shields.io/badge/Firefox-Available-orange?logo=firefox)](https://addons.mozilla.org/zh-CN/firefox/addon/eclipse-tab/)
[![Version](https://img.shields.io/badge/version-1.3.1-blue)](public/manifest.json)
[![License](https://img.shields.io/badge/License-GPL%20v3-blue.svg)](LICENSE)

English · [简体中文](README.md)

![Eclipse Tab preview: text stickers and a link card on the new tab page](docs/assets/eclipse-tab-preview.png)

</div>

## New Tab & Dock

- **Search bar**: Supports multiple search engines and live search suggestions. When the search bar is focused, press `Tab` to quickly cycle through search engines.
- **Dock icons & editing**: Add, edit, and delete site shortcuts, drag to reorder, or drop icons together to create folders. You can either hover over the top-right corner or right-click the space switcher to enter edit mode, and customize the Dock position and icon size.
- **Batch import & AI config**: Batch-import browser bookmarks in one click, or copy an AI prompt to have an AI generate a space configuration JSON file for quick import.
- **Multiple spaces**: Create multiple spaces to organize separate sets of Dock icons and folders (the Zen Shelf canvas stays global and does not change when switching spaces). Click the space switcher to cycle through spaces one by one, or long-press and slide to jump directly to a target space. Right-click it to open the management menu to add, rename, pin, or delete spaces, toggle edit mode, or import/export space configs.
- **Appearance & settings**: Supports custom wallpapers and light/dark themes. Hover over the top-left corner to open Settings.

## Zen Shelf Canvas

The empty area of your new tab is a global, persistent freeform canvas — no grids or folders required. Place text, links, or images anywhere and they stay right where you left them:

- **Text stickers**: Double-click an empty spot to create one, and double-click any sticker to edit. Supports `[text](https://example.com)` hyperlinks.
- **Link cards**: Enter a URL inside a sticker and click the link button to turn it into a link card with a title and cover.
- **Image stickers**: You can either press `Ctrl+V` to paste an image from your clipboard, or drag in a local image and resize it freely.
- **Colors & multi-select**: Press `Ctrl+1`–`7` to switch sticker colors; `Shift` + click to select multiple stickers to move or delete together.
- **Context menu**: Right-click a sticker to edit, copy, export, pin, or delete it.
- **Recycle bin**: Drag a sticker to the screen edge to move it to the recycle bin. In the recycle bin sidebar, swipe left to restore or swipe right to delete permanently.

## Install

- [Chrome Web Store](https://chromewebstore.google.com/detail/eclipse-tab/lcnmbgidemidmfffplkpflpdpmfdgabp?utm_source=ext_app_menu)
- [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/eclipse-tab/omlbmhdkajhbcdhjdgjalelbbmjoekfj?hl=zh-cn)
- [Firefox Add-ons](https://addons.mozilla.org/zh-CN/firefox/addon/eclipse-tab/)

<details>
<summary>Install from source (Chrome / Edge)</summary>

```bash
npm install
npm run build
```

Open `chrome://extensions/` or `edge://extensions/`, enable Developer mode, choose "Load unpacked", and select the generated `dist` folder.

</details>

<details>
<summary>Use with Zen Browser</summary>

After installing from Firefox Add-ons, open `about:config` and set `zen.urlbar.replace-newtab` to `false`.

</details>

## Data, backup & sync

Eclipse Tab has no backend. Spaces, settings, and stickers are stored locally in your browser (`localStorage` and `IndexedDB`) and are never uploaded automatically to third-party servers.

- **Full backup**: Go to **Settings → Export Backup** to save a `.zip` file. Restore it with **Import Backup** when switching devices or reinstalling (recommended before uninstalling or clearing browser data).
- **Single / all spaces**: Right-click the space switcher to import or export a single space as JSON, or export all spaces at once.
- **WebDAV sync**: Enter your WebDAV server address and credentials in the sync panel to enable syncing. Wallpapers and sticker images are not synced by default, and can be enabled manually if needed.

## Contributing

Issues, suggestions, and pull requests are welcome on GitHub.

Thanks to [@SheepTAO](https://github.com/SheepTAO) for the WebDAV sync feature and [@lycohana](https://github.com/lycohana) for hyperlink parsing in text stickers.

Licensed under [GNU GPLv3](LICENSE).

---

Last updated: 2026-11-16 · Version v1.3.1
