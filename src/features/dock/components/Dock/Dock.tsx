import React, { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from 'react';
import { DockItem as DockItemType } from '@/shared/types';
import { DockItem } from './DockItem';
import { AddIcon } from './AddIcon';
import { DockNavigator } from './DockNavigator';
import { SpaceSwitcher, SpaceSwitcherAnchor } from './SpaceSwitcher';
import { DockContextMenu } from './DockContextMenu';
import { SpaceManageMenu } from '@/features/spaces/components/Modal/SpaceManageMenu';
import { DragPreview } from '@/features/dock/components/DragPreview';

import { useDragAndDrop } from '@/features/dock/hooks/useDragAndDrop';
import { useDockDrag, useDockUI } from '@/features/dock/context/DockContext';
import { useSpaces } from '@/features/spaces/context/SpacesContext';
import { useLanguage } from '@/shared/context/LanguageContext';
import { beginUiInteraction } from '@/features/theme/utils/bgPerfMode';
import { generateFolderIcon } from '@/features/dock/utils/iconFetcher';
import {
    EASE_SWIFT,
    RETURN_ANIMATION_DURATION,
    SQUEEZE_ANIMATION_DURATION,
} from '@/shared/constants/layout';
import styles from './Dock.module.css';

interface DockProps {
    items: DockItemType[];
    isEditMode: boolean;
    onItemClick: (item: DockItemType, rect?: DOMRect) => void;
    onItemEdit: (item: DockItemType, rect?: DOMRect) => void;
    onItemDelete: (item: DockItemType) => void;
    onItemAdd: (rect?: DOMRect) => void;
    onItemsReorder: (items: DockItemType[]) => void;
    onDropToFolder?: (item: DockItemType, folder: DockItemType) => void;
    onDragToOpenFolder?: (item: DockItemType, index?: number) => void;
    onHoverOpenFolder?: (item: DockItemType, folder: DockItemType) => void;
    onLongPressEdit?: () => void;
    onWidthChange?: (width: number) => void;
    // 跨组件拖拽反馈
    externalDragItem?: DockItemType | null;
    onDragStart?: (item: DockItemType) => void;
    onDragEnd?: () => void;
}

const DockComponent: React.FC<DockProps> = ({
    items,
    isEditMode,
    onItemClick,
    onItemEdit,
    onItemDelete,
    onItemAdd,
    onItemsReorder,
    onDropToFolder,
    onDragToOpenFolder,
    onHoverOpenFolder,
    onLongPressEdit,
    onWidthChange,
    externalDragItem,
    onDragStart,
    onDragEnd,
}) => {
    const innerRef = useRef<HTMLDivElement>(null);
    const { dragTarget } = useDockDrag();
    const { setIsEditMode } = useDockUI();
    const { t } = useLanguage();

    // Focus Spaces 集成
    const {
        spaces,
        currentSpace,
        currentIndex,
        isSwitching,
        setIsSwitching,
        switchToNextSpace,
        switchToSpace,
        addSpace,
        renameSpace,
        deleteSpace,
        importSpace,
        importMultipleSpaces,
        pinSpace,
    } = useSpaces();

    // 动画阶段状态机: idle → exiting → hidden → entering → idle
    // hidden 阶段确保新 items 在入场动画开始前是隐藏的
    type AnimationPhase = 'idle' | 'exiting' | 'hidden' | 'entering';
    const [animationPhase, setAnimationPhase] = useState<AnimationPhase>('idle');

    // dockContent ref 用于宽度锁定
    const dockContentRef = useRef<HTMLDivElement>(null);
    const dragWidthRafRef = useRef<number | null>(null);
    const dragWidthTimeoutRef = useRef<number | null>(null);
    const switchTimersRef = useRef<number[]>([]);
    const switchRafsRef = useRef<number[]>([]);

    const clearSpaceSwitchTimers = useCallback(() => {
        switchTimersRef.current.forEach(id => window.clearTimeout(id));
        switchTimersRef.current = [];
        switchRafsRef.current.forEach(id => cancelAnimationFrame(id));
        switchRafsRef.current = [];
    }, []);

    useEffect(() => clearSpaceSwitchTimers, [clearSpaceSwitchTimers]);

    // 统一的空间切换动画执行器（支持按目标空间实际图标数量计算入场时长，并在卸载时安全清理）
    const runSpaceSwitchAnimation = useCallback((performSwitch: () => void, targetItemCount: number) => {
        clearSpaceSwitchTimers();

        const startWidth = dockContentRef.current
            ? dockContentRef.current.getBoundingClientRect().width
            : 0;

        if (dockContentRef.current && startWidth > 0) {
            dockContentRef.current.style.width = `${startWidth}px`;
        }

        setIsSwitching(true);
        setAnimationPhase('exiting');

        const EXIT_DURATION = 120;
        const ENTER_DURATION = 200;
        const STAGGER_DELAY = 15;
        const WIDTH_TRANSITION = 250;

        const t1 = window.setTimeout(() => {
            setAnimationPhase('hidden');
            performSwitch();

            const t2 = window.setTimeout(() => {
                setAnimationPhase('entering');

                if (dockContentRef.current) {
                    dockContentRef.current.style.width = '';
                    const targetWidth = dockContentRef.current.getBoundingClientRect().width;

                    if (startWidth > 0 && Math.abs(targetWidth - startWidth) > 1) {
                        const el = dockContentRef.current;
                        el.style.width = `${startWidth}px`;
                        el.classList.add(styles.widthTransition);

                        const raf1 = requestAnimationFrame(() => {
                            const raf2 = requestAnimationFrame(() => {
                                if (dockContentRef.current) {
                                    dockContentRef.current.style.width = `${targetWidth}px`;
                                    const t3 = window.setTimeout(() => {
                                        if (dockContentRef.current) {
                                            dockContentRef.current.style.width = '';
                                            dockContentRef.current.classList.remove(styles.widthTransition);
                                        }
                                    }, WIDTH_TRANSITION);
                                    switchTimersRef.current.push(t3);
                                }
                            });
                            switchRafsRef.current.push(raf2);
                        });
                        switchRafsRef.current.push(raf1);
                    }
                }

                const enterDuration = ENTER_DURATION + targetItemCount * STAGGER_DELAY;
                const t4 = window.setTimeout(() => {
                    setAnimationPhase('idle');
                    setIsSwitching(false);
                }, enterDuration);
                switchTimersRef.current.push(t4);
            }, 10);
            switchTimersRef.current.push(t2);
        }, EXIT_DURATION);
        switchTimersRef.current.push(t1);
    }, [clearSpaceSwitchTimers, setIsSwitching]);

    // 空间切换处理 - 包含宽度锁定和动画序列逻辑
    const handleSpaceSwitch = useCallback(() => {
        if (isSwitching || spaces.length <= 1) return;
        const nextSpace = spaces[(currentIndex + 1) % spaces.length];
        runSpaceSwitchAnimation(switchToNextSpace, nextSpace?.apps.length ?? items.length);
    }, [isSwitching, spaces, currentIndex, items.length, switchToNextSpace, runSpaceSwitchAnimation]);

    // 空间管理菜单状态
    const [showSpaceMenu, setShowSpaceMenu] = useState(false);
    const [spaceMenuAnchor, setSpaceMenuAnchor] = useState<DOMRect | null>(null);

    // SpaceSwitcher 快速切换器状态
    const [showSpaceSwitcher, setShowSpaceSwitcher] = useState(false);
    const [switcherAnchor, setSwitcherAnchor] = useState<SpaceSwitcherAnchor | null>(null);
    const navigatorRef = useRef<HTMLDivElement>(null);

    const handleNavigatorLongPress = useCallback(() => {
        if (spaces.length <= 1) return;
        const navRect = navigatorRef.current?.getBoundingClientRect() ?? null;
        const dockRect = innerRef.current?.getBoundingClientRect() ?? null;
        if (navRect && dockRect) {
            setSwitcherAnchor({
                rect: navRect,
                rightInset: dockRect.right - navRect.right,
                topInset: navRect.top - dockRect.top,
                dockHeight: dockRect.height,
            });
        } else {
            setSwitcherAnchor(null);
        }
        setShowSpaceSwitcher(true);
    }, [spaces.length]);

    const handleSpaceSwitcherSelect = useCallback((spaceId: string) => {
        if (spaceId === currentSpace.id || isSwitching) return;
        const targetSpace = spaces.find(s => s.id === spaceId);
        runSpaceSwitchAnimation(() => switchToSpace(spaceId), targetSpace?.apps.length ?? items.length);
    }, [isSwitching, currentSpace.id, spaces, items.length, switchToSpace, runSpaceSwitchAnimation]);

    const handleSpaceSwitcherClose = useCallback(() => {
        setShowSpaceSwitcher(false);
        setSwitcherAnchor(null);
    }, []);

    const handleSpaceContextMenu = useCallback((e: React.MouseEvent) => {
        setSpaceMenuAnchor((e.currentTarget as HTMLElement).getBoundingClientRect());
        setShowSpaceMenu(true);
    }, []);

    // Dock 图标右键菜单状态
    const [contextMenu, setContextMenu] = useState<{
        x: number;
        y: number;
        item: DockItemType;
        rect: DOMRect;
    } | null>(null);

    const handleItemContextMenu = useCallback((item: DockItemType, x: number, y: number, rect: DOMRect) => {
        setContextMenu({ x, y, item, rect });
    }, []);

    const {
        dragState,
        placeholderIndex,
        mergeTargetId,
        isPreMerge,
        itemRefs,
        dockRef,
        handleMouseDown,
        getItemTransform,
        dragElementRef,
    } = useDragAndDrop({
        items,
        isEditMode,
        onReorder: onItemsReorder,
        onDragToOpenFolder,
        onHoverOpenFolder: (item, folder) => {
            if (onHoverOpenFolder) onHoverOpenFolder(item, folder);
        },
        onDropToFolder,
        onMergeFolder: (item, target) => {
            if (target.type === 'folder') {
                const itemsToMerge = item.type === 'folder' && item.items ? item.items : [item];
                const newItems = items.map(i => {
                    if (i.id === target.id) {
                        const merged = [...(i.items || []), ...itemsToMerge];
                        return { ...i, items: merged, icon: generateFolderIcon(merged) };
                    }
                    return i;
                }).filter(i => i.id !== item.id);
                onItemsReorder(newItems);
            } else {
                const newFolder: DockItemType = {
                    id: `folder-${Date.now()}`,
                    name: 'Folder',
                    type: 'folder',
                    items: [target, item],
                };
                newFolder.icon = generateFolderIcon(newFolder.items!);
                const finalItems = items.map(i => (i.id === target.id ? newFolder : i)).filter(i => i.id !== item.id);
                onItemsReorder(finalItems);
            }
        },
        externalDragItem,
        onDragStart,
        onDragEnd,
    });

    const isInteracting = dragState.isDragging || dragState.isAnimatingReturn || !!externalDragItem;

    // Dock 图标拖拽期间通知动态背景降频，保障 60/120fps 丝滑跟手
    useEffect(() => {
        if (!isInteracting) return;
        return beginUiInteraction();
    }, [isInteracting]);

    // Flex content has an auto width, so transition it through measured pixel
    // values. Reading the current width before changing the target also makes
    // quick reversals continue from the live position.
    useLayoutEffect(() => {
        const element = dockContentRef.current;
        if (!element || (animationPhase !== 'idle' && !dragState.isAnimatingReturn)) return;

        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            element.classList.remove(styles.widthTransition);
            element.style.width = '';
            return;
        }

        if (dragWidthRafRef.current !== null) {
            cancelAnimationFrame(dragWidthRafRef.current);
            dragWidthRafRef.current = null;
        }
        if (dragWidthTimeoutRef.current !== null) {
            window.clearTimeout(dragWidthTimeoutRef.current);
            dragWidthTimeoutRef.current = null;
        }

        // Keep the pre-drop width while the drag preview is flying back. The
        // item is removed from `items` when the animation commits, so locking
        // this value here gives the next render a real start point to animate
        // from instead of letting flexbox jump directly to the shorter width.
        if (dragState.isAnimatingReturn) {
            element.classList.remove(styles.widthTransition);
            element.style.width = `${element.getBoundingClientRect().width}px`;
            return;
        }

        element.classList.remove(styles.widthTransition);
        const currentWidth = element.getBoundingClientRect().width;
        element.style.width = '';
        const targetWidth = element.getBoundingClientRect().width;

        if (Math.abs(targetWidth - currentWidth) < 1) {
            // The natural size is already reached. Keep the element auto-sized
            // so a cancelled transition cannot leave a stale pixel width behind.
            return;
        }

        element.style.width = `${currentWidth}px`;
        element.classList.add(styles.widthTransition);
        void element.offsetWidth;

        dragWidthRafRef.current = requestAnimationFrame(() => {
            dragWidthRafRef.current = null;
            if (!dockContentRef.current) return;
            dockContentRef.current.style.width = `${targetWidth}px`;
            dragWidthTimeoutRef.current = window.setTimeout(() => {
                if (!dockContentRef.current) return;
                dockContentRef.current.style.width = '';
                dockContentRef.current.classList.remove(styles.widthTransition);
                dragWidthTimeoutRef.current = null;
            }, RETURN_ANIMATION_DURATION);
        });

        return () => {
            if (dragWidthRafRef.current !== null) {
                cancelAnimationFrame(dragWidthRafRef.current);
                dragWidthRafRef.current = null;
            }
            if (dragWidthTimeoutRef.current !== null) {
                window.clearTimeout(dragWidthTimeoutRef.current);
                dragWidthTimeoutRef.current = null;
            }
        };
    }, [animationPhase, dragState.isAnimatingReturn, dragTarget, externalDragItem, placeholderIndex, items.length]);

    // ============================================================================
    // 性能优化: 缓存 transition 字符串，避免每次渲染创建新对象
    // ============================================================================
    const cachedTransitions = useMemo(() => ({
        normal: `transform ${SQUEEZE_ANIMATION_DURATION}ms ${EASE_SWIFT}`,
    }), []);

    // 生成 item wrapper 样式的辅助函数
    const getItemWrapperStyle = useCallback((
        index: number,
        isDraggingItem: boolean,
        translateX: number,
        interacting: boolean
    ): React.CSSProperties => {
        if (isDraggingItem) {
            return {
                '--stagger-index': index,
                width: dragTarget === 'dock' ? 'var(--icon-size)' : 0,
                minWidth: 0,
                marginRight: dragTarget === 'dock' ? 0 : 'calc(-1 * var(--spacing-gap-small))',
                overflow: 'hidden',
                transition: `width 200ms ${EASE_SWIFT}, margin-right 200ms ${EASE_SWIFT}`,
                opacity: 0,
                visibility: 'hidden',
                pointerEvents: 'none',
            } as React.CSSProperties;
        }

        // 正常状态
        return {
            '--stagger-index': index,
            transform: `translateX(${translateX}px)`,
            transition: interacting ? cachedTransitions.normal : 'none',
        } as React.CSSProperties;
    }, [cachedTransitions, dragTarget]);

    // 将 innerRef 与来自 hook 的 dockRef 同步
    useEffect(() => {
        if (innerRef.current) {
            (dockRef as any).current = innerRef.current;
        }
    }, [dockRef]);

    // 观察宽度变化
    useEffect(() => {
        if (!onWidthChange || !innerRef.current) return;
        const ro = new ResizeObserver(entries => {
            for (const entry of entries) {
                let w = 0;
                if (entry.borderBoxSize && entry.borderBoxSize.length > 0) {
                    w = Math.round(entry.borderBoxSize[0].inlineSize);
                } else {
                    w = Math.round(entry.contentRect.width);
                    if (entry.target instanceof HTMLElement) {
                        w = Math.round(entry.target.getBoundingClientRect().width);
                    }
                }
                onWidthChange(w);
            }
        });
        ro.observe(innerRef.current);
        return () => ro.disconnect();
    }, [onWidthChange]);

    return (
        <header ref={innerRef} className={`${styles.dock} ${isEditMode ? styles.editMode : ''}`}>
            <div ref={dockContentRef} className={styles.dockContent} data-dock-container="true">

                <div className={`${styles.editTools} ${isEditMode ? styles.visible : ''}`}>
                    <AddIcon onClick={rect => onItemAdd(rect)} />
                    <div className={styles.divider}>
                        <svg width="1" height="48" viewBox="0 0 1 48" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <line x1="0.5" y1="0" x2="0.5" y2="48" strokeWidth="1" />
                        </svg>
                    </div>
                </div>

                {/* 空 Dock 提示 - 当没有图标时显示 */}
                {items.length === 0 && (
                    <div className={styles.emptyHint}>
                        {t.dock.emptyHint}
                    </div>
                )}

                {items.map((item, index) => {
                    const isMergeTarget = mergeTargetId === item.id;
                    const isDragging = dragState.item?.id === item.id;

                    // 基于 Transform 的动画：计算水平偏移量实现平滑滑动
                    const translateX = getItemTransform(index);

                    // 空间切换动画类
                    let animationClass = '';
                    if (animationPhase === 'exiting') {
                        animationClass = styles.itemExiting;
                    } else if (animationPhase === 'hidden') {
                        animationClass = styles.itemHidden;
                    } else if (animationPhase === 'entering') {
                        animationClass = styles.itemEntering;
                    }

                    return (
                        <div
                            key={item.id}
                            ref={el => { itemRefs.current[index] = el; }}
                            className={`${styles.dockItemWrapper} ${isDragging ? styles.isBeingDragged : ''} ${animationClass}`}
                            data-dock-item-wrapper="true"
                            style={getItemWrapperStyle(index, isDragging, translateX, isInteracting)}
                        >
                            <DockItem
                                item={item}
                                isEditMode={isEditMode}
                                onClick={rect => onItemClick(item, rect)}
                                onEdit={rect => onItemEdit(item, rect)}
                                onDelete={() => onItemDelete(item)}
                                isDragging={isDragging}
                                staggerIndex={index}
                                isDropTarget={isMergeTarget}
                                isMergeTarget={isMergeTarget}
                                onLongPress={onLongPressEdit}
                                onMouseDown={e => handleMouseDown(e, item, index)}
                                onContextMenu={(x, y, rect) => handleItemContextMenu(item, x, y, rect)}
                            />
                        </div>
                    );
                })}
                {/* 右侧分隔线 - 需要跟随项目移动 */}
                <div
                    className={styles.divider}
                    style={{
                        transform: `translateX(${getItemTransform(items.length)}px)`,
                        transition: isInteracting
                            ? `transform ${SQUEEZE_ANIMATION_DURATION}ms ${EASE_SWIFT}`
                            : 'none',
                    }}
                >
                    <svg width="1" height="48" viewBox="0 0 1 48" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <line x1="0.5" y1="0" x2="0.5" y2="48" strokeWidth="1" />
                    </svg>
                </div>
                {/* Keep the spacer mounted so entering/leaving Dock can reverse smoothly. */}
                <div
                    aria-hidden="true"
                    className={styles.dragSpacer}
                    style={{
                        width: externalDragItem && dragTarget === 'dock' && placeholderIndex !== null ? 'var(--icon-size)' : 0,
                        marginLeft: externalDragItem && dragTarget === 'dock' && placeholderIndex !== null ? 0 : 'calc(-1 * var(--spacing-gap-small))',
                        transition: externalDragItem ? undefined : 'none',
                    }}
                />
            </div>
            {/* DockNavigator - 空间切换器，使用绝对定位始终靠右 */}
            <div
                ref={navigatorRef}
                className={`${styles.dockNavigator} ${animationPhase === 'exiting' || animationPhase === 'hidden' ? styles.navigatorTransitioning : ''} ${showSpaceSwitcher ? styles.navigatorHidden : ''}`}
            >
                <DockNavigator
                    currentSpace={currentSpace}
                    totalSpaces={spaces.length}
                    currentIndex={currentIndex}
                    onSwitch={handleSpaceSwitch}
                    onContextMenu={handleSpaceContextMenu}
                    onLongPress={handleNavigatorLongPress}
                    disabled={isSwitching}
                />
            </div>
            {/* SpaceSwitcher - 长按 Navigator 弹出的空间快速切换器 */}
            {showSpaceSwitcher && (
                <SpaceSwitcher
                    spaces={spaces}
                    onSelect={handleSpaceSwitcherSelect}
                    onClose={handleSpaceSwitcherClose}
                    anchor={switcherAnchor}
                    anchorContainerRef={innerRef}
                />
            )}
            <DragPreview
                isActive={dragState.isDragging || dragState.isAnimatingReturn}
                item={dragState.item}
                position={dragState.currentPosition}
                isAnimatingReturn={dragState.isAnimatingReturn}
                isEditMode={isEditMode}
                dragElementRef={dragElementRef}
                isPreMerge={isPreMerge}
            />
            {/* 空间管理菜单 */}
            <SpaceManageMenu
                isOpen={showSpaceMenu}
                anchorRect={spaceMenuAnchor}
                currentSpace={currentSpace}
                allSpaces={spaces}
                isLastSpace={spaces.length <= 1}
                onClose={() => setShowSpaceMenu(false)}
                onAdd={() => {
                    addSpace();
                    setShowSpaceMenu(false);
                }}
                onRename={(newName) => {
                    renameSpace(currentSpace.id, newName);
                    setShowSpaceMenu(false);
                }}
                onDelete={() => {
                    deleteSpace(currentSpace.id);
                    setShowSpaceMenu(false);
                }}
                onImport={(data) => {
                    importSpace(data);
                    setShowSpaceMenu(false);
                }}
                onImportMultiple={(data) => {
                    importMultipleSpaces(data);
                    setShowSpaceMenu(false);
                }}
                onPin={() => {
                    pinSpace(currentSpace.id);
                    setShowSpaceMenu(false);
                }}
                isFirstSpace={currentIndex === 0}
                isEditMode={isEditMode}
                onToggleEditMode={() => setIsEditMode(!isEditMode)}
            />
            {/* Dock 图标右键菜单 */}
            {contextMenu && (
                <DockContextMenu
                    x={contextMenu.x}
                    y={contextMenu.y}
                    item={contextMenu.item}
                    isEditMode={isEditMode}
                    onClose={() => setContextMenu(null)}
                    onEdit={() => onItemEdit(contextMenu.item, contextMenu.rect)}
                    onToggleEditMode={() => setIsEditMode(!isEditMode)}
                    onDelete={() => onItemDelete(contextMenu.item)}
                />
            )}
        </header>
    );
};

export const Dock = React.memo(DockComponent);
