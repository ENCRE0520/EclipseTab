import React, { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { useDockUI } from '@/features/dock/context/DockContext';
import { useZenShelf } from '@/features/shelf/context/ZenShelfContext';
import { useThemeData } from '@/features/theme/context/ThemeContext';
import { beginUiInteraction } from '@/features/theme/utils/bgPerfMode';
import { LinkCardMetadata, Sticker, IMAGE_MAX_WIDTH } from '@/shared/types';
import { compressStickerImageToBlob } from '@/features/theme/utils/imageCompression';
import { copyBlobToClipboard, createImageStickerImage, createTextStickerImage, downloadBlob } from '@/features/theme/utils/canvasUtils';
import { db } from '@/shared/utils/db';
import { useLanguage } from '@/shared/context/LanguageContext';
import { getFittedViewportScale, getViewportScale, setActiveViewportScale, StageContentBounds, StageItemBounds } from '@/features/shelf/utils/viewportScale';

// 贴纸图片 ID 前缀
const STICKER_IMG_PREFIX = 'stickerimg_';
import { StickerItem } from './StickerItem';
import { TextInput, TextInputHandle } from './TextInput';
import { ContextMenu } from './ContextMenu';
import { RecycleBin } from './RecycleBin';
import { RecycleBinModal } from './RecycleBinModal';
import styles from './ZenShelf.module.css';


// ============================================================================
// ZenShelf 主组件
// ============================================================================

interface ZenShelfProps {
    onOpenSettings?: (position: { x: number; y: number }) => void;
}

// UI 元素选择器 - 右键这些区域不会触发上下文菜单
const UI_SELECTORS = [
    '[data-dock-container]',
    '.dock',
    'header',
    '[class*="Searcher"]',
    '[class*="Modal"]',
    '[class*="Settings"]',
    '[class*="Editor"]',
    '[class*="FolderView"]',
    '[class*="textInputPopup"]',
    '[class*="contextMenu"]',
].join(', ');

const STICKER_EDGE_MARGIN = 20;

const clampStickerPositionToViewport = (
    x: number,
    y: number,
    stickerEl: HTMLElement,
    viewportScale: number
) => {
    const rect = stickerEl.getBoundingClientRect();
    const stickerWidth = rect.width / viewportScale;
    const stickerHeight = rect.height / viewportScale;
    const minX = STICKER_EDGE_MARGIN / viewportScale;
    const minY = STICKER_EDGE_MARGIN / viewportScale;
    const maxX = (window.innerWidth / viewportScale) - stickerWidth - minX;
    const maxY = (window.innerHeight / viewportScale) - stickerHeight - minY;

    return {
        x: maxX < minX ? Math.max(maxX, Math.min(minX, x)) : Math.max(minX, Math.min(maxX, x)),
        y: maxY < minY ? Math.max(maxY, Math.min(minY, y)) : Math.max(minY, Math.min(maxY, y)),
    };
};

const ZenShelfComponent: React.FC<ZenShelfProps> = ({ onOpenSettings }) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { stickers, selectedStickerId, addSticker, updateSticker, deleteSticker, selectSticker, bringToTop } = useZenShelf();
    const { isEditMode, setIsEditMode } = useDockUI();
    const { compressPastedImages, dockPosition } = useThemeData();
    const { t } = useLanguage();
    const [batchSelectedStickerIds, setBatchSelectedStickerIds] = useState<string[]>([]);
    const batchDragStartRef = useRef<Map<string, { x: number; y: number; el: HTMLElement | null }>>(new Map());

    const [textInputPos, setTextInputPos] = useState<{ x: number; y: number } | null>(null);
    const [contextMenu, setContextMenu] = useState<{
        x: number;
        y: number;
        type: 'background' | 'sticker';
        stickerId?: string;
    } | null>(null);

    const [isRecycleBinOpen, setIsRecycleBinOpen] = useState(false);

    // 舞台等比缩放比例（基于视口与当前内容包围盒弹性适配，绝不修改贴纸原始坐标）
    const [viewportScale, setViewportScale] = useState(() => {
        const initial = getViewportScale();
        setActiveViewportScale(initial);
        return initial;
    });
    const [editingSticker, setEditingSticker] = useState<Sticker | null>(null);
    const [isAnyDragging, setIsAnyDragging] = useState(false);
    const textInputRef = useRef<TextInputHandle>(null);

    // 使用 ref 持有最新状态，避免回调因 StickerItem 自定义 memo 比较而读取到旧闭包
    const stickersRef = useRef(stickers);
    stickersRef.current = stickers;
    const batchSelectedIdsRef = useRef(batchSelectedStickerIds);
    batchSelectedIdsRef.current = batchSelectedStickerIds;
    const viewportScaleRef = useRef(viewportScale);
    viewportScaleRef.current = viewportScale;
    const isAnyDraggingRef = useRef(isAnyDragging);
    isAnyDraggingRef.current = isAnyDragging;
    const editingStickerRef = useRef(editingSticker);
    editingStickerRef.current = editingSticker;
    const dockPositionRef = useRef(dockPosition);
    dockPositionRef.current = dockPosition;

    // 测量当前所有贴纸在逻辑坐标系下的包围盒，用于窄窗口防裁切与 Dock/搜索框避让
    const measureContentBounds = useCallback((currentScale: number): StageContentBounds | null => {
        const currentStickers = stickersRef.current;
        if (currentStickers.length === 0 || currentScale <= 0) return null;

        let maxX = 0;
        let maxY = 0;
        const items: StageItemBounds[] = [];

        currentStickers.forEach(sticker => {
            const el = document.querySelector<HTMLElement>(`[data-sticker-id="${sticker.id}"]`);
            if (!el) return;
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 && rect.height <= 0) return;

            const logicalRight = sticker.x + rect.width / currentScale;
            const logicalBottom = sticker.y + rect.height / currentScale;
            if (logicalRight > maxX) maxX = logicalRight;
            if (logicalBottom > maxY) maxY = logicalBottom;
            items.push({ x: sticker.x, y: sticker.y, right: logicalRight, bottom: logicalBottom });
        });

        return items.length > 0 ? { maxX, maxY, items } : null;
    }, []);

    const syncViewportScale = useCallback(() => {
        if (isAnyDraggingRef.current || editingStickerRef.current) return;
        const currentScale = viewportScaleRef.current;
        const bounds = measureContentBounds(currentScale);
        const dockZoneEl = document.querySelector<HTMLElement>('[data-ui-zone="bottom"]');
        const dockRect = dockZoneEl?.getBoundingClientRect() ?? null;
        const nextScale = getFittedViewportScale(bounds, window.innerWidth, window.innerHeight, {
            dockRect,
            dockPosition: dockPositionRef.current,
        });
        setActiveViewportScale(nextScale);
        if (Math.abs(nextScale - currentScale) > 0.002) {
            viewportScaleRef.current = nextScale;
            setViewportScale(nextScale);
        }
    }, [measureContentBounds]);

    // 贴纸增删改、拖拽结束、切换空间或 Dock 位置变更后同步舞台缩放
    useLayoutEffect(() => {
        syncViewportScale();
    }, [stickers, isAnyDragging, editingSticker, dockPosition, syncViewportScale]);

    // 监听窗口大小与搜索框/Dock 容器尺寸变化：合帧更新舞台等比缩放比例
    useEffect(() => {
        let resizeRafId: number | null = null;
        const scheduleSync = () => {
            if (resizeRafId !== null) return;
            resizeRafId = requestAnimationFrame(() => {
                resizeRafId = null;
                syncViewportScale();
            });
        };

        window.addEventListener('resize', scheduleSync, { passive: true });
        const dockZoneEl = document.querySelector<HTMLElement>('[data-ui-zone="bottom"]');
        const dockObserver = typeof ResizeObserver !== 'undefined' && dockZoneEl
            ? new ResizeObserver(scheduleSync)
            : null;
        if (dockObserver && dockZoneEl) {
            dockObserver.observe(dockZoneEl);
        }

        return () => {
            window.removeEventListener('resize', scheduleSync);
            dockObserver?.disconnect();
            if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
        };
    }, [syncViewportScale]);

    // 拖拽贴纸或打开文字编辑弹窗时通知背景 WebGL 让出 GPU 预算，保持交互 60/120fps 顺滑
    useEffect(() => {
        if (!isAnyDragging && !textInputPos) return;
        return beginUiInteraction();
    }, [isAnyDragging, textInputPos]);

    const handleStickerDragStart = useCallback(() => {
        setIsAnyDragging(true);
    }, []);

    const batchPreviewRafRef = useRef<number | null>(null);
    const batchPendingDeltaRef = useRef<{ activeStickerId: string; dx: number; dy: number } | null>(null);

    const handleStickerDragEnd = useCallback(() => {
        setIsAnyDragging(false);
        if (batchPreviewRafRef.current !== null) {
            cancelAnimationFrame(batchPreviewRafRef.current);
            batchPreviewRafRef.current = null;
        }
        batchPendingDeltaRef.current = null;
        batchDragStartRef.current.forEach(entry => {
            if (entry.el) entry.el.style.translate = '';
        });
        batchDragStartRef.current = new Map();
    }, []);

    const toggleBatchSelect = useCallback((sticker: Sticker) => {
        setBatchSelectedStickerIds(prev => (
            prev.includes(sticker.id)
                ? prev.filter(id => id !== sticker.id)
                : [...prev, sticker.id]
        ));
        selectSticker(null);
    }, [selectSticker]);

    const ensureBatchDragStart = useCallback(() => {
        if (batchDragStartRef.current.size > 0) return;

        const selectedSet = new Set(batchSelectedIdsRef.current);
        batchDragStartRef.current = new Map(
            stickersRef.current
                .filter(sticker => selectedSet.has(sticker.id) && !sticker.isPinned)
                .map(sticker => [
                    sticker.id,
                    {
                        x: sticker.x,
                        y: sticker.y,
                        el: document.querySelector<HTMLElement>(`[data-sticker-id="${sticker.id}"]`),
                    },
                ])
        );
    }, []);

    const previewBatchPosition = useCallback((activeStickerId: string, dx: number, dy: number) => {
        const selectedIds = batchSelectedIdsRef.current;
        if (!selectedIds.includes(activeStickerId) || selectedIds.length <= 1) return;

        ensureBatchDragStart();
        batchPendingDeltaRef.current = { activeStickerId, dx, dy };
        if (batchPreviewRafRef.current !== null) return;

        batchPreviewRafRef.current = requestAnimationFrame(() => {
            batchPreviewRafRef.current = null;
            const pending = batchPendingDeltaRef.current;
            if (!pending) return;
            const scale = viewportScaleRef.current;
            const tx = Math.round(pending.dx * scale);
            const ty = Math.round(pending.dy * scale);
            const currentIds = batchSelectedIdsRef.current;
            currentIds.forEach(id => {
                if (id === pending.activeStickerId) return;
                const stickerEl = batchDragStartRef.current.get(id)?.el;
                if (!stickerEl) return;
                stickerEl.style.translate = `${tx}px ${ty}px`;
            });
        });
    }, [ensureBatchDragStart]);

    const commitBatchPosition = useCallback((activeStickerId: string, dx: number, dy: number) => {
        const selectedIds = batchSelectedIdsRef.current;
        if (!selectedIds.includes(activeStickerId) || selectedIds.length <= 1) return;

        if (batchPreviewRafRef.current !== null) {
            cancelAnimationFrame(batchPreviewRafRef.current);
            batchPreviewRafRef.current = null;
        }
        const visualDx = batchPendingDeltaRef.current?.dx ?? dx;
        const visualDy = batchPendingDeltaRef.current?.dy ?? dy;
        batchPendingDeltaRef.current = null;

        ensureBatchDragStart();
        const scale = viewportScaleRef.current;
        selectedIds.forEach(id => {
            if (id === activeStickerId) return;

            const startEntry = batchDragStartRef.current.get(id);
            const stickerEl = startEntry?.el ?? document.querySelector<HTMLElement>(`[data-sticker-id="${id}"]`);
            if (!startEntry || !stickerEl) return;

            const nextPosition = {
                x: startEntry.x + dx,
                y: startEntry.y + dy,
            };
            const clampedPosition = clampStickerPositionToViewport(
                nextPosition.x,
                nextPosition.y,
                stickerEl,
                scale
            );

            updateSticker(id, {
                x: clampedPosition.x,
                y: clampedPosition.y,
            });

            const finalPxX = Math.round(clampedPosition.x * scale);
            const finalPxY = Math.round(clampedPosition.y * scale);
            const droppedPxX = Math.round(startEntry.x * scale) + Math.round(visualDx * scale);
            const droppedPxY = Math.round(startEntry.y * scale) + Math.round(visualDy * scale);
            const offsetX = droppedPxX - finalPxX;
            const offsetY = droppedPxY - finalPxY;

            stickerEl.style.left = `${finalPxX}px`;
            stickerEl.style.top = `${finalPxY}px`;
            stickerEl.style.translate = '';

            if (Math.abs(offsetX) > 1 || Math.abs(offsetY) > 1) {
                stickerEl.animate(
                    [
                        { translate: `${offsetX}px ${offsetY}px` },
                        { translate: '0px 0px' },
                    ],
                    {
                        duration: 350,
                        easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
                    }
                );
            }
        });
        setBatchSelectedStickerIds([]);
        batchDragStartRef.current = new Map();
    }, [ensureBatchDragStart, updateSticker]);

    const deleteBatchSelection = useCallback((activeStickerId: string) => {
        const selectedIds = batchSelectedIdsRef.current;
        const idsToDelete = selectedIds.includes(activeStickerId)
            ? selectedIds
            : [activeStickerId];

        idsToDelete.forEach(id => deleteSticker(id));
        setBatchSelectedStickerIds([]);
    }, [deleteSticker]);

    const clearAllStickers = useCallback(() => {
        if (stickers.length === 0) return;
        if (!window.confirm(t.contextMenu.clearAllStickersConfirm)) return;

        stickers.forEach(sticker => deleteSticker(sticker.id));
        setBatchSelectedStickerIds([]);
        selectSticker(null);
        setEditingSticker(null);
        setTextInputPos(null);
    }, [deleteSticker, selectSticker, stickers, t.contextMenu.clearAllStickersConfirm]);



    // 上下文菜单的全局右键处理程序
    useEffect(() => {
        const handleContextMenu = (e: MouseEvent) => {
            const target = e.target as HTMLElement;

            // 不在 UI 元素上显示
            if (target.closest(UI_SELECTORS)) {
                return;
            }

            // 事件委托优化: 使用 data-sticker-id 属性检测贴纸
            const stickerEl = target.closest('[data-sticker-id]') as HTMLElement;
            if (stickerEl) {
                e.preventDefault();
                const stickerId = stickerEl.dataset.stickerId;
                if (stickerId) {
                    setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        type: 'sticker',
                        stickerId,
                    });
                }
                return;
            }

            // 在背景上右键单击
            e.preventDefault();
            setContextMenu({
                x: e.clientX,
                y: e.clientY,
                type: 'background',
            });
        };

        document.addEventListener('contextmenu', handleContextMenu);
        return () => document.removeEventListener('contextmenu', handleContextMenu);
    }, []);

    useEffect(() => {
        const handleMouseDown = (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            if (e.shiftKey || target.closest(UI_SELECTORS) || target.closest('[data-sticker-id]')) {
                return;
            }

            setBatchSelectedStickerIds([]);
        };

        document.addEventListener('mousedown', handleMouseDown);
        return () => document.removeEventListener('mousedown', handleMouseDown);
    }, []);

    useEffect(() => {
        const existingStickerIds = new Set(stickers.map(sticker => sticker.id));
        setBatchSelectedStickerIds(prev => {
            const next = prev.filter(id => existingStickerIds.has(id));
            return next.length === prev.length ? prev : next;
        });
    }, [stickers]);

    // 双击背景以快速添加贴纸
    useEffect(() => {
        const handleDoubleClick = (e: MouseEvent) => {
            const target = e.target as HTMLElement;

            if (target.closest(UI_SELECTORS)) {
                return;
            }

            // 事件委托优化: 使用 data-sticker-id 属性检测贴纸
            if (target.closest('[data-sticker-id]')) {
                return;
            }

            if (textInputPos) {
                return;
            }

            setTextInputPos({ x: e.clientX, y: e.clientY });
        };

        document.addEventListener('dblclick', handleDoubleClick);
        return () => document.removeEventListener('dblclick', handleDoubleClick);
    }, [textInputPos]);

    // 热键：Delete 键删除贴纸
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Delete' || e.key === 'Backspace') {
                const activeElement = document.activeElement;
                // Avoid deleting when typing in input
                if (activeElement?.tagName === 'INPUT' || activeElement?.tagName === 'TEXTAREA') {
                    return;
                }

                if (batchSelectedStickerIds.length > 0) {
                    batchSelectedStickerIds.forEach(id => deleteSticker(id));
                    setBatchSelectedStickerIds([]);
                    return;
                }

                if (selectedStickerId) {
                    deleteSticker(selectedStickerId);
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [batchSelectedStickerIds, selectedStickerId, deleteSticker]);

    // 处理图片文件选择
    const handleFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            // 画布显示始终使用压缩后的轻量版本以保证渲染流畅；
            // 当用户关闭压缩（选择保留原图）时，额外将未压缩原始 Blob 存入 originalData 供右键复制原图使用
            const compressedBlob = await compressStickerImageToBlob(file);
            const originalData = !compressPastedImages && compressedBlob !== file ? file : undefined;
            const id = `${STICKER_IMG_PREFIX}${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            await db.saveStickerImage({
                id,
                data: compressedBlob,
                ...(originalData ? { originalData } : {}),
            });

            // 使用临时 URL 计算图片尺寸
            const url = URL.createObjectURL(compressedBlob);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                const naturalW = img.width > 0 ? img.width : IMAGE_MAX_WIDTH;
                const naturalH = img.height > 0 ? img.height : IMAGE_MAX_WIDTH;
                const renderedW = Math.min(naturalW, IMAGE_MAX_WIDTH) * viewportScale;
                const renderedH = naturalH * (renderedW / naturalW);
                const x = (window.innerWidth / 2 - renderedW / 2) / viewportScale;
                const y = (window.innerHeight / 2 - renderedH / 2) / viewportScale;
                addSticker({
                    type: 'image',
                    content: id, // 存储 IndexedDB 引用 ID
                    x,
                    y,
                });
            };
            img.onerror = () => URL.revokeObjectURL(url);
            img.src = url;
        } catch (error) {
            console.error('Failed to save sticker image:', error);
        }

        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    }, [addSticker, compressPastedImages, viewportScale]);

    // 处理文本输入提交
    const handleTextSubmit = useCallback((content: string, style?: { color: string; textAlign: 'left' | 'center' | 'right'; fontSize: number }, hasCheckbox?: boolean, linkCard?: LinkCardMetadata, positionOffset = { x: 0, y: 0 }) => {
        if (editingSticker) {
            const nextHasCheckbox = hasCheckbox !== undefined ? hasCheckbox : editingSticker.hasCheckbox;
            updateSticker(editingSticker.id, {
                content,
                x: editingSticker.x + positionOffset.x / viewportScale,
                y: editingSticker.y + positionOffset.y / viewportScale,
                style: style ? {
                    color: style.color,
                    textAlign: style.textAlign,
                    fontSize: style.fontSize,
                } : editingSticker.style,
                hasCheckbox: nextHasCheckbox,
                isChecked: nextHasCheckbox ? editingSticker.isChecked : false,
                linkCard,
            });
        } else if (textInputPos) {
            addSticker({
                type: 'text',
                content,
                x: (textInputPos.x + positionOffset.x) / viewportScale,
                y: (textInputPos.y + positionOffset.y) / viewportScale,
                style: style ? {
                    color: style.color,
                    textAlign: style.textAlign,
                    fontSize: style.fontSize,
                } : undefined,
                hasCheckbox,
                isChecked: false,
                linkCard,
            });
        }
        setTextInputPos(null);
        setEditingSticker(null);
    }, [textInputPos, editingSticker, addSticker, updateSticker, viewportScale]);

    const handleTextCancel = useCallback(() => {
        setTextInputPos(null);
        setEditingSticker(null);
    }, []);

    const handleEditSticker = useCallback((sticker: Sticker) => {
        // 如果当前有编辑中的 TextInput，先保存它的内容
        if (textInputRef.current) {
            textInputRef.current.saveNow();
        }
        // 切换到新贴纸的编辑状态
        setEditingSticker(sticker);
        setTextInputPos({ x: sticker.x * viewportScale, y: sticker.y * viewportScale });
    }, [viewportScale]);

    // 处理粘贴 - 添加图片贴纸
    useEffect(() => {
        const handlePaste = async (e: ClipboardEvent) => {
            const activeElement = document.activeElement;
            if (activeElement?.tagName === 'INPUT' || activeElement?.tagName === 'TEXTAREA') {
                if (activeElement.closest('[class*="Searcher"]') || activeElement.closest('[class*="textInputPopup"]')) {
                    return;
                }
            }

            const items = e.clipboardData?.items;
            if (!items) return;

            for (const item of items) {
                if (item.type.startsWith('image/')) {
                    e.preventDefault();
                    const blob = item.getAsFile();
                    if (!blob) continue;

                    try {
                        // 画布显示始终使用压缩后的轻量版本以保证渲染流畅；
                        // 当用户关闭压缩（选择保留原图）时，额外将未压缩原始 Blob 存入 originalData 供右键复制原图使用
                        const compressedBlob = await compressStickerImageToBlob(blob);
                        const originalData = !compressPastedImages && compressedBlob !== blob ? blob : undefined;
                        const id = `${STICKER_IMG_PREFIX}${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
                        await db.saveStickerImage({
                            id,
                            data: compressedBlob,
                            ...(originalData ? { originalData } : {}),
                        });

                        const url = URL.createObjectURL(compressedBlob);
                        const img = new Image();
                        img.onload = () => {
                            URL.revokeObjectURL(url);
                            const naturalW = img.width > 0 ? img.width : IMAGE_MAX_WIDTH;
                            const naturalH = img.height > 0 ? img.height : IMAGE_MAX_WIDTH;
                            const renderedW = Math.min(naturalW, IMAGE_MAX_WIDTH) * viewportScale;
                            const renderedH = naturalH * (renderedW / naturalW);
                            const x = (window.innerWidth / 2 - renderedW / 2) / viewportScale;
                            const y = (window.innerHeight / 2 - renderedH / 2) / viewportScale;
                            addSticker({
                                type: 'image',
                                content: id, // 存储 IndexedDB 引用 ID
                                x,
                                y,
                            });
                        };
                        img.onerror = () => URL.revokeObjectURL(url);
                        img.src = url;
                    } catch (error) {
                        console.error('Failed to save pasted sticker image:', error);
                    }
                    break;
                }
            }
        };

        document.addEventListener('paste', handlePaste);
        return () => document.removeEventListener('paste', handlePaste);
    }, [addSticker, compressPastedImages, viewportScale]);

    return (
        <div
            className={`${styles.canvas} ${isEditMode ? styles.creativeMode : ''} ${isAnyDragging ? styles.dragging : ''}`}
        >
            {stickers
                .filter((sticker) => !editingSticker || sticker.id !== editingSticker.id)
                .map((sticker) => (
                    <StickerItem
                        key={sticker.id}
                        sticker={sticker}
                        isSelected={selectedStickerId === sticker.id}
                        isBatchSelected={batchSelectedStickerIds.includes(sticker.id)}
                        isCreativeMode={isEditMode}
                        onSelect={() => selectSticker(sticker.id)}
                        onToggleBatchSelect={() => toggleBatchSelect(sticker)}
                        onDelete={() => deleteSticker(sticker.id)}
                        onPositionChange={(x, y) => updateSticker(sticker.id, { x, y })}
                        onBatchPositionPreview={previewBatchPosition}
                        onBatchPositionCommit={commitBatchPosition}
                        onBatchDelete={deleteBatchSelection}
                        onStyleChange={(updates) => {
                            if (sticker.style) {
                                updateSticker(sticker.id, { style: { ...sticker.style, ...updates } });
                            }
                        }}
                        onBringToTop={() => bringToTop(sticker.id)}
                        onScaleChange={(scale) => {
                            updateSticker(sticker.id, { scale });
                        }}
                        onToggleCheckbox={() => {
                            updateSticker(sticker.id, { isChecked: !sticker.isChecked });
                        }}
                        isEditMode={isEditMode}
                        viewportScale={viewportScale}
                        onDoubleClick={() => {
                            if (sticker.type === 'text') {
                                handleEditSticker(sticker);
                            }
                        }}
                        onDragStart={handleStickerDragStart}
                        onDragEnd={handleStickerDragEnd}
                        onContentSizeReady={syncViewportScale}
                    />
                ))}

            {textInputPos && (
                <TextInput
                    ref={textInputRef}
                    key={editingSticker?.id || 'new'}
                    x={textInputPos.x}
                    y={textInputPos.y}
                    initialText={editingSticker?.content || ''}
                    initialStyle={editingSticker?.style}
                    initialHasCheckbox={editingSticker?.hasCheckbox}
                    initialIsChecked={editingSticker?.isChecked}
                    initialLinkCard={editingSticker?.linkCard}
                    onSubmit={handleTextSubmit}
                    onCancel={handleTextCancel}
                    viewportScale={viewportScale}
                />
            )}

            <RecycleBin
                isVisible={isAnyDragging}
                onClick={() => setIsRecycleBinOpen(true)}
            />

            <RecycleBinModal
                isOpen={isRecycleBinOpen}
                onClose={() => setIsRecycleBinOpen(false)}
            />

            {/* 上下文菜单 */}
            {contextMenu && (() => {
                const activeContextMenuSticker = contextMenu.stickerId
                    ? stickers.find(s => s.id === contextMenu.stickerId)
                    : null;

                return (
                    <ContextMenu
                        x={contextMenu.x}
                        y={contextMenu.y}
                        type={contextMenu.type}
                        stickerId={contextMenu.stickerId}
                        isImageSticker={activeContextMenuSticker?.type === 'image'}
                        isWidgetSticker={activeContextMenuSticker?.type === 'widget'}
                        onClose={() => setContextMenu(null)}
                        onAddSticker={() => {
                            setTextInputPos({ x: contextMenu.x, y: contextMenu.y });
                        }}
                        onUploadImage={() => {
                            fileInputRef.current?.click();
                        }}
                        onToggleEditMode={() => {
                            setIsEditMode(!isEditMode);
                        }}
                        isEditMode={isEditMode}
                        onEditSticker={() => {
                            if (activeContextMenuSticker) {
                                handleEditSticker(activeContextMenuSticker);
                            }
                        }}
                        onDeleteSticker={() => {
                            if (contextMenu.stickerId) {
                                deleteSticker(contextMenu.stickerId);
                            }
                        }}
                        onCopyImage={async () => {
                            if (activeContextMenuSticker && activeContextMenuSticker.type === 'image') {
                                try {
                                    if (activeContextMenuSticker.content.startsWith('data:')) {
                                        const response = await fetch(activeContextMenuSticker.content);
                                        await copyBlobToClipboard(await response.blob());
                                        return;
                                    }
                                    // 从 IndexedDB 获取图片 Blob：若保留了未压缩原图则优先复制原图
                                    const item = await db.getStickerImage(activeContextMenuSticker.content);
                                    if (item) {
                                        await copyBlobToClipboard(item.originalData ?? item.data);
                                    }
                                } catch (error) {
                                    console.error('Failed to copy image:', error);
                                }
                            }
                        }}
                        onExportImage={async () => {
                            if (activeContextMenuSticker && activeContextMenuSticker.type === 'text') {
                                try {
                                    const blob = await createTextStickerImage(activeContextMenuSticker);
                                    if (blob) {
                                        downloadBlob(blob, `sticker-${Date.now()}.png`);
                                    }
                                } catch (error) {
                                    console.error('Failed to export sticker:', error);
                                }
                            }
                        }}
                        onCopyText={() => {
                            if (activeContextMenuSticker && activeContextMenuSticker.type === 'text') {
                                navigator.clipboard.writeText(activeContextMenuSticker.content);
                            }
                        }}
                        onExportImageSticker={async () => {
                            if (activeContextMenuSticker && activeContextMenuSticker.type === 'image') {
                                try {
                                    // 从 IndexedDB 加载图片后导出
                                    const item = await db.getStickerImage(activeContextMenuSticker.content);
                                    if (item) {
                                        const blobUrl = URL.createObjectURL(item.data);
                                        const stickerWithUrl = { ...activeContextMenuSticker, content: blobUrl };
                                        const blob = await createImageStickerImage(stickerWithUrl);
                                        URL.revokeObjectURL(blobUrl);
                                        if (blob) {
                                            downloadBlob(blob, `sticker-${Date.now()}.png`);
                                        }
                                    }
                                } catch (error) {
                                    console.error('Failed to export image sticker:', error);
                                }
                            }
                        }}
                        onOpenSettings={() => {
                            if (contextMenu) {
                                onOpenSettings?.({ x: contextMenu.x, y: contextMenu.y });
                            }
                        }}
                        onClearAllStickers={clearAllStickers}
                        isPinned={activeContextMenuSticker?.isPinned}
                        onTogglePin={() => {
                            if (contextMenu.stickerId && activeContextMenuSticker) {
                                updateSticker(contextMenu.stickerId, { isPinned: !activeContextMenuSticker.isPinned });
                            }
                        }}
                    />
                );
            })()}

            {/* 用于图片上传的隐藏文件输入框 */}
            <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.svg"
                style={{ display: 'none' }}
                onChange={handleFileChange}
            />
        </div>
    );
};

export const ZenShelf = React.memo(ZenShelfComponent);
