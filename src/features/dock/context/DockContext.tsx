import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { DockItem, SearchEngine } from '@/shared/types';
import { storage } from '@/shared/utils/storage';
import { DEFAULT_SEARCH_ENGINE, SEARCH_ENGINES } from '@/features/search/constants/searchEngines';
import { generateFolderIcon, fetchIcon } from '@/features/dock/utils/iconFetcher';
import { useSpaces } from '@/features/spaces/context/SpacesContext';
import { isPointInRect } from '@/shared/utils/dragMath';
import { DOCK_DRAG_BUFFER } from '@/shared/constants/layout';
import { useThemeData } from '@/features/theme/context/ThemeContext';
import { openSafeUrl } from '@/shared/utils/url';

// ============================================================================
// 数据层 Context (低频变化)
// ============================================================================

interface DockDataContextType {
    dockItems: DockItem[];
    selectedSearchEngine: SearchEngine;
    searchEngines: SearchEngine[];
    setDockItems: React.Dispatch<React.SetStateAction<DockItem[]>>;
    setSelectedSearchEngine: (engine: SearchEngine) => void;
    addSearchEngine: (engine: { name: string; url: string }) => SearchEngine;
    updateSearchEngine: (id: string, data: { name: string; url: string }) => void;
    deleteSearchEngine: (id: string) => void;
    moveSearchEngine: (id: string, direction: -1 | 1) => void;
    resetSearchEngines: () => void;
    handleItemSave: (data: Partial<DockItem>, editingItem: DockItem | null) => void;
    handleItemsReorder: (items: DockItem[]) => void;
    handleItemDelete: (item: DockItem) => void;
    handleFolderItemsReorder: (folderId: string, items: DockItem[]) => void;
    handleFolderItemDelete: (folderId: string, item: DockItem) => void;
    handleDragFromFolder: (item: DockItem, mousePosition: { x: number; y: number }) => void;
    handleDragToFolder: (item: DockItem, index?: number) => void;
    handleDropOnFolder: (dragItem: DockItem, targetFolder: DockItem) => void;
}

const DockDataContext = createContext<DockDataContextType | undefined>(undefined);

// ============================================================================
// UI 层 Context (中频变化)
// ============================================================================

interface DockUIContextType {
    isEditMode: boolean;
    openFolderId: string | null;
    folderAnchor: DOMRect | null;
    setIsEditMode: (value: boolean) => void;
    setOpenFolderId: (id: string | null) => void;
    setFolderAnchor: (rect: DOMRect | null) => void;
}

const DockUIContext = createContext<DockUIContextType | undefined>(undefined);

// ============================================================================
// Drag Context (频繁变化/拖拽相关)
// ============================================================================

interface DockDragContextType {
    draggingItem: DockItem | null;
    setDraggingItem: (item: DockItem | null) => void;
    dragTarget: 'dock' | 'folder' | null;
    updateDragTarget: (x: number, y: number) => 'dock' | 'folder' | null;
}

const DockDragContext = createContext<DockDragContextType | undefined>(undefined);

// ============================================================================
// 组合 Context (用于需要同时访问数据和 UI 的场景)
// ============================================================================

interface DockContextType extends DockDataContextType, DockUIContextType, DockDragContextType {
    handleItemClick: (item: DockItem, rect?: DOMRect) => void;
    handleHoverOpenFolder: (item: DockItem, folder: DockItem) => void;
    openFolder: DockItem | undefined;
}

// ============================================================================
// Provider 实现
// ============================================================================

export const DockProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    // 从 SpacesContext 获取当前空间的 apps
    const { currentSpace, updateSpaceApps } = useSpaces();

    // 快捷方式只以 Space 中的 apps 为准。此前这里维护了一个镜像 state，再通过 effect
    // 与 Space 同步；当连续编辑/删除时，较晚到达的旧镜像可能把新结果覆盖掉。
    const dockItems = currentSpace.apps;
    const [searchEngines, setSearchEngines] = useState<SearchEngine[]>(() => {
        const savedList = storage.getSearchEngines();
        if (savedList && savedList.length > 0) return savedList;
        return [...SEARCH_ENGINES, ...storage.getCustomSearchEngines()];
    });
    const searchEnginesRef = React.useRef(searchEngines);
    searchEnginesRef.current = searchEngines;
    const [selectedSearchEngine, setSelectedSearchEngineState] = useState<SearchEngine>(() => {
        const savedList = storage.getSearchEngines();
        const initialList = savedList && savedList.length > 0
            ? savedList
            : [...SEARCH_ENGINES, ...storage.getCustomSearchEngines()];
        const saved = storage.getSearchEngine();
        if (saved) {
            const matched = initialList.find(engine => engine.id === saved.id);
            if (matched) return matched;
        }
        return initialList[0] ?? DEFAULT_SEARCH_ENGINE;
    });

    // UI 状态 (中频变化)
    const [isEditMode, setIsEditModeState] = useState(false);
    const [openFolderId, setOpenFolderIdState] = useState<string | null>(null);
    const [folderAnchor, setFolderAnchor] = useState<DOMRect | null>(null);
    const [draggingItem, setDraggingItemState] = useState<DockItem | null>(null);
    const [dragTarget, setDragTarget] = useState<'dock' | 'folder' | null>(null);
    const dockItemsRef = React.useRef(dockItems);
    dockItemsRef.current = dockItems;
    const draggingItemRef = React.useRef<DockItem | null>(null);
    const folderHitAreaRef = React.useRef<{ element: Element; rect: DOMRect } | null>(null);

    const setDraggingItem = useCallback((item: DockItem | null) => {
        draggingItemRef.current = item;
        const folder = document.querySelector('[data-folder-view="true"]');
        folderHitAreaRef.current = item && folder ? { element: folder, rect: folder.getBoundingClientRect() } : null;
        setDraggingItemState(item);
        setDragTarget(item ? (dockItemsRef.current.some(candidate => candidate.id === item.id) ? 'dock' : 'folder') : null);
    }, []);

    // Both containers use this decision. Retain the original folder bounds while
    // its size animates, so the surface cannot move out from under the pointer.
    const updateDragTarget = useCallback((x: number, y: number) => {
        const item = draggingItemRef.current;
        if (!item) return null;
        const folder = document.querySelector('[data-folder-view="true"]');
        if (folder && folderHitAreaRef.current?.element !== folder) {
            folderHitAreaRef.current = { element: folder, rect: folder.getBoundingClientRect() };
        }
        const overFolder = item.type !== 'folder' && folder && (
            isPointInRect(x, y, folder.getBoundingClientRect()) ||
            (folderHitAreaRef.current && isPointInRect(x, y, folderHitAreaRef.current.rect))
        );
        const dock = document.querySelector('[data-dock-container="true"]');
        const overDock = Boolean(dock && isPointInRect(x, y, dock.getBoundingClientRect(), DOCK_DRAG_BUFFER));
        const target = overFolder ? 'folder' : overDock ? 'dock' : null;
        setDragTarget(target);
        return target;
    }, []);
    // 所有写入直接更新发起操作时所在的 Space。这样异步图标获取完成或切换 Space
    // 时，也不会把过期列表同步回当前界面。
    const setDockItems: React.Dispatch<React.SetStateAction<DockItem[]>> = useCallback(
        (action) => {
            const targetSpaceId = currentSpace.id;
            updateSpaceApps(targetSpaceId, action);
        },
        [currentSpace.id, updateSpaceApps]
    );

    // 存储 openFolderId 的 ref 用于 handleItemDelete 以减少依赖
    const openFolderIdRef = React.useRef(openFolderId);
    useEffect(() => {
        openFolderIdRef.current = openFolderId;
    }, [openFolderId]);

    // 初始化: 只在首次安装时加载默认常用网站
    // 注意：这个 ref 确保默认数据只加载一次，新建空间不会自动填充
    const hasLoadedDefaultsRef = React.useRef(false);

    useEffect(() => {
        // 只在首次运行且当前空间为空时初始化默认数据
        // 使用 hasLoadedDefaultsRef 确保只加载一次
        if (
            !hasLoadedDefaultsRef.current &&
            currentSpace.apps.length === 0 &&
            dockItems.length === 0 &&
            currentSpace.name === 'Main' // 只在 Main 空间为空时加载默认数据
        ) {
            hasLoadedDefaultsRef.current = true;

            // 默认常用网站 - Main 空间
            const defaults: DockItem[] = [
                { id: 'bilibili', name: 'Bilibili', url: 'https://www.bilibili.com/', type: 'app' },
                { id: 'notion', name: 'Notion', url: 'https://www.notion.so/', type: 'app' },
                { id: 'notion-calendar', name: 'NotionCalendar', url: 'https://calendar.notion.so/', type: 'app' },
                { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app', type: 'app' },
                { id: 'jike', name: '即刻', url: 'https://web.okjike.com', type: 'app' },
                { id: 'behance', name: 'Behance', url: 'https://www.behance.net/', type: 'app' },
                { id: 'x', name: 'X', url: 'https://x.com/', type: 'app' },
                { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', type: 'app' },
                { id: 'claude', name: 'Claude', url: 'https://claude.ai/new', type: 'app' },
            ];

            // 为文件夹生成图标
            defaults.forEach(item => {
                if (item.type === 'folder' && item.items) {
                    item.icon = generateFolderIcon(item.items);
                }
            });
            setDockItems(defaults);

            // 异步获取默认项目的图标
            const fetchAllIcons = async (isMountedRef: React.MutableRefObject<boolean>) => {
                type IconUpdateResult =
                    | { id: string; icon: string; iconSmall?: boolean; isFolder?: undefined; subItems?: undefined }
                    | { id: string; isFolder: true; subItems: { id: string; icon: string; iconSmall?: boolean }[]; icon?: undefined }
                    | null;

                // 并行获取图标，但不立即更新状态
                const iconResults: IconUpdateResult[] = await Promise.all(defaults.map(async (item) => {
                    if (item.type === 'folder' && item.items) {
                        const updatedSubItems = await Promise.all(item.items.map(async (subItem) => {
                            if (subItem.url) {
                                try {
                                    const result = await fetchIcon(subItem.url);
                                    return { id: subItem.id, icon: result.url, iconSmall: result.iconSmall };
                                } catch (e) {
                                    return null;
                                }
                            }
                            return null;
                        }));

                        // 过滤出获取到图标的项目
                        const validSubUpdates: { id: string; icon: string; iconSmall?: boolean }[] = [];
                        for (const item of updatedSubItems) {
                            if (item !== null) {
                                validSubUpdates.push(item);
                            }
                        }

                        if (validSubUpdates.length > 0) {
                            return {
                                id: item.id,
                                isFolder: true as const,
                                subItems: validSubUpdates
                            };
                        }
                    } else if (item.url) {
                        try {
                            const result = await fetchIcon(item.url);
                            return { id: item.id, icon: result.url, iconSmall: result.iconSmall };
                        } catch (e) {
                            console.error(`Failed to fetch icon for ${item.name}`, e);
                        }
                    }
                    return null;
                }));

                // 过滤有效结果
                const updates = iconResults.filter((r): r is NonNullable<IconUpdateResult> => r !== null);

                if (!isMountedRef.current) return;

                // 安全更新: 仅更新图标，保留用户可能已做的操作（如排序、删除）
                setDockItems(prev => {
                    return prev.map(item => {
                        const update = updates.find(u => u && u.id === item.id);
                        if (!update) return item;

                        if (update.isFolder && item.type === 'folder' && item.items) {
                            // 更新文件夹内的图标
                            const newSubItems = item.items.map(subItem => {
                                const subUpdate = update.subItems?.find(su => su.id === subItem.id);
                                return subUpdate ? { ...subItem, icon: subUpdate.icon, iconSmall: subUpdate.iconSmall } : subItem;
                            });
                            return {
                                ...item,
                                items: newSubItems,
                                icon: generateFolderIcon(newSubItems) // 重新生成文件夹预览图
                            };
                        } else if (!update.isFolder && update.icon) {
                            // 更新 App 图标
                            return { ...item, icon: update.icon, iconSmall: update.iconSmall };
                        }
                        return item;
                    });
                });
            };

            const isMountedRef = { current: true };
            fetchAllIcons(isMountedRef);

            return () => {
                isMountedRef.current = false;
            };
        }

    }, []); // 仅首次运行

    // 保存搜索引擎列表
    useEffect(() => {
        storage.saveSearchEngines(searchEngines);
    }, [searchEngines]);

    // 保存当前选中的搜索引擎 (dockItems 存储由 SpacesContext 管理)
    useEffect(() => {
        storage.saveSearchEngine(selectedSearchEngine);
    }, [selectedSearchEngine]);

    // 辅助函数: 检查并在需要时解散文件夹
    const checkAndDissolveFolderIfNeeded = useCallback((folderId: string, updatedItems: DockItem[]): DockItem[] => {
        const folder = updatedItems.find(i => i.id === folderId);
        if (!folder || folder.type !== 'folder' || !folder.items) return updatedItems;

        const folderIndex = updatedItems.findIndex(i => i.id === folderId);
        if (folderIndex === -1) return updatedItems;

        // 如果文件夹没有项目，完全移除它
        if (folder.items.length === 0) {
            return updatedItems.filter(i => i.id !== folderId);
        }

        // 如果文件夹恰好只有 1 个项目，解散并用该项目替换文件夹
        if (folder.items.length === 1) {
            const remainingItem = folder.items[0];
            const newItems = [...updatedItems];
            newItems[folderIndex] = remainingItem;
            return newItems;
        }

        return updatedItems;
    }, []);

    // ========================================================================
    // UI 操作 (中频)
    // ========================================================================

    const setIsEditMode = useCallback((value: boolean) => {
        setIsEditModeState(value);
    }, []);

    const setSelectedSearchEngine = useCallback((engine: SearchEngine) => {
        setSelectedSearchEngineState(engine);
    }, []);

    const addSearchEngine = useCallback((data: { name: string; url: string }): SearchEngine => {
        const newEngine: SearchEngine = {
            id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: data.name.trim(),
            url: data.url.trim(),
            isCustom: true,
        };
        setSearchEngines(prev => [...prev, newEngine]);
        return newEngine;
    }, []);

    const updateSearchEngine = useCallback((id: string, data: { name: string; url: string }) => {
        const nextName = data.name.trim();
        const nextUrl = data.url.trim();
        setSearchEngines(prev => prev.map(engine => (
            engine.id === id ? { ...engine, name: nextName, url: nextUrl } : engine
        )));
        setSelectedSearchEngineState(prev => (
            prev.id === id ? { ...prev, name: nextName, url: nextUrl } : prev
        ));
    }, []);

    const deleteSearchEngine = useCallback((id: string) => {
        const current = searchEnginesRef.current;
        if (current.length <= 1) return;
        const nextList = current.filter(engine => engine.id !== id);
        if (nextList.length === 0) return;
        setSearchEngines(nextList);
        setSelectedSearchEngineState(prev => (prev.id === id ? nextList[0] : prev));
    }, []);

    const moveSearchEngine = useCallback((id: string, direction: -1 | 1) => {
        setSearchEngines(prev => {
            const index = prev.findIndex(engine => engine.id === id);
            const targetIndex = index + direction;
            if (index === -1 || targetIndex < 0 || targetIndex >= prev.length) return prev;
            const next = [...prev];
            [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
            return next;
        });
    }, []);

    const resetSearchEngines = useCallback(() => {
        const builtInIds = new Set(SEARCH_ENGINES.map(engine => engine.id));
        const preservedCustom = searchEnginesRef.current.filter(engine => engine.isCustom && !builtInIds.has(engine.id));
        const nextList = [...SEARCH_ENGINES, ...preservedCustom];
        setSearchEngines(nextList);
        setSelectedSearchEngineState(prev => nextList.find(engine => engine.id === prev.id) ?? DEFAULT_SEARCH_ENGINE);
    }, []);

    const setOpenFolderId = useCallback((id: string | null) => {
        setOpenFolderIdState(id);
        if (!id) {
            setFolderAnchor(null);
        }
    }, []);

    // ========================================================================
    // 数据操作 (低频)
    // ========================================================================

    const handleItemDelete = useCallback((item: DockItem) => {
        if (window.confirm(`确定要删除 "${item.name}" 吗？${item.type === 'folder' ? '文件夹内的所有内容也将被删除。' : ''}`)) {
            setDockItems(prev => {
                const newItems = prev.filter((i) => i.id !== item.id);
                return newItems;
            });
            if (openFolderIdRef.current === item.id) {
                setOpenFolderIdState(null);
            }
        }
    }, [setDockItems]);

    const handleItemSave = useCallback((data: Partial<DockItem>, editingItem: DockItem | null) => {
        if (editingItem) {
            const updateItemRecursively = (items: DockItem[]): DockItem[] => {
                return items.map((item) => {
                    if (item.id === editingItem.id) {
                        return { ...item, ...data };
                    }
                    if (item.type === 'folder' && item.items) {
                        const updatedItems = updateItemRecursively(item.items);
                        return {
                            ...item,
                            items: updatedItems,
                            icon: generateFolderIcon(updatedItems),
                        };
                    }
                    return item;
                });
            };

            setDockItems(prev => updateItemRecursively(prev));
        } else {
            const newItem: DockItem = {
                id: `item-${Date.now()}`,
                name: data.name || '',
                url: data.url,
                icon: data.icon,
                iconSmall: data.iconSmall,
                type: 'app',
            };
            setDockItems(prev => [...prev, newItem]);
        }
    }, [setDockItems]);

    const handleItemsReorder = useCallback((items: DockItem[]) => {
        const updatedItems = items.map((item) => {
            if (item.type === 'folder' && item.items && item.items.length > 0) {
                return {
                    ...item,
                    icon: generateFolderIcon(item.items),
                };
            }
            return item;
        });
        setDockItems(updatedItems);
    }, [setDockItems]);

    const handleFolderItemsReorder = useCallback((folderId: string, items: DockItem[]) => {
        setDockItems(prev => prev.map((item) => {
            if (item.id === folderId && item.type === 'folder') {
                return {
                    ...item,
                    items,
                    icon: generateFolderIcon(items),
                };
            }
            return item;
        }));
    }, [setDockItems]);

    const handleFolderItemDelete = useCallback((folderId: string, item: DockItem) => {
        // 在 updater 之外判断是否会解散文件夹，避免 StrictMode 副作用嵌套
        const currentFolder = dockItemsRef.current.find(i => i.id === folderId);
        const remainingCount = currentFolder?.type === 'folder' && currentFolder.items
            ? currentFolder.items.filter(i => i.id !== item.id).length
            : -1;
        if (remainingCount >= 0 && remainingCount <= 1 && openFolderIdRef.current === folderId) {
            setOpenFolderIdState(null);
        }

        setDockItems(prev => {
            const folder = prev.find((i) => i.id === folderId);
            if (folder && folder.type === 'folder' && folder.items) {
                const newItems = folder.items.filter((i) => i.id !== item.id);

                let newDockItems = prev.map((i) => {
                    if (i.id === folderId) {
                        return {
                            ...i,
                            items: newItems,
                            icon: generateFolderIcon(newItems),
                        };
                    }
                    return i;
                });

                newDockItems = checkAndDissolveFolderIfNeeded(folderId, newDockItems);
                return newDockItems;
            }
            return prev;
        });
    }, [checkAndDissolveFolderIfNeeded, setDockItems]);

    const handleDragFromFolder = useCallback((item: DockItem, mousePosition: { x: number; y: number }) => {
        if (!openFolderId) return;

        // 在 updater 之外判断是否会解散文件夹，避免 StrictMode 副作用嵌套
        const currentFolder = dockItemsRef.current.find(i => i.id === openFolderId);
        if (currentFolder?.type === 'folder' && currentFolder.items) {
            const remainingCount = currentFolder.items.filter(i => i.id !== item.id).length;
            if (remainingCount <= 1) {
                setOpenFolderIdState(null);
            }
        }

        setDockItems(prev => {
            const folder = prev.find(i => i.id === openFolderId);
            if (!folder || folder.type !== 'folder' || !folder.items) return prev;

            const newFolderItems = folder.items.filter(i => i.id !== item.id);

            let newDockItems = prev.map(i => {
                if (i.id === openFolderId) {
                    return {
                        ...i,
                        items: newFolderItems,
                        icon: newFolderItems.length > 0 ? generateFolderIcon(newFolderItems) : undefined,
                    };
                }
                return i;
            });

            const updatedDockItems = checkAndDissolveFolderIfNeeded(openFolderId, newDockItems);

            const dockElement = document.querySelector('[data-dock-container="true"]');
            if (!dockElement) {
                const finalItems = [...updatedDockItems];
                const existingIdx = finalItems.findIndex(i => i.id === item.id);
                if (existingIdx !== -1) finalItems.splice(existingIdx, 1);
                finalItems.push(item);
                return finalItems;
            }

            const dockItemElements = Array.from(dockElement.querySelectorAll('[data-dock-item-wrapper="true"]'));
            let insertIndex = updatedDockItems.length;

            for (let i = 0; i < dockItemElements.length; i++) {
                const rect = dockItemElements[i].getBoundingClientRect();
                const element = dockItemElements[i] as HTMLElement;
                const transform = getComputedStyle(element).transform;
                const translation = transform === 'none' ? 0 : new DOMMatrix(transform).m41;
                const scaleRatio = element.offsetWidth > 0 ? rect.width / element.offsetWidth : 1;
                const centerX = rect.left - translation * scaleRatio + rect.width / 2;

                if (mousePosition.x < centerX) {
                    insertIndex = i;
                    break;
                }
            }

            let finalItems = updatedDockItems.filter(i => i.id !== item.id);
            insertIndex = Math.max(0, Math.min(insertIndex, finalItems.length));
            finalItems.splice(insertIndex, 0, item);

            return finalItems;
        });
    }, [openFolderId, checkAndDissolveFolderIfNeeded, setDockItems]);

    const handleDragToFolder = useCallback((item: DockItem, index?: number) => {
        if (!openFolderId || item.type === 'folder') return;

        setDockItems(prev => {
            const folder = prev.find(i => i.id === openFolderId);
            if (!folder || folder.type !== 'folder') return prev;

            const newFolderItems = (folder.items || []).filter(child => child.id !== item.id);
            newFolderItems.splice(Math.max(0, Math.min(index ?? newFolderItems.length, newFolderItems.length)), 0, item);

            return prev.map(i => {
                if (i.id === openFolderId) {
                    return {
                        ...i,
                        items: newFolderItems,
                        icon: generateFolderIcon(newFolderItems),
                    };
                }
                return i;
            }).filter(i => i.id !== item.id);
        });
    }, [openFolderId, setDockItems]);

    const handleDropOnFolder = useCallback((dragItem: DockItem, targetFolder: DockItem) => {
        if (targetFolder.type !== 'folder' || dragItem.id === targetFolder.id) return;

        let itemsToAdd: DockItem[] = [];
        if (dragItem.type === 'folder' && dragItem.items) {
            itemsToAdd = dragItem.items;
        } else {
            itemsToAdd = [dragItem];
        }

        setDockItems(prev => {
            return prev.map(item => {
                if (item.id === targetFolder.id) {
                    // 防止重复: 过滤掉已经存在于文件夹中的项目
                    const existingIds = new Set((item.items || []).map(i => i.id));
                    const uniqueItemsToAdd = itemsToAdd.filter(add => !existingIds.has(add.id));

                    const mergedItems = [...(item.items || []), ...uniqueItemsToAdd];
                    return {
                        ...item,
                        items: mergedItems,
                        icon: generateFolderIcon(mergedItems),
                    };
                }
                return item;
            }).filter(item => item.id !== dragItem.id);
        });
    }, [setDockItems]);

    // ========================================================================
    // Context Values (使用 useMemo 避免不必要的 Re-render)
    // ========================================================================

    const dataValue: DockDataContextType = useMemo(() => ({
        dockItems,
        selectedSearchEngine,
        searchEngines,
        setDockItems,
        setSelectedSearchEngine,
        addSearchEngine,
        updateSearchEngine,
        deleteSearchEngine,
        moveSearchEngine,
        resetSearchEngines,
        handleItemSave,
        handleItemsReorder,
        handleItemDelete,
        handleFolderItemsReorder,
        handleFolderItemDelete,
        handleDragFromFolder,
        handleDragToFolder,
        handleDropOnFolder,
    }), [
        dockItems,
        selectedSearchEngine,
        searchEngines,
        setDockItems,
        setSelectedSearchEngine,
        addSearchEngine,
        updateSearchEngine,
        deleteSearchEngine,
        moveSearchEngine,
        resetSearchEngines,
        handleItemSave,
        handleItemsReorder,
        handleItemDelete,
        handleFolderItemsReorder,
        handleFolderItemDelete,
        handleDragFromFolder,
        handleDragToFolder,
        handleDropOnFolder,
    ]);

    const uiValue: DockUIContextType = useMemo(() => ({
        isEditMode,
        openFolderId,
        folderAnchor,
        setIsEditMode,
        setOpenFolderId,
        setFolderAnchor,
    }), [
        isEditMode,
        openFolderId,
        folderAnchor,
        setIsEditMode,
        setOpenFolderId,
    ]);

    const dragValue: DockDragContextType = useMemo(() => ({
        draggingItem,
        setDraggingItem,
        dragTarget,
        updateDragTarget,
    }), [draggingItem, setDraggingItem, dragTarget, updateDragTarget]);

    return (
        <DockDataContext.Provider value={dataValue}>
            <DockUIContext.Provider value={uiValue}>
                <DockDragContext.Provider value={dragValue}>
                    {children}
                </DockDragContext.Provider>
            </DockUIContext.Provider>
        </DockDataContext.Provider>
    );
};

// ============================================================================
// Hooks
// ============================================================================

/**
 * 获取 Dock 数据状态 (低频变化)
 * 用于需要访问 dockItems、searchEngine 等数据的组件
 */
export const useDockData = () => {
    const context = useContext(DockDataContext);
    if (context === undefined) {
        throw new Error('useDockData must be used within a DockProvider');
    }
    return context;
};

/**
 * 获取 Dock UI 状态 (中频变化)
 * 用于需要访问 isEditMode、openFolderId 等 UI 状态的组件
 */
export const useDockUI = () => {
    const context = useContext(DockUIContext);
    if (context === undefined) {
        throw new Error('useDockUI must be used within a DockProvider');
    }
    return context;
};

/**
 * 获取 Dock 拖拽状态
 */
export const useDockDrag = () => {
    const context = useContext(DockDragContext);
    if (context === undefined) {
        throw new Error('useDockDrag must be used within a DockProvider');
    }
    return context;
};

/**
 * 获取完整的 Dock 上下文 (兼容层)
 * 组合 DockDataContext 和 DockUIContext，提供完整功能
 * 
 * 性能建议：如果组件只需要部分状态，建议使用 useDockData 或 useDockUI
 */
export const useDock = (): DockContextType => {
    const dataContext = useContext(DockDataContext);
    const uiContext = useContext(DockUIContext);
    const dragContext = useContext(DockDragContext);

    if (dataContext === undefined || uiContext === undefined || dragContext === undefined) {
        throw new Error('useDock must be used within a DockProvider');
    }

    const { openInNewTab } = useThemeData();

    // 组合操作 - 需要同时访问数据和 UI
    const handleItemClick = useCallback((item: DockItem, rect?: DOMRect) => {
        if (item.type === 'folder') {
            uiContext.setOpenFolderId(item.id);
            uiContext.setFolderAnchor(rect ?? null);
        } else if (item.url) {
            openSafeUrl(item.url, openInNewTab);
        }
    }, [uiContext, openInNewTab]);

    const handleHoverOpenFolder = useCallback((_item: DockItem, folder: DockItem) => {
        if (folder.type === 'folder') {
            uiContext.setOpenFolderId(folder.id);
        }
    }, [uiContext]);

    const openFolder = useMemo(() =>
        dataContext.dockItems.find((item) => item.id === uiContext.openFolderId),
        [dataContext.dockItems, uiContext.openFolderId]
    );

    return useMemo(() => ({
        ...dataContext,
        ...uiContext,
        ...dragContext,
        handleItemClick,
        handleHoverOpenFolder,
        openFolder,
    }), [dataContext, uiContext, dragContext, handleItemClick, handleHoverOpenFolder, openFolder]);
};
