import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Space, SpacesState, DockItem, createDefaultSpace } from '@/shared/types';
import { storage } from '@/shared/utils/storage';
import { SpaceExportData, MultiSpaceExportData, createSpaceFromImport, createSpacesFromMultiImport } from '@/features/spaces/utils/spaceExportImport';
import { prefetchIcons } from '@/features/dock/utils/iconCache';
import { ensureOfflineIcon, generateFolderIcon } from '@/features/dock/utils/iconFetcher';

function containsDockItem(items: DockItem[], itemId: string): boolean {
    return items.some(item =>
        item.id === itemId ||
        (item.type === 'folder' && item.items ? containsDockItem(item.items, itemId) : false)
    );
}

function extractDockItem(
    items: DockItem[],
    itemId: string
): { items: DockItem[]; extractedItem: DockItem | null } {
    for (let index = 0; index < items.length; index += 1) {
        const item = items[index];

        if (item.id === itemId) {
            return {
                items: [...items.slice(0, index), ...items.slice(index + 1)],
                extractedItem: item,
            };
        }

        if (item.type === 'folder' && item.items) {
            const nestedResult = extractDockItem(item.items, itemId);
            if (!nestedResult.extractedItem) continue;

            const nextItems = [...items];
            if (nestedResult.items.length === 0) {
                nextItems.splice(index, 1);
            } else if (nestedResult.items.length === 1) {
                nextItems[index] = nestedResult.items[0];
            } else {
                nextItems[index] = {
                    ...item,
                    items: nestedResult.items,
                    icon: generateFolderIcon(nestedResult.items),
                };
            }

            return {
                items: nextItems,
                extractedItem: nestedResult.extractedItem,
            };
        }
    }

    return { items, extractedItem: null };
}

// ============================================================================
// 数据层 Context 类型定义 (低频变化)
// ============================================================================

interface SpacesDataContextType {
    // 状态
    spaces: Space[];
    activeSpaceId: string;
    isSwitching: boolean;

    // 派生
    currentSpace: Space;
    currentIndex: number;
}

const SpacesDataContext = createContext<SpacesDataContextType | undefined>(undefined);

// ============================================================================
// 操作层 Context 类型定义 (几乎不变)
// ============================================================================

interface SpacesActionsContextType {
    switchToNextSpace: () => void;
    switchToSpace: (spaceId: string) => void;
    addSpace: (name?: string) => void;
    deleteSpace: (spaceId: string) => void;
    renameSpace: (spaceId: string, newName: string) => void;
    updateCurrentSpaceApps: (apps: DockItem[] | ((prev: DockItem[]) => DockItem[])) => void;
    /** 按指定空间 ID 更新 apps（异步操作安全，不受空间切换影响） */
    updateSpaceApps: (spaceId: string, apps: DockItem[] | ((prev: DockItem[]) => DockItem[])) => void;
    moveItemToSpace: (sourceSpaceId: string, targetSpaceId: string, itemId: string) => void;
    importSpace: (data: SpaceExportData) => Promise<Space>;
    importMultipleSpaces: (data: MultiSpaceExportData) => Promise<Space[]>;
    pinSpace: (spaceId: string) => void;
    setIsSwitching: (value: boolean) => void;
}

const SpacesActionsContext = createContext<SpacesActionsContextType | undefined>(undefined);

// ============================================================================
// 组合类型 (兼容层)
// ============================================================================

interface SpacesContextType extends SpacesDataContextType, SpacesActionsContextType { }

// ============================================================================
// Provider 实现
// ============================================================================

interface SpacesProviderProps {
    children: React.ReactNode;
}

export function SpacesProvider({ children }: SpacesProviderProps) {
    // 初始化状态（从 localStorage 读取，只调用一次）
    const [spacesState, setSpacesState] = useState<SpacesState>(() => {
        const loaded = storage.getSpaces();
        return loaded;
    });
    const [isSwitching, setIsSwitching] = useState(false);

    // 解构状态
    const { spaces, activeSpaceId } = spacesState;

    // 派生：当前空间
    const currentSpace = useMemo(() => {
        return spaces.find(s => s.id === activeSpaceId) || spaces[0];
    }, [spaces, activeSpaceId]);

    // 派生：当前索引（保护 activeSpaceId 异常时不会返回 -1）
    const currentIndex = useMemo(() => {
        const idx = spaces.findIndex(s => s.id === activeSpaceId);
        return idx >= 0 ? idx : 0;
    }, [spaces, activeSpaceId]);

    // 首次加载时预取所有空间的图标到内存缓存
    // 这样切换空间时图标已在缓存中，不需要重新从 IndexedDB 加载
    const hasPrefetchedRef = useRef(false);
    const isInitialMountRef = useRef(true);
    const spacesRef = useRef(spacesState);
    spacesRef.current = spacesState;
    const attemptedHydrationRef = useRef<Set<string>>(new Set());

    // 静默补全缺失或只有网址的图标：联网时把图标存进本地，断网也能显示。
    // 老用户已有的「网址型图标」也会在第一次联网时自动修复。
    const hydrateOfflineIcons = useCallback(async () => {
        if (!navigator.onLine) return;

        type Target = {
            spaceId: string;
            parentId?: string;
            itemId: string;
            url: string;
            icon?: string;
        };
        type Update = {
            spaceId: string;
            parentId?: string;
            itemId: string;
            fromIcon?: string;
            toIcon: string;
            iconSmall?: boolean;
        };

        const targets: Target[] = [];
        for (const space of spacesRef.current.spaces) {
            for (const item of space.apps) {
                if (item.type === 'folder') {
                    for (const sub of item.items || []) {
                        if (sub.url) {
                            targets.push({
                                spaceId: space.id,
                                parentId: item.id,
                                itemId: sub.id,
                                url: sub.url,
                                icon: sub.icon,
                            });
                        }
                    }
                } else if (item.url) {
                    targets.push({
                        spaceId: space.id,
                        itemId: item.id,
                        url: item.url,
                        icon: item.icon,
                    });
                }
            }
        }

        const updates: Update[] = [];
        await Promise.all(targets.map(async (target) => {
            const attemptKey = `${target.spaceId}:${target.itemId}:${target.icon || ''}`;
            if (attemptedHydrationRef.current.has(attemptKey)) return;
            attemptedHydrationRef.current.add(attemptKey);

            const result = await ensureOfflineIcon(target.url, target.icon);
            if (result) {
                updates.push({
                    spaceId: target.spaceId,
                    parentId: target.parentId,
                    itemId: target.itemId,
                    fromIcon: target.icon,
                    toIcon: result.icon,
                    iconSmall: result.iconSmall,
                });
            }
        }));

        if (updates.length === 0) return;

        const updateMap = new Map(updates.map(update => [
            `${update.spaceId}|${update.parentId || ''}|${update.itemId}`,
            update,
        ]));

        setSpacesState(prev => {
            const applyToItems = (items: DockItem[], spaceId: string, parentId?: string): DockItem[] => {
                let listChanged = false;
                const nextItems = items.map(item => {
                    const update = updateMap.get(`${spaceId}|${parentId || ''}|${item.id}`);
                    if (update) {
                        if (item.icon !== update.fromIcon) return item;
                        listChanged = true;
                        return { ...item, icon: update.toIcon, iconSmall: update.iconSmall };
                    }

                    if (!parentId && item.type === 'folder' && item.items) {
                        const newSubItems = applyToItems(item.items, spaceId, item.id);
                        if (newSubItems === item.items) return item;
                        listChanged = true;
                        return { ...item, items: newSubItems, icon: generateFolderIcon(newSubItems) };
                    }

                    return item;
                });
                return listChanged ? nextItems : items;
            };

            let changed = false;
            const nextSpaces = prev.spaces.map(space => {
                const apps = applyToItems(space.apps, space.id);
                if (apps === space.apps) return space;
                changed = true;
                return { ...space, apps };
            });

            return changed ? { ...prev, spaces: nextSpaces } : prev;
        });
    }, []);

    useEffect(() => {
        if (!hasPrefetchedRef.current) {
            hasPrefetchedRef.current = true;

            const allDomains: string[] = [];
            for (const space of spacesRef.current.spaces) {
                for (const item of space.apps) {
                    if (item.url) {
                        try { allDomains.push(new URL(item.url).hostname); } catch { /* ignore */ }
                    }
                    if (item.type === 'folder' && item.items) {
                        for (const sub of item.items) {
                            if (sub.url) {
                                try { allDomains.push(new URL(sub.url).hostname); } catch { /* ignore */ }
                            }
                        }
                    }
                }
            }

            if (allDomains.length > 0) {
                prefetchIcons(allDomains).catch(() => {});
            }

            hydrateOfflineIcons();
        }

        // 网络恢复后重试本轮失败的图标
        const handleOnline = () => {
            attemptedHydrationRef.current.clear();
            hydrateOfflineIcons();
        };
        window.addEventListener('online', handleOnline);
        return () => window.removeEventListener('online', handleOnline);
    }, [hydrateOfflineIcons]);

    // 快捷方式的编辑和删除是低频、用户明确触发的操作，应在状态提交后立即落盘。
    // 跳过首次挂载时的冗余写入（此时数据刚从 localStorage 读取）。
    useEffect(() => {
        if (isInitialMountRef.current) {
            isInitialMountRef.current = false;
            return;
        }
        storage.saveSpaces(spacesState);
    }, [spacesState]);

    // 跨标签页同步：其他标签页修改空间/快捷方式时同步更新状态
    useEffect(() => {
        const handleStorage = (e: StorageEvent) => {
            if (e.key === 'eclipsetab_spaces' && e.newValue) {
                setSpacesState(storage.getSpaces());
            }
        };
        window.addEventListener('storage', handleStorage);
        return () => window.removeEventListener('storage', handleStorage);
    }, []);

    // ============================================================================
    // 空间切换操作（通过 ref + 函数式更新保持引用完全稳定）
    // ============================================================================

    // 注意：Dock 动画会在退场前先调用 setIsSwitching(true)，120ms 后再调用 switchToNextSpace/switchToSpace。
    // 动画重入防抖已由 Dock 侧的 isSwitching 判断把关，此处不应再因 isSwitching 为 true 而拦截状态切换。
    const switchToNextSpace = useCallback(() => {
        setSpacesState(prev => {
            if (prev.spaces.length <= 1) return prev;
            const idx = prev.spaces.findIndex(s => s.id === prev.activeSpaceId);
            const safeIdx = idx >= 0 ? idx : 0;
            const nextSpace = prev.spaces[(safeIdx + 1) % prev.spaces.length];
            return {
                ...prev,
                activeSpaceId: nextSpace.id,
            };
        });
    }, []);

    const switchToSpace = useCallback((spaceId: string) => {
        setSpacesState(prev => {
            if (prev.activeSpaceId === spaceId) return prev;
            const targetSpace = prev.spaces.find(s => s.id === spaceId);
            if (!targetSpace) return prev;
            return {
                ...prev,
                activeSpaceId: spaceId,
            };
        });
    }, []);

    // ============================================================================
    // 空间管理操作
    // ============================================================================

    const addSpace = useCallback((name?: string) => {
        setSpacesState(prev => {
            const newSpace = createDefaultSpace(name || `Space ${prev.spaces.length + 1}`);
            return {
                ...prev,
                spaces: [...prev.spaces, newSpace],
                activeSpaceId: newSpace.id, // 自动跳转到新空间
            };
        });
    }, []);

    const deleteSpace = useCallback((spaceId: string) => {
        setSpacesState(prev => {
            if (prev.spaces.length <= 1) {
                console.warn('[SpacesContext] Cannot delete the last space');
                return prev;
            }

            const deleteIndex = prev.spaces.findIndex(s => s.id === spaceId);
            if (deleteIndex === -1) return prev;

            // 确定删除后要跳转到的空间
            let newActiveId = prev.activeSpaceId;
            if (spaceId === prev.activeSpaceId) {
                // 删除的是当前空间，跳转到上一个（如果是第一个则跳转到下一个）
                const newIndex = deleteIndex === 0 ? 1 : deleteIndex - 1;
                newActiveId = prev.spaces[newIndex].id;
            }

            return {
                ...prev,
                spaces: prev.spaces.filter(s => s.id !== spaceId),
                activeSpaceId: newActiveId,
            };
        });
    }, []);

    const renameSpace = useCallback((spaceId: string, newName: string) => {
        if (!newName.trim()) return;

        setSpacesState(prev => ({
            ...prev,
            spaces: prev.spaces.map(s =>
                s.id === spaceId ? { ...s, name: newName.trim() } : s
            ),
        }));
    }, []);

    // ============================================================================
    // 导入空间
    // ============================================================================

    const importSpace = useCallback(async (data: SpaceExportData) => {
        // createSpaceFromImport 现在是 async，会压缩图标
        const newSpace = await createSpaceFromImport(data, spacesRef.current.spaces);

        setSpacesState(prev => ({
            ...prev,
            spaces: [...prev.spaces, newSpace],
            activeSpaceId: newSpace.id, // 自动跳转到新导入的空间
        }));

        return newSpace;
    }, []);

    const importMultipleSpaces = useCallback(async (data: MultiSpaceExportData) => {
        // 创建多个空间
        const newSpaces = await createSpacesFromMultiImport(data, spacesRef.current.spaces);

        if (newSpaces.length > 0) {
            setSpacesState(prev => ({
                ...prev,
                spaces: [...prev.spaces, ...newSpaces],
                activeSpaceId: newSpaces[0].id, // 自动跳转到第一个导入的空间
            }));
        }

        return newSpaces;
    }, []);

    // ============================================================================
    // 置顶空间
    // ============================================================================

    const pinSpace = useCallback((spaceId: string) => {
        setSpacesState(prev => {
            const targetIndex = prev.spaces.findIndex(s => s.id === spaceId);
            if (targetIndex <= 0) return prev; // 已经在第一位或找不到

            const targetSpace = prev.spaces[targetIndex];
            const newSpaces = [
                targetSpace,
                ...prev.spaces.slice(0, targetIndex),
                ...prev.spaces.slice(targetIndex + 1),
            ];

            return {
                ...prev,
                spaces: newSpaces,
            };
        });
    }, []);

    // ============================================================================
    // Apps 更新（供 DockContext 调用）
    // ============================================================================

    const updateCurrentSpaceApps = useCallback((apps: DockItem[] | ((prev: DockItem[]) => DockItem[])) => {
        setSpacesState(prev => ({
            ...prev,
            spaces: prev.spaces.map(s =>
                s.id === prev.activeSpaceId
                    ? { ...s, apps: typeof apps === 'function' ? apps(s.apps) : apps }
                    : s
            ),
        }));
    }, []);

    const updateSpaceApps = useCallback((spaceId: string, apps: DockItem[] | ((prev: DockItem[]) => DockItem[])) => {
        setSpacesState(prev => ({
            ...prev,
            spaces: prev.spaces.map(s =>
                s.id === spaceId
                    ? { ...s, apps: typeof apps === 'function' ? apps(s.apps) : apps }
                    : s
            ),
        }));
    }, []);

    const moveItemToSpace = useCallback((sourceSpaceId: string, targetSpaceId: string, itemId: string) => {
        if (sourceSpaceId === targetSpaceId) return;

        setSpacesState(prev => {
            const sourceSpace = prev.spaces.find(space => space.id === sourceSpaceId);
            const targetSpace = prev.spaces.find(space => space.id === targetSpaceId);
            if (!sourceSpace || !targetSpace || containsDockItem(targetSpace.apps, itemId)) {
                return prev;
            }

            const result = extractDockItem(sourceSpace.apps, itemId);
            if (!result.extractedItem) return prev;

            return {
                ...prev,
                spaces: prev.spaces.map(space => {
                    if (space.id === sourceSpaceId) {
                        return { ...space, apps: result.items };
                    }
                    if (space.id === targetSpaceId) {
                        return { ...space, apps: [...space.apps, result.extractedItem!] };
                    }
                    return space;
                }),
            };
        });
    }, []);

    // ============================================================================
    // Context Values (分离数据和操作，减少重渲染)
    // ============================================================================

    const dataValue = useMemo<SpacesDataContextType>(() => ({
        spaces,
        activeSpaceId,
        isSwitching,
        currentSpace,
        currentIndex,
    }), [spaces, activeSpaceId, isSwitching, currentSpace, currentIndex]);

    const actionsValue = useMemo<SpacesActionsContextType>(() => ({
        switchToNextSpace,
        switchToSpace,
        addSpace,
        deleteSpace,
        renameSpace,
        updateCurrentSpaceApps,
        updateSpaceApps,
        moveItemToSpace,
        importSpace,
        importMultipleSpaces,
        pinSpace,
        setIsSwitching,
    }), [
        switchToNextSpace,
        switchToSpace,
        addSpace,
        deleteSpace,
        renameSpace,
        updateCurrentSpaceApps,
        updateSpaceApps,
        moveItemToSpace,
        importSpace,
        importMultipleSpaces,
        pinSpace,
    ]);

    return (
        <SpacesDataContext.Provider value={dataValue}>
            <SpacesActionsContext.Provider value={actionsValue}>
                {children}
            </SpacesActionsContext.Provider>
        </SpacesDataContext.Provider>
    );
}

// ============================================================================
// Hooks
// ============================================================================

/**
 * 获取 Spaces 数据状态 (低频变化)
 * 用于需要访问 spaces、currentSpace 等数据的组件
 */
export function useSpacesData(): SpacesDataContextType {
    const context = useContext(SpacesDataContext);
    if (!context) {
        throw new Error('useSpacesData must be used within a SpacesProvider');
    }
    return context;
}

/**
 * 获取 Spaces 操作方法 (几乎不变)
 * 用于只需要调用操作方法的组件
 */
export function useSpacesActions(): SpacesActionsContextType {
    const context = useContext(SpacesActionsContext);
    if (!context) {
        throw new Error('useSpacesActions must be used within a SpacesProvider');
    }
    return context;
}

/**
 * 获取完整的 Spaces Context (兼容层)
 * 组合 SpacesDataContext 和 SpacesActionsContext
 * 
 * 性能建议：如果组件只需要部分状态，建议使用 useSpacesData 或 useSpacesActions
 */
export function useSpaces(): SpacesContextType {
    const dataContext = useContext(SpacesDataContext);
    const actionsContext = useContext(SpacesActionsContext);

    if (!dataContext || !actionsContext) {
        throw new Error('useSpaces must be used within a SpacesProvider');
    }

    return useMemo(() => ({ ...dataContext, ...actionsContext }), [dataContext, actionsContext]);
}

/**
 * 仅获取当前空间数据（性能优化用）
 */
export function useCurrentSpace(): Space {
    const { currentSpace } = useSpacesData();
    return currentSpace;
}

/**
 * 仅获取空间切换状态（性能优化用）
 */
export function useSpaceSwitching(): {
    isSwitching: boolean;
    setIsSwitching: (value: boolean) => void;
} {
    const { isSwitching } = useSpacesData();
    const { setIsSwitching } = useSpacesActions();
    return useMemo(() => ({ isSwitching, setIsSwitching }), [isSwitching, setIsSwitching]);
}
