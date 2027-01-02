import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';

type Language = 'en' | 'zh';

interface Translations {
    settings: {
        title: string;
        appearance: string;
        appearanceDescription: string;
        behavior: string;
        behaviorDescription: string;
        data: string;
        dataDescription: string;
        widgets: string;
        widgetsDescription: string;
        dateClockWidget: string;
        addDateClockWidget: string;
        flipClockWidget: string;
        addFlipClockWidget: string;
        shakeClockWidget: string;
        addShakeClockWidget: string;
        posterClockWidget: string;
        addPosterClockWidget: string;
        numeralClockWidget: string;
        addNumeralClockWidget: string;
        calendarWidget: string;
        addCalendarWidget: string;
        focusWidget: string;
        addFocusWidget: string;
        countdownWidget: string;
        addCountdownWidget: string;
        coinWidget: string;
        addCoinWidget: string;
        diceWidget: string;
        addDiceWidget: string;
        clockWidget: string;
        addClockWidget: string;
        analogClockWidget: string;
        addAnalogClockWidget: string;
        roundedAnalogClockWidget: string;
        addRoundedAnalogClockWidget: string;
        position: string;
        center: string;
        bottom: string;
        iconSize: string;
        large: string;
        small: string;
        suggestions: string;
        on: string;
        off: string;
        language: string;
        followSystem: string;
        lightTheme: string;
        darkTheme: string;
        defaultTheme: string;
        skyModeDefaultLabel: string;
        skyModeTooltipInactive: string;
        skyModeTooltipAuto: string;
        skyModeTooltipLocked: string;
        noTexture: string;
        noGlassEffect: string;
        cloudEffect: string;
        cloudSeaEffect: string;
        confirmDelete: string;
        tabOpeningBehavior: string;
        openInNewTab: string;
        openInCurrentTab: string;
        compressPastedImages: string;
        compressPastedImagesOn: string;
        compressPastedImagesOff: string;
        fixIcons: string;
        fixIconsTooltip: string;
        exportBackup: string;
        importBackup: string;
        importBackupConfirm: string;
        backupFailed: string;
        restoreFailed: string;
        customSearchEngines: string;
        customSearchEnginesEmptyMeta: string;
        customSearchEnginesCountMeta: string;
        customSearchManage: string;
        customSearchListTitle: string;
        customSearchActiveBadge: string;
        customSearchSetActive: string;
        customSearchMoveUp: string;
        customSearchMoveDown: string;
        customSearchMinOneTip: string;
        customSearchResetDefaults: string;
        customSearchAddTitle: string;
        customSearchEditTitle: string;
        customSearchNameLabel: string;
        customSearchNamePlaceholder: string;
        customSearchUrlLabel: string;
        customSearchUrlPlaceholder: string;
        customSearchUrlHint: string;
        customSearchPresetsTitle: string;
        customSearchAdded: string;
        customSearchNameRequired: string;
        customSearchUrlInvalid: string;
        customSearchDuplicateUrl: string;
    };
    search: {
        searchBy: string;
        searchBySuffix: string;
        searchButton: string;
        searchHint: string;
    };
    contextMenu: {
        addSticker: string;
        uploadImage: string;
        editMode: string;
        exitEditMode: string;
        settings: string;
        copyImage: string;
        exportImage: string;
        copyText: string;
        editSticker: string;
        exportAsImage: string;
        deleteSticker: string;
        clearAllStickers: string;
        clearAllStickersConfirm: string;
        edit: string;
        moveToSpace: string;
        delete: string;
        restore: string;
        pinSticker: string;
        unpinSticker: string;
    };
    modal: {
        edit: string;
        addNew: string;
        address: string;
        name: string;
        icon: string;
        getFromWebsite: string;
        useTextIcon: string;
        uploadNewIcon: string;
        cancel: string;
        save: string;
        add: string;
        batchImport: string;
    };
    space: {
        title: string;
        addSpace: string;
        renameSpace: string;
        rename: string;
        deleteSpace: string;
        importSpace: string;
        exportSpace: string;
        exportAllSpaces: string;
        pinToTop: string;
        alreadyAtTop: string;
        deleteConfirm: string;
        importFailed: string;
        inputName: string;
        confirm: string;
        tooltip: string;
        switch: string;
        manage: string;
        deleteStickerConfirm: string;
        recycleBin: string;
        restoreHint: string;
        emptyRecycleBin: string;
        emptyRecycleBinHint: string;
        recycleBinLimitHint: string;
        clearRecycleBin: string;
        clearRecycleBinConfirm: string;
    };
    batchImport: {
        title: string;
        fromBookmarks: string;
        fromBookmarksDesc: string;
        aiGenerate: string;
        aiDescription: string;
        manual: string;
        manualDescription: string;
        addCard: string;
        addTo: string;
        back: string;
        close: string;
        loading: string;
        copyFailed: string;
        discardDrafts: string;
        removeCard: string;
        aiStep1: string;
        aiStep2: string;
        aiStep3: string;
        copyPrompt: string;
        copied: string;
        importJson: string;
        addAll: string;
        selected: string;
        importSelected: string;
        noBookmarks: string;
        bookmarkPermissionDenied: string;
        bookmarkApiUnavailable: string;
    };
    sync: {
        title: string;
        serverUrl: string;
        username: string;
        password: string;
        testConnection: string;
        uploadToCloud: string;
        downloadFromCloud: string;
        statusLabel: string;
        statusUntested: string;
        statusSuccess: string;
        statusFailed: string;
        autoSync: string;
        syncWallpaper: string;
        syncStickers: string;
        lastSync: string;
        autoSyncTitle: string;
        neverSynced: string;
        localBackup: string;
        configure: string;
        collapse: string;
        notConfigured: string;
    };
    dock: {
        emptyHint: string;
    };
    textInput: {
        placeholder: string;
        s: string;
        m: string;
        l: string;
        cancel: string;
        confirm: string;
        fontSizeIncrease: string;
        fontSizeDecrease: string;
    };
}

const translations: Record<Language, Translations> = {
    en: {
        settings: {
            title: 'Settings',
            appearance: 'Appearance',
            appearanceDescription: 'Theme, colors, textures and wallpaper',
            behavior: 'Behavior',
            behaviorDescription: 'Dock, language and browsing preferences',
            data: 'Data & Sync',
            dataDescription: 'Cloud sync and local backup',
            widgets: 'Widgets',
            widgetsDescription: 'Add and arrange widgets on your new tab page',
            dateClockWidget: 'Clock & Date',
            addDateClockWidget: 'Add clock and date',
            flipClockWidget: 'Flip clock',
            addFlipClockWidget: 'Add flip clock',
            shakeClockWidget: 'Shake clock',
            addShakeClockWidget: 'Add shake clock',
            posterClockWidget: 'Poster clock',
            addPosterClockWidget: 'Add poster clock',
            numeralClockWidget: 'Numeral clock',
            addNumeralClockWidget: 'Add numeral clock',
            calendarWidget: 'Calendar',
            addCalendarWidget: 'Add calendar',
            focusWidget: 'Focus timer',
            addFocusWidget: 'Add focus timer',
            countdownWidget: 'Countdown',
            addCountdownWidget: 'Add countdown',
            coinWidget: 'Coin flip',
            addCoinWidget: 'Add coin flip',
            diceWidget: 'Dice',
            addDiceWidget: 'Add dice',
            clockWidget: 'Digital clock',
            addClockWidget: 'Add live clock',
            analogClockWidget: 'Round clock',
            addAnalogClockWidget: 'Add analog clock',
            roundedAnalogClockWidget: 'Square clock',
            addRoundedAnalogClockWidget: 'Add rounded clock',
            position: 'Position',
            center: 'Center',
            bottom: 'Bottom',
            iconSize: 'Icon Size',
            large: 'Large',
            small: 'Small',
            suggestions: 'Suggestions',
            on: 'On',
            off: 'Off',
            language: 'Language',
            followSystem: 'Follow System',
            lightTheme: 'Light Theme',
            darkTheme: 'Dark Theme',
            defaultTheme: 'Default Theme',
            skyModeDefaultLabel: 'Default',
            skyModeTooltipInactive: 'Follows time · Click again to switch & lock',
            skyModeTooltipAuto: 'Following time · Click to switch & lock',
            skyModeTooltipLocked: 'Locked to {mode} · Click to cycle',
            noTexture: 'No Texture',
            noGlassEffect: 'No Effect',
            cloudEffect: 'Clouds',
            cloudSeaEffect: 'Cloud Sea',
            confirmDelete: 'Delete Confirmation',
            tabOpeningBehavior: 'Open Tabs In',
            openInNewTab: 'New',
            openInCurrentTab: 'Current',
            compressPastedImages: 'Paste Image Quality',
            compressPastedImagesOn: 'Compress',
            compressPastedImagesOff: 'Original',
            fixIcons: 'Refresh Icons',
            fixIconsTooltip: 'Re-fetch icons for the current space. Useful for missing icons, fallback text icons, or old icons from previous versions.',
            exportBackup: 'Export Backup',
            importBackup: 'Import Backup',
            importBackupConfirm: 'Importing will overwrite current spaces, links, stickers, wallpaper, and settings. Continue?',
            backupFailed: 'Backup failed',
            restoreFailed: 'Restore failed',
            customSearchEngines: 'Search Engines',
            customSearchEnginesEmptyMeta: 'Manage built-in & custom engines',
            customSearchEnginesCountMeta: '{count} search engines',
            customSearchManage: 'Manage',
            customSearchListTitle: 'Configured engines',
            customSearchActiveBadge: 'Active',
            customSearchSetActive: 'Click to set as active',
            customSearchMoveUp: 'Move up',
            customSearchMoveDown: 'Move down',
            customSearchMinOneTip: 'Keep at least one search engine',
            customSearchResetDefaults: 'Restore defaults',
            customSearchAddTitle: 'Add search engine',
            customSearchEditTitle: 'Edit search engine',
            customSearchNameLabel: 'Name',
            customSearchNamePlaceholder: 'e.g. GitHub, Bilibili',
            customSearchUrlLabel: 'URL',
            customSearchUrlPlaceholder: 'https://example.com/search?q=%s',
            customSearchUrlHint: 'Use %s where your query goes (e.g. site:reddit.com+%s).',
            customSearchPresetsTitle: 'Quick-add site search',
            customSearchAdded: 'Added',
            customSearchNameRequired: 'Please enter a name for the search engine.',
            customSearchUrlInvalid: 'Please enter a valid http/https URL template.',
            customSearchDuplicateUrl: 'This search URL is already added.',
        },
        search: {
            searchBy: 'Search by',
            searchBySuffix: '',
            searchButton: 'Search',
            searchHint: 'Press Tab to switch search engine',
        },
        contextMenu: {
            addSticker: 'Add Sticker',
            uploadImage: 'Upload Image',
            editMode: 'Edit Mode',
            exitEditMode: 'Exit Edit Mode',
            settings: 'Settings',
            copyImage: 'Copy Image',
            exportImage: 'Export Image',
            copyText: 'Copy Text',
            editSticker: 'Edit Sticker',
            exportAsImage: 'Export as Image',
            deleteSticker: 'Delete Sticker',
            clearAllStickers: 'Clear All Stickers',
            clearAllStickersConfirm: 'Are you sure you want to delete all stickers?\nText and image stickers will all be moved to the recycle bin.',
            edit: 'Edit',
            moveToSpace: 'Move to',
            delete: 'Delete',
            restore: 'Restore',
            pinSticker: 'Pin Sticker',
            unpinSticker: 'Unpin Sticker',
        },
        modal: {
            edit: 'Edit',
            addNew: 'Add new',
            address: 'Address',
            name: 'Name',
            icon: 'Icon',
            getFromWebsite: 'Get from website',
            useTextIcon: 'Use Text Icon',
            uploadNewIcon: 'Upload new icon',
            cancel: 'Cancel',
            save: 'Save',
            add: 'Add',
            batchImport: 'Batch Import',
        },
        space: {
            title: 'Space',
            addSpace: 'Add space',
            renameSpace: 'Rename Space',
            rename: 'Rename',
            deleteSpace: 'Delete space',
            importSpace: 'Import Space',
            exportSpace: 'Export current space',
            exportAllSpaces: 'Export All Space',
            pinToTop: 'Pin to Top',
            alreadyAtTop: 'Already at the top',
            deleteConfirm: 'Are you sure you want to delete the space "{name}"?\nAll applications in this space will be deleted.',
            importFailed: 'Import failed: ',
            inputName: 'Input space name',
            confirm: 'Confirm',
            tooltip: 'Current space',
            switch: 'Left click: Switch space',
            manage: 'Right click: Manage space',
            deleteStickerConfirm: 'Are you sure you want to delete this sticker?',
            recycleBin: 'Recycle Bin',
            restoreHint: 'Swipe left to restore, swipe right to delete',
            emptyRecycleBin: 'Nothing here',
            emptyRecycleBinHint: 'Deleted stickers will show up here',
            recycleBinLimitHint: 'Recycle bin stores up to 30 items',
            clearRecycleBin: 'Clear',
            clearRecycleBinConfirm: 'Permanently delete everything in the recycle bin? This cannot be undone.',
        },
        dock: {
            emptyHint: 'Right-click or use top-right button to enter edit mode and add icons',
        },
        batchImport: {
            title: 'Batch Import',
            fromBookmarks: 'Import from Bookmarks',
            fromBookmarksDesc: 'Select bookmarks from your browser to import',
            aiGenerate: 'Generate a space with AI',
            aiDescription: 'Copy a prompt and import the AI-generated JSON as a new space.',
            manual: 'Enter items manually',
            manualDescription: 'Add multiple icons by hand. You can leave the website address blank.',
            addCard: 'Add another item',
            addTo: 'Add to',
            back: 'Back to import methods',
            close: 'Close batch import',
            loading: 'Loading…',
            copyFailed: 'The prompt could not be copied. Try again.',
            discardDrafts: 'Importing this space will close batch import and discard the current icon drafts. Continue?',
            removeCard: 'Remove item {index}',
            aiStep1: 'Copy the prompt below',
            aiStep2: 'Paste into any AI tool, add your website names',
            aiStep3: 'Import the generated JSON file',
            copyPrompt: 'Copy Prompt',
            copied: 'Copied!',
            importJson: 'Import JSON',
            addAll: 'Add All',
            selected: 'Selected',
            importSelected: 'Add to list',
            noBookmarks: 'No bookmarks found',
            bookmarkPermissionDenied: 'Bookmark permission denied',
            bookmarkApiUnavailable: 'Bookmark API not available',
        },
        sync: {
            title: 'Cloud Sync (WebDAV)',
            serverUrl: 'Server URL',
            username: 'Username',
            password: 'Password',
            testConnection: 'Test',
            uploadToCloud: 'Upload to Cloud',
            downloadFromCloud: 'Download',
            statusLabel: 'Status',
            statusUntested: 'Untested',
            statusSuccess: 'Success',
            statusFailed: 'Failed',
            autoSync: 'Auto Sync',
            syncWallpaper: 'Sync Wallpapers',
            syncStickers: 'Sync Sticker Images',
            lastSync: 'Last sync',
            autoSyncTitle: 'Auto Sync',
            neverSynced: 'Never',
            localBackup: 'Local Backup',
            configure: 'Configure',
            collapse: 'Done',
            notConfigured: 'Not configured',
        },
        textInput: {
            placeholder: 'Enter text...',
            s: 'S',
            m: 'M',
            l: 'L',
            cancel: 'Cancel',
            confirm: 'Confirm',
            fontSizeIncrease: 'Ctrl/⌘ + ↑ Increase, +Shift for larger step',
            fontSizeDecrease: 'Ctrl/⌘ + ↓ Decrease, +Shift for larger step',
        }
    },
    zh: {
        settings: {
            title: '设置',
            appearance: '外观',
            appearanceDescription: '主题、颜色、纹理和壁纸',
            behavior: '操作',
            behaviorDescription: 'Dock、语言和浏览偏好',
            data: '数据与同步',
            dataDescription: '云端同步与本地备份',
            widgets: '小组件',
            widgetsDescription: '添加并排列新标签页中的小组件',
            dateClockWidget: '时钟日历',
            addDateClockWidget: '添加时钟日历',
            flipClockWidget: '翻页时钟',
            addFlipClockWidget: '添加翻页时钟',
            shakeClockWidget: '摇摇时钟',
            addShakeClockWidget: '添加摇摇时钟',
            posterClockWidget: '海报时钟',
            addPosterClockWidget: '添加海报时钟',
            numeralClockWidget: '大字时钟',
            addNumeralClockWidget: '添加大字时钟',
            calendarWidget: '日历',
            addCalendarWidget: '添加日期与日历',
            focusWidget: '专注计时',
            addFocusWidget: '添加专注计时器',
            countdownWidget: '倒数日',
            addCountdownWidget: '添加倒数日',
            coinWidget: '硬币',
            addCoinWidget: '添加硬币',
            diceWidget: '骰子',
            addDiceWidget: '添加骰子',
            clockWidget: '数字时钟',
            addClockWidget: '添加实时时间',
            analogClockWidget: '圆形时钟',
            addAnalogClockWidget: '添加模拟时钟',
            roundedAnalogClockWidget: '方形时钟',
            addRoundedAnalogClockWidget: '添加圆角时钟',
            position: '布局位置',
            center: '居中',
            bottom: '底部',
            iconSize: '图标大小',
            large: '大',
            small: '小',
            suggestions: '搜索建议',
            on: '开启',
            off: '关闭',
            language: '语言设置',
            followSystem: '跟随系统',
            lightTheme: '浅色模式',
            darkTheme: '深色模式',
            defaultTheme: '默认主题',
            skyModeDefaultLabel: '默认',
            skyModeTooltipInactive: '随时间变化 · 再次点击可切换并锁定',
            skyModeTooltipAuto: '当前跟随时间 · 点击切换并锁定',
            skyModeTooltipLocked: '已锁定「{mode}」· 点击继续切换',
            noTexture: '无纹理',
            noGlassEffect: '无效果',
            cloudEffect: '云朵',
            cloudSeaEffect: '云海',
            confirmDelete: '删除二次确认',
            tabOpeningBehavior: '新标签页打开',
            openInNewTab: '开启',
            openInCurrentTab: '关闭',
            compressPastedImages: '粘贴图片压缩',
            compressPastedImagesOn: '压缩',
            compressPastedImagesOff: '原图',
            fixIcons: '批量刷新图标',
            fixIconsTooltip: '重新获取当前空间的图标。适用于图标缺失、显示为文字兜底图标，或旧版本遗留图标需要更新的情况。',
            exportBackup: '导出备份',
            importBackup: '导入备份',
            importBackupConfirm: '导入会覆盖当前空间、链接、贴纸、壁纸和设置。确定继续吗？',
            backupFailed: '备份失败',
            restoreFailed: '恢复失败',
            customSearchEngines: '搜索引擎',
            customSearchEnginesEmptyMeta: '管理已有引擎或添加站内搜索',
            customSearchEnginesCountMeta: '共 {count} 个搜索引擎',
            customSearchManage: '管理',
            customSearchListTitle: '已有搜索引擎',
            customSearchActiveBadge: '当前',
            customSearchSetActive: '点击设为当前搜索引擎',
            customSearchMoveUp: '上移',
            customSearchMoveDown: '下移',
            customSearchMinOneTip: '至少保留一个搜索引擎',
            customSearchResetDefaults: '恢复默认',
            customSearchAddTitle: '添加搜索引擎',
            customSearchEditTitle: '编辑搜索引擎',
            customSearchNameLabel: '名称',
            customSearchNamePlaceholder: '例如 GitHub、B站',
            customSearchUrlLabel: '搜索网址',
            customSearchUrlPlaceholder: 'https://example.com/search?q=%s',
            customSearchUrlHint: '用 %s 代表关键词，也支持 site:域名 %s 做站内搜索。',
            customSearchPresetsTitle: '快速添加垂直站内搜索',
            customSearchAdded: '已添加',
            customSearchNameRequired: '请输入搜索引擎名称。',
            customSearchUrlInvalid: '请输入有效的 http/https 搜索网址模板。',
            customSearchDuplicateUrl: '该搜索网址已经添加过了。',
        },
        search: {
            searchBy: '使用',
            searchBySuffix: '',
            searchButton: '搜索',
            searchHint: '按 Tab 快速切换搜索引擎',
        },
        contextMenu: {
            addSticker: '添加贴纸',
            uploadImage: '上传图片',
            editMode: '编辑模式',
            exitEditMode: '退出编辑',
            settings: '设置',
            copyImage: '复制图片',
            exportImage: '导出图片',
            copyText: '复制文本',
            editSticker: '编辑贴纸',
            exportAsImage: '导出为图片',
            deleteSticker: '删除贴纸',
            clearAllStickers: '一键清除所有贴纸',
            clearAllStickersConfirm: '确定要删除所有贴纸吗？\n文字和图片贴纸都会被移入回收站。',
            edit: '编辑',
            moveToSpace: '移动到',
            delete: '删除',
            restore: '还原',
            pinSticker: '固定贴纸',
            unpinSticker: '解除固定',
        },
        modal: {
            edit: '编辑',
            addNew: '添加新项',
            address: '网址地址',
            name: '名称',
            icon: '图标',
            getFromWebsite: '获取网站图标',
            useTextIcon: '使用文字图标',
            uploadNewIcon: '上传新图标',
            cancel: '取消',
            save: '保存',
            add: '添加',
            batchImport: '批量导入',
        },
        space: {
            title: '空间',
            addSpace: '添加空间',
            renameSpace: '重命名空间',
            rename: '重命名',
            deleteSpace: '删除空间',
            importSpace: '导入空间',
            exportSpace: '导出当前空间',
            exportAllSpaces: '导出所有空间',
            pinToTop: '置顶空间',
            alreadyAtTop: '已在顶部',
            deleteConfirm: '确定要删除空间 "{name}" 吗？\n该空间下的所有应用都将被删除。',
            importFailed: '导入失败：',
            inputName: '输入空间名称',
            confirm: '确认',
            tooltip: '当前空间',
            switch: '左键：切换空间',
            manage: '右键：管理空间',
            deleteStickerConfirm: '确定要删除这个贴纸吗？',
            recycleBin: '回收站',
            restoreHint: '左滑还原，右滑删除',
            emptyRecycleBin: '这里空空如也',
            emptyRecycleBinHint: '删除的贴纸将出现在这里',
            recycleBinLimitHint: '回收站最多存储30条贴纸',
            clearRecycleBin: '清空',
            clearRecycleBinConfirm: '确定要清空回收站吗？所有内容将被永久删除，且无法恢复。',
        },
        dock: {
            emptyHint: '右键进入编辑模式，或鼠标移动到页面右上角并点击编辑图标',
        },
        batchImport: {
            title: '批量导入',
            fromBookmarks: '从书签导入',
            fromBookmarksDesc: '从浏览器书签中选择要导入的网站',
            aiGenerate: 'AI 生成空间',
            aiDescription: '复制提示词，将 AI 生成的 JSON 导入为新空间。',
            manual: '逐个手动输入',
            manualDescription: '逐项填写名称和图标，网址可先留空。',
            addCard: '新增一项',
            addTo: '添加到',
            back: '返回导入方式',
            close: '关闭批量导入',
            loading: '正在加载…',
            copyFailed: '复制提示词失败，请重试。',
            discardDrafts: '导入新空间会关闭批量导入页，并清除未提交的图标。继续导入吗？',
            removeCard: '移除第 {index} 项',
            aiStep1: '复制下方提示词',
            aiStep2: '粘贴到任意 AI 工具，输入你想添加的网站名称',
            aiStep3: '将 AI 生成的 JSON 文件导入即可',
            copyPrompt: '复制提示词',
            copied: '已复制！',
            importJson: '导入 JSON',
            addAll: '全部添加',
            selected: '已选择',
            importSelected: '加入清单',
            noBookmarks: '未找到书签',
            bookmarkPermissionDenied: '书签权限被拒绝',
            bookmarkApiUnavailable: '书签 API 不可用',
        },
        sync: {
            title: '云端同步 (WebDAV)',
            serverUrl: '服务器地址',
            username: '账号',
            password: '密码',
            testConnection: '测试',
            uploadToCloud: '覆盖到云端',
            downloadFromCloud: '从云端下载',
            statusLabel: '状态',
            statusUntested: '未测试',
            statusSuccess: '连接成功',
            statusFailed: '连接失败',
            autoSync: '自动同步',
            syncWallpaper: '同步自定义壁纸',
            syncStickers: '同步贴纸图片',
            lastSync: '上次同步',
            autoSyncTitle: '自动同步',
            neverSynced: '从未',
            localBackup: '本地备份',
            configure: '配置',
            collapse: '收起',
            notConfigured: '未配置服务器',
        },
        textInput: {
            placeholder: '输入文本...',
            s: '小',
            m: '中',
            l: '大',
            cancel: '取消',
            confirm: '确认',
            fontSizeIncrease: 'Ctrl/⌘ + ↑ 增大字号，+Shift 增大更多',
            fontSizeDecrease: 'Ctrl/⌘ + ↓ 减小字号，+Shift 减小更多',
        }
    }
};

interface LanguageContextType {
    language: Language;
    setLanguage: (lang: Language) => void;
    t: Translations;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [language, setLanguage] = useState<Language>(() => {
        const saved = localStorage.getItem('app_language');
        if (saved === 'en' || saved === 'zh') return saved;
        // 默认使用英文
        return 'en';
    });

    useEffect(() => {
        localStorage.setItem('app_language', language);
    }, [language]);

    const value = useMemo(() => ({
        language,
        setLanguage,
        t: translations[language]
    }), [language, setLanguage]);

    return (
        <LanguageContext.Provider value={value}>
            {children}
        </LanguageContext.Provider>
    );
};

export const useLanguage = () => {
    const context = useContext(LanguageContext);
    if (!context) {
        throw new Error('useLanguage must be used within a LanguageProvider');
    }
    return context;
};
