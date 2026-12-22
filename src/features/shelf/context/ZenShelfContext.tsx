import React, { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { Sticker, StickerInput, DEFAULT_TEXT_STYLE } from '@/shared/types';
import { storage } from '@/shared/utils/storage';
import { db } from '@/shared/utils/db';

// 防抖保存延迟 (ms)
const SAVE_DEBOUNCE_MS = 500;

// ============================================================================
// Context 类型定义（拆分 Data 与 Actions，避免仅调用操作的小组件随贴纸移动重渲染）
// ============================================================================

interface ZenShelfDataContextType {
    stickers: Sticker[];
    deletedStickers: Sticker[];
    selectedStickerId: string | null;
}

interface ZenShelfActionsContextType {
    addSticker: (input: StickerInput) => void;
    updateSticker: (id: string, updates: Partial<Sticker>) => void;
    deleteSticker: (id: string) => void;
    selectSticker: (id: string | null) => void;
    bringToTop: (id: string) => void;
    restoreSticker: (sticker: Sticker) => void;
    permanentlyDeleteSticker: (id: string) => void;
    clearRecycleBin: () => void;
}

type ZenShelfContextType = ZenShelfDataContextType & ZenShelfActionsContextType;

const ZenShelfDataContext = createContext<ZenShelfDataContextType | undefined>(undefined);
const ZenShelfActionsContext = createContext<ZenShelfActionsContextType | undefined>(undefined);

// ============================================================================
// 辅助函数
// ============================================================================

/**
 * 生成 UUID
 */
const generateId = (): string => {
    return `sticker-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
};

// ============================================================================
// Provider 实现
// ============================================================================

export const ZenShelfProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    // 状态初始化：从 localStorage 加载
    const [stickers, setStickers] = useState<Sticker[]>(() => storage.getStickers());
    const [deletedStickers, setDeletedStickers] = useState<Sticker[]>(() => storage.getDeletedStickers());
    const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);

    // 同步 refs（避免在 setState updater 内触发跨状态副作用，兼容 React 18 StrictMode）
    const stickersRef = useRef<Sticker[]>(stickers);
    stickersRef.current = stickers;
    const deletedStickersRef = useRef<Sticker[]>(deletedStickers);
    deletedStickersRef.current = deletedStickers;

    // 防抖保存 refs
    const deletedStickersSaveTimeoutRef = useRef<number>();
    const hasPendingDeletedSaveRef = useRef(false);
    const isInitialDeletedMountRef = useRef(true);

    // Commit before the user can close/reload the tab after starting a timer.
    // Dragging is already committed on release; ticking never writes sticker state.
    useLayoutEffect(() => {
        storage.saveStickers(stickers);
    }, [stickers]);

    useEffect(() => {
        const receiveStickers = (event: StorageEvent) => {
            if (event.storageArea === localStorage && event.key === 'EclipseTab_stickers') {
                setStickers(storage.getStickers());
            } else if (event.storageArea === localStorage && event.key === 'EclipseTab_deletedStickers') {
                setDeletedStickers(storage.getDeletedStickers());
            }
        };
        window.addEventListener('storage', receiveStickers);
        return () => window.removeEventListener('storage', receiveStickers);
    }, []);

    // 持久化：deletedStickers 变化时防抖保存到 localStorage，并在页面隐藏/卸载前立即刷盘
    useEffect(() => {
        if (isInitialDeletedMountRef.current) {
            isInitialDeletedMountRef.current = false;
            return;
        }
        hasPendingDeletedSaveRef.current = true;
        if (deletedStickersSaveTimeoutRef.current) {
            clearTimeout(deletedStickersSaveTimeoutRef.current);
        }
        deletedStickersSaveTimeoutRef.current = window.setTimeout(() => {
            hasPendingDeletedSaveRef.current = false;
            storage.saveDeletedStickers(deletedStickersRef.current);
        }, SAVE_DEBOUNCE_MS);

        return () => {
            if (deletedStickersSaveTimeoutRef.current) {
                clearTimeout(deletedStickersSaveTimeoutRef.current);
            }
        };
    }, [deletedStickers]);

    useEffect(() => {
        const flushDeletedStickers = () => {
            if (!hasPendingDeletedSaveRef.current) return;
            hasPendingDeletedSaveRef.current = false;
            if (deletedStickersSaveTimeoutRef.current) {
                clearTimeout(deletedStickersSaveTimeoutRef.current);
                deletedStickersSaveTimeoutRef.current = undefined;
            }
            storage.saveDeletedStickers(deletedStickersRef.current);
        };
        window.addEventListener('pagehide', flushDeletedStickers);
        window.addEventListener('beforeunload', flushDeletedStickers);
        return () => {
            window.removeEventListener('pagehide', flushDeletedStickers);
            window.removeEventListener('beforeunload', flushDeletedStickers);
            flushDeletedStickers();
        };
    }, []);

    // ========================================================================
    // 数据迁移：将旧的 base64 图片贴纸迁移到 IndexedDB
    // ========================================================================
    useEffect(() => {
        if (storage.isStickerImagesMigrated()) return;

        const migrateStickers = async () => {
            try {
                // 迁移活跃贴纸
                const activeStickers = storage.getStickers();
                const deletedStickersList = storage.getDeletedStickers();
                let hasChanges = false;

                const migrateList = async (list: Sticker[]): Promise<Sticker[]> => {
                    const migrated = [...list];
                    for (let i = 0; i < migrated.length; i++) {
                        const s = migrated[i];
                        if (s.type === 'image' && s.content.startsWith('data:')) {
                            try {
                                // base64 转 Blob
                                const response = await fetch(s.content);
                                const blob = await response.blob();
                                const id = `stickerimg_migrated_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
                                await db.saveStickerImage({ id, data: blob });
                                migrated[i] = { ...s, content: id };
                                hasChanges = true;
                            } catch (err) {
                                console.warn('Failed to migrate sticker image:', s.id, err);
                            }
                        }
                    }
                    return migrated;
                };

                const migratedActive = await migrateList(activeStickers);
                const migratedDeleted = await migrateList(deletedStickersList);

                if (hasChanges) {
                    storage.saveStickers(migratedActive);
                    storage.saveDeletedStickers(migratedDeleted);
                    setStickers(migratedActive);
                    setDeletedStickers(migratedDeleted);
                }

                storage.markStickerImagesMigrated();
                console.log('Sticker image migration completed');
            } catch (error) {
                console.error('Sticker image migration failed:', error);
            }
        };

        migrateStickers();
    }, []); // 仅在首次挂载时执行
    // ========================================================================
    // 操作函数
    // ========================================================================

    const addSticker = useCallback((input: StickerInput) => {
        setStickers(prev => {
            // 计算下一个 zIndex (比当前最大值高 1)
            const maxZ = Math.max(...prev.map(s => s.zIndex || 1), 0);
            const newSticker: Sticker = {
                ...input,
                id: generateId(),
                zIndex: maxZ + 1,
                // 确保文字贴纸有默认样式
                style: input.type === 'text' ? (input.style || DEFAULT_TEXT_STYLE) : undefined,
            };
            return [...prev, newSticker];
        });
    }, []);

    const updateSticker = useCallback((id: string, updates: Partial<Sticker>) => {
        setStickers(prev => prev.map(sticker =>
            sticker.id === id ? { ...sticker, ...updates } : sticker
        ));
    }, []);

    const deleteSticker = useCallback((id: string) => {
        const stickerToDelete = stickersRef.current.find(s => s.id === id);
        if (!stickerToDelete) return;

        setStickers(prev => prev.filter(sticker => sticker.id !== id));

        setDeletedStickers(prevDeleted => {
            if (prevDeleted.some(s => s.id === stickerToDelete.id)) return prevDeleted;
            const newDeleted = [stickerToDelete, ...prevDeleted];
            // Limit to 30 items
            if (newDeleted.length > 30) {
                // 清理被截断的贴纸的 IndexedDB 图片数据
                const truncated = newDeleted.slice(30);
                const imageIds = truncated
                    .filter(s => s.type === 'image' && !s.content.startsWith('data:'))
                    .map(s => s.content);
                if (imageIds.length > 0) {
                    db.removeStickerImages(imageIds).catch(console.error);
                }
                return newDeleted.slice(0, 30);
            }
            return newDeleted;
        });

        // 如果删除的是选中的贴纸，取消选中
        setSelectedStickerId(prev => prev === id ? null : prev);
    }, []);

    const restoreSticker = useCallback((stickerToRestore: Sticker) => {
        // Remove from deleted
        setDeletedStickers(prev => prev.filter(s => s.id !== stickerToRestore.id));

        // Add back to active stickers (防止重复恢复相同 ID)
        setStickers(prev => {
            if (prev.some(s => s.id === stickerToRestore.id)) return prev;
            const maxZ = Math.max(...prev.map(s => s.zIndex || 1), 0);
            return [...prev, { ...stickerToRestore, zIndex: maxZ + 1 }];
        });
    }, []);

    const permanentlyDeleteSticker = useCallback((id: string) => {
        const sticker = deletedStickersRef.current.find(s => s.id === id);
        if (sticker && sticker.type === 'image' && !sticker.content.startsWith('data:')) {
            db.removeStickerImage(sticker.content).catch(console.error);
        }
        setDeletedStickers(prev => prev.filter(s => s.id !== id));
    }, []);

    const clearRecycleBin = useCallback(() => {
        const imageIds = deletedStickersRef.current
            .filter(s => s.type === 'image' && !s.content.startsWith('data:'))
            .map(s => s.content);
        if (imageIds.length > 0) {
            db.removeStickerImages(imageIds).catch(console.error);
        }
        setDeletedStickers([]);
    }, []);

    const bringToTop = useCallback((id: string) => {
        setStickers(prev => {
            const target = prev.find(s => s.id === id);
            if (!target) return prev;
            const targetZ = target.zIndex || 1;
            let maxOtherZ = 0;
            for (let i = 0; i < prev.length; i++) {
                if (prev[i].id === id) continue;
                const z = prev[i].zIndex || 1;
                if (z > maxOtherZ) maxOtherZ = z;
            }
            // 已严格位于最顶层时直接返回原引用，避免无意义重渲染和同步 localStorage 写入
            if (targetZ > maxOtherZ) return prev;
            return prev.map(sticker =>
                sticker.id === id ? { ...sticker, zIndex: maxOtherZ + 1 } : sticker
            );
        });
    }, []);

    const selectSticker = useCallback((id: string | null) => {
        setSelectedStickerId(id);
    }, []);

    // ========================================================================
    // Context 值
    // ========================================================================

    const dataValue: ZenShelfDataContextType = useMemo(() => ({
        stickers,
        deletedStickers,
        selectedStickerId,
    }), [stickers, deletedStickers, selectedStickerId]);

    const actionsValue: ZenShelfActionsContextType = useMemo(() => ({
        addSticker,
        updateSticker,
        deleteSticker,
        restoreSticker,
        permanentlyDeleteSticker,
        clearRecycleBin,
        selectSticker,
        bringToTop,
    }), [
        addSticker,
        updateSticker,
        deleteSticker,
        restoreSticker,
        permanentlyDeleteSticker,
        clearRecycleBin,
        selectSticker,
        bringToTop,
    ]);

    return (
        <ZenShelfDataContext.Provider value={dataValue}>
            <ZenShelfActionsContext.Provider value={actionsValue}>
                {children}
            </ZenShelfActionsContext.Provider>
        </ZenShelfDataContext.Provider>
    );
};

// ============================================================================
// Hooks
// ============================================================================

export const useZenShelfData = (): ZenShelfDataContextType => {
    const context = useContext(ZenShelfDataContext);
    if (context === undefined) {
        throw new Error('useZenShelfData must be used within a ZenShelfProvider');
    }
    return context;
};

export const useZenShelfActions = (): ZenShelfActionsContextType => {
    const context = useContext(ZenShelfActionsContext);
    if (context === undefined) {
        throw new Error('useZenShelfActions must be used within a ZenShelfProvider');
    }
    return context;
};

/**
 * 获取 Zen Shelf 上下文（兼容层）
 */
export const useZenShelf = (): ZenShelfContextType => {
    const data = useZenShelfData();
    const actions = useZenShelfActions();
    return useMemo(() => ({ ...data, ...actions }), [data, actions]);
};
