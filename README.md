<div align="center">

# Eclipse Tab

新标签页上双击空白处，就能写一段文字、贴一个链接、放一张图。Eclipse Tab 把首页变成一块随手可用的白板。

[![Chrome Web Store](https://img.shields.io/badge/Chrome-安装-brightgreen?logo=googlechrome)](https://chromewebstore.google.com/detail/eclipse-tab/lcnmbgidemidmfffplkpflpdpmfdgabp)
[![Edge Add-ons](https://img.shields.io/badge/Edge-安装-blue?logo=microsoftedge)](https://microsoftedge.microsoft.com/addons/detail/eclipse-tab/omlbmhdkajhbcdhjdgjalelbbmjoekfj)
[![Firefox Add-ons](https://img.shields.io/badge/Firefox-安装-orange?logo=firefox)](https://addons.mozilla.org/zh-CN/firefox/addon/eclipse-tab/)
[![Version](https://img.shields.io/badge/version-1.3.0-blue)](public/manifest.json)
[![License](https://img.shields.io/badge/License-GPL%20v3-blue.svg)](LICENSE)

[English](README-en.md) · 简体中文

![Eclipse Tab 预览：新标签页上的文字贴纸与链接卡片](docs/assets/eclipse-tab-preview.png)

</div>

## Zen Shelf：双击就能开始

双击空白处新建文字贴纸，双击贴纸随时改。图片按 `Ctrl+V` 直接贴进来，也可以拖入后自由缩放；输入网址点一下链接按钮，就变成带标题与封面的卡片。

贴纸可以拖到页面任何位置，不用对齐、不用分类。`Ctrl+1` ～ `Ctrl+7` 换颜色，`Shift` + 点击多选，一起拖动或删除。拖到屏幕边缘会进回收站，误删的内容左滑就能恢复，右滑才永久删除。

贴纸文字支持 `[文字](https://example.com)` 格式的链接。

## 三步上手

1. 双击空白处，写下一句话。
2. 输入网址，点一下链接按钮，变成带封面的卡片。
3. `Ctrl+V` 把图片贴到页面上。

下次打开新标签页，它们还在原处。

## 一些不容易发现的操作

| 操作 | 效果 |
| --- | --- |
| 双击空白处 | 新建文字贴纸 |
| 双击文字贴纸 | 编辑内容 |
| `Ctrl+V` | 将剪贴板图片贴到页面上 |
| `Shift` + 点击 | 多选贴纸，一起拖动或删除 |
| 拖到屏幕边缘 | 放入回收站 |
| 输入 URL 后点击链接按钮 | 转为链接卡片 |
| `Ctrl+1` ～ `Ctrl+7` | 快速更换贴纸颜色 |
| 右键贴纸 | 编辑、复制、导出、固定或删除 |
| 回收站侧栏左滑 / 右滑 | 恢复 / 永久删除 |

## 安装

直接从扩展商店安装：

- [Chrome 扩展商店](https://chromewebstore.google.com/detail/eclipse-tab/lcnmbgidemidmfffplkpflpdpmfdgabp?utm_source=ext_app_menu)
- [Microsoft Edge 扩展商店](https://microsoftedge.microsoft.com/addons/detail/eclipse-tab/omlbmhdkajhbcdhjdgjalelbbmjoekfj?hl=zh-cn)
- [Firefox Add-ons](https://addons.mozilla.org/zh-CN/firefox/addon/eclipse-tab/)

<details>
<summary>从源码安装 Chrome / Edge 版本</summary>

```bash
npm install
npm run build
```

然后打开 `chrome://extensions/` 或 `edge://extensions/`，开启「开发者模式」，选择「加载已解压的扩展程序」，并载入生成的 `dist` 文件夹。

</details>

<details>
<summary>在 Zen Browser 中使用</summary>

按 Firefox 的方式安装后，打开 `about:config`，将 `zen.urlbar.replace-newtab` 设为 `false`。

</details>

## 数据、备份与同步

Eclipse Tab 没有后端。空间、设置和贴纸默认保存在浏览器的 `localStorage` 与 IndexedDB 中，不会自动上传到第三方服务器。

- **完整备份：** 设置 → 导出备份，保存 `.zip` 文件；恢复时选择「导入备份」。
- **单个空间：** 右键空间按钮，导入或导出 JSON；也可以一次导出全部空间。
- **WebDAV 同步：** 在同步面板填写自己的服务器地址与账号。壁纸和贴纸图片默认不同步，需要时可手动开启。

建议在卸载扩展或清除浏览器数据前先导出完整备份。

## 其他功能

此外还有多个空间（各有独立内容与 Dock）、Dock 文件夹与书签批量导入、自定义壁纸与明暗主题。左上角 / 右上角悬停可打开设置与 Dock 编辑模式，长按空间按钮并滑动可快速切换空间。

## 常见问题

**贴纸误删了能找回吗？**
能。拖到屏幕边缘删除的贴纸会进回收站，在侧栏左滑恢复，右滑永久删除。

**数据存在哪里？**
只在浏览器本地（`localStorage` 与 IndexedDB），不上传第三方服务器。

**换设备或卸载前要做什么？**
先到设置里导出 `.zip` 完整备份，在新设备导入即可。

## 参与项目

欢迎通过 GitHub Issue 与 Pull Request 提交问题、改进建议或代码。

感谢 [@SheepTAO](https://github.com/SheepTAO) 贡献 WebDAV 同步功能，以及 [@lycohana](https://github.com/lycohana) 贡献文字贴纸的超链接解析逻辑。

本项目采用 [GNU GPLv3](LICENSE) 许可证。

---

最近更新：2026-11-16 · 对应版本 v1.3.0
