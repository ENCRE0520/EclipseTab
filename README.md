<div align="center">

# Eclipse Tab

在浏览器新标签页双击空白处，即可随手记录文字、收藏链接或粘贴图片——将简洁的 Dock 启动栏与随手可用的白板融为一体。

[![Chrome Web Store](https://img.shields.io/badge/Chrome-安装-brightgreen?logo=googlechrome)](https://chromewebstore.google.com/detail/eclipse-tab/lcnmbgidemidmfffplkpflpdpmfdgabp)
[![Edge Add-ons](https://img.shields.io/badge/Edge-安装-blue?logo=microsoftedge)](https://microsoftedge.microsoft.com/addons/detail/eclipse-tab/omlbmhdkajhbcdhjdgjalelbbmjoekfj)
[![Firefox Add-ons](https://img.shields.io/badge/Firefox-安装-orange?logo=firefox)](https://addons.mozilla.org/zh-CN/firefox/addon/eclipse-tab/)
[![Version](https://img.shields.io/badge/version-1.3.1-blue)](public/manifest.json)
[![License](https://img.shields.io/badge/License-GPL%20v3-blue.svg)](LICENSE)

[English](README-en.md) · 简体中文

![Eclipse Tab 预览：新标签页上的文字贴纸与链接卡片](docs/assets/eclipse-tab-preview.png)

</div>

## 新标签页与 Dock 工具栏

- **搜索框**：支持多搜索引擎与实时搜索建议；选中搜索框时，按 `Tab` 键即可快速切换搜索引擎。
- **Dock 图标与编辑**：支持添加、编辑和删除常用网站图标，直接拖拽即可排序或合并为文件夹；你既可以悬停页面右上角，也可以右键空间切换按钮进入编辑模式，并按习惯调整 Dock 位置与图标大小。
- **批量导入与 AI 配置**：支持一键批量导入浏览器书签，也支持一键复制 AI Prompt，借助 AI 快速生成空间配置 JSON 并导入使用。
- **多空间切换**：支持创建多个空间来分类存放不同的图标集合（白板内容全局固定，不随空间切换）。单击空间按钮可逐个切换，长按并滑动可一键直达目标空间；右键空间按钮可打开管理菜单，进行新增、重命名、置顶、删除、切换编辑模式或导入/导出空间等操作。
- **外观与设置**：支持自定义壁纸与明暗主题，鼠标悬停页面左上角即可打开设置。

## Zen Shelf 白板

新标签页的空白区域即是一块全局固定的自由画布，无需对齐或分类，所有文字、链接与图片都可以随手放置并保留在原位：

- **文字贴纸**：双击空白处即可新建，双击已有贴纸可随时编辑，支持 `[文字](https://example.com)` 格式的超链接。
- **链接卡片**：在贴纸中输入网址并点击链接按钮，即可转为带标题与封面的链接卡片。
- **图片贴纸**：你既可以按 `Ctrl+V` 粘贴剪贴板图片，也可以直接拖入本地图片并自由缩放尺寸。
- **颜色与多选**：按 `Ctrl+1` ～ `Ctrl+7` 可快速切换贴纸颜色；`Shift` + 点击可多选贴纸，支持批量拖动或删除。
- **快捷菜单**：右键贴纸即可进行编辑、复制、导出、固定或删除。
- **回收站保护**：将贴纸拖到屏幕边缘即可移入回收站；在回收站侧栏中左滑可恢复，右滑则永久删除。

## 安装

- [Chrome 扩展商店](https://chromewebstore.google.com/detail/eclipse-tab/lcnmbgidemidmfffplkpflpdpmfdgabp?utm_source=ext_app_menu)
- [Microsoft Edge 扩展商店](https://microsoftedge.microsoft.com/addons/detail/eclipse-tab/omlbmhdkajhbcdhjdgjalelbbmjoekfj?hl=zh-cn)
- [Firefox Add-ons](https://addons.mozilla.org/zh-CN/firefox/addon/eclipse-tab/)

<details>
<summary>从源码构建并安装（Chrome / Edge）</summary>

```bash
npm install
npm run build
```

打开 `chrome://extensions/` 或 `edge://extensions/`，开启「开发者模式」，点击「加载已解压的扩展程序」并选择生成的 `dist` 文件夹即可。

</details>

<details>
<summary>在 Zen Browser 中使用</summary>

从 Firefox Add-ons 安装后，访问 `about:config`，将 `zen.urlbar.replace-newtab` 设为 `false`。

</details>

## 数据、备份与同步

Eclipse Tab 无后端服务器，空间、设置与贴纸数据均保存在本地浏览器的 `localStorage` 与 IndexedDB 中，不会自动上传至第三方服务器。

- **完整备份**：通过 **设置 → 导出备份** 保存 `.zip` 文件；换机或重装后选择「导入备份」即可恢复（建议卸载或清理浏览器数据前先导出）。
- **单个空间**：右键空间按钮可单独导入或导出 JSON，也支持一次导出全部空间。
- **WebDAV 同步**：在同步面板填写服务器地址与账号即可启用；壁纸与贴纸图片默认不同步，可按需手动开启。

## 参与项目

欢迎通过 GitHub Issue 或 Pull Request 提交问题、建议或代码。

感谢 [@SheepTAO](https://github.com/SheepTAO) 贡献 WebDAV 同步功能，以及 [@lycohana](https://github.com/lycohana) 贡献文字贴纸的超链接解析逻辑。

本项目基于 [GNU GPLv3](LICENSE) 许可证开源。

---

最近更新：2026-11-16 · 对应版本 v1.3.1
