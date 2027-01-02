import React, { useState, useRef, useCallback, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { Sticker, IMAGE_MAX_WIDTH } from '@/shared/types';
import { FloatingToolbar } from './FloatingToolbar';
import { useThemeData } from '@/features/theme/context/ThemeContext';
import { beginUiInteraction } from '@/features/theme/utils/bgPerfMode';
import { db } from '@/shared/utils/db';
import { hasMarkdownLinks, splitTextWithLinks } from '@/shared/utils/markdownLinks';
import { openSafeUrl } from '@/shared/utils/url';
import checkIcon from '@/assets/icons/for-checkbox.svg';
import styles from './ZenShelf.module.css';
import { ResizeHandle } from './ResizeHandle';
import { ClockWidget } from './ClockWidget';
import { AnalogClockWidget } from './AnalogClockWidget';
import { ProductivityWidget } from './widgets/ProductivityWidget';
import type { ShakeClockHandle } from './widgets/ShakeClockWidget';

// ============================================================================
// 文字贴纸的主题感知颜色反转
// ============================================================================
const BLACK_COLOR = '#1C1C1E';
const WHITE_COLOR = '#FFFFFF';

/**
 * 在深色主题下反转黑/白颜色，以获得更好的可读性
 */
const getThemeAwareColor = (color: string, theme: string): string => {
    if (theme !== 'dark') return color;

    const upperColor = color.toUpperCase();
    if (upperColor === BLACK_COLOR.toUpperCase() || upperColor === '#1C1C1E') {
        return WHITE_COLOR;
    }
    if (upperColor === WHITE_COLOR.toUpperCase() || upperColor === '#FFF') {
        return BLACK_COLOR;
    }
    return color;
};

// ============================================================================
// UI 边界常量 - 贴纸不应放置的区域
// ============================================================================
const UI_ZONES = {
    // 底部区域 (Dock + Searcher) - 大约高度
    BOTTOM_MARGIN: 200,
    // 左上角设置区域
    TOP_LEFT: { width: 48, height: 48 },
    // 右上角编辑器区域
    TOP_RIGHT: { width: 48, height: 48 },
    // 距离边缘的最小边距
    EDGE_MARGIN: 20,
};

// ============================================================================
// StickerItem Component - 单个贴纸渲染
// ============================================================================

interface StickerItemProps {
    sticker: Sticker;
    isSelected: boolean;
    isBatchSelected?: boolean;
    isCreativeMode: boolean;
    onSelect: () => void;
    onToggleBatchSelect?: () => void;
    onDelete: () => void;
    onPositionChange: (x: number, y: number) => void;
    onBatchPositionPreview?: (activeStickerId: string, dx: number, dy: number) => void;
    onBatchPositionCommit?: (activeStickerId: string, dx: number, dy: number) => void;
    onBatchDelete?: (activeStickerId: string) => void;
    onStyleChange: (updates: Partial<Sticker['style']>) => void;
    onBringToTop: () => void;
    onScaleChange: (scale: number) => void;
    isEditMode?: boolean;
    viewportScale: number;
    onDoubleClick?: () => void;
    onDragStart?: () => void;
    onDragEnd?: () => void;
    onToggleCheckbox?: () => void;
    onContentSizeReady?: () => void;
}

const StickerItemComponent: React.FC<StickerItemProps> = ({
    sticker,
    isSelected,
    isBatchSelected = false,
    isCreativeMode,
    onSelect,
    onToggleBatchSelect,
    onDelete,
    onPositionChange,
    onBatchPositionPreview,
    onBatchPositionCommit,
    onBatchDelete,
    onStyleChange,
    onBringToTop,
    onScaleChange,
    isEditMode,
    viewportScale,
    onDoubleClick,
    onDragStart,
    onDragEnd,
    onToggleCheckbox,
    onContentSizeReady,
}) => {
    const { theme, openInNewTab } = useThemeData();
    const elementRef = useRef<HTMLDivElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [isResizing, setIsResizing] = useState(false);
    const [resizePreviewScale, setResizePreviewScale] = useState<number | null>(null);
    const [isDropDeleting, setIsDropDeleting] = useState(false);
    const [stickerRect, setStickerRect] = useState<DOMRect | null>(null);
    const dragStartRef = useRef<{ x: number; y: number; stickerX: number; stickerY: number } | null>(null);
    const shakeClockRef = useRef<ShakeClockHandle>(null);
    const shakeSampleRef = useRef({ x: 0, y: 0, time: 0, lastShake: -Infinity });
    const resizeStartRef = useRef<{ x: number; y: number; startScale: number } | null>(null);
    const [imageNaturalWidth, setImageNaturalWidth] = useState<number>(300);
    // 图片贴纸的解析后 Blob URL
    const [resolvedImageUrl, setResolvedImageUrl] = useState<string | null>(null);
    const [isSvgImage, setIsSvgImage] = useState<boolean>(false);

    // 从 IndexedDB 加载图片贴纸数据
    useEffect(() => {
        if (sticker.type !== 'image') return;

        setIsSvgImage(false);

        // 如果 content 是 base64 数据（旧格式兼容），直接使用
        if (sticker.content.startsWith('data:')) {
            setIsSvgImage(sticker.content.startsWith('data:image/svg+xml'));
            setResolvedImageUrl(sticker.content);
            return;
        }

        let url: string | null = null;
        let cancelled = false;

        db.getStickerImage(sticker.content).then(item => {
            if (cancelled) return;
            if (item) {
                setIsSvgImage(item.data.type === 'image/svg+xml');
                url = URL.createObjectURL(item.data);
                setResolvedImageUrl(url);
            }
        });

        return () => {
            cancelled = true;
            if (url) URL.revokeObjectURL(url);
        };
    }, [sticker.type, sticker.content]);

    // 物理效果 Refs
    const physicsRef = useRef({
        rotation: 0,
        targetRotation: 0,
        lastX: 0,
    });
    const isDraggingRef = useRef(false);
    const rafRef = useRef<number>();
    const cleaningTimerRef = useRef<ReturnType<typeof setTimeout>>();
    const bounceAnimRef = useRef<Animation | null>(null);
    const deleteTimerRef = useRef<ReturnType<typeof setTimeout>>();

    // 选中时更新矩形
    useEffect(() => {
        if (isSelected && elementRef.current) {
            setStickerRect(elementRef.current.getBoundingClientRect());
        } else {
            setStickerRect(null);
        }
    }, [isSelected, sticker.x, sticker.y]);

    // 物理动画循环
    const updatePhysics = useCallback(() => {
        const { rotation, targetRotation } = physicsRef.current;

        // 平滑插值旋转（弹簧效果）
        const diff = targetRotation - rotation;
        const nextRotation = rotation + diff * 0.15;

        physicsRef.current.rotation = nextRotation;

        if (elementRef.current) {
            elementRef.current.style.transform = `rotate(${nextRotation.toFixed(2)}deg)`;
        }

        // 如果正在拖拽或旋转尚未稳定，则继续循环
        if (isDraggingRef.current || Math.abs(diff) > 0.05 || Math.abs(nextRotation) > 0.05) {
            rafRef.current = requestAnimationFrame(updatePhysics);
        } else {
            // 稳定在精确的 0
            if (elementRef.current) {
                elementRef.current.style.transform = '';
            }
            physicsRef.current.rotation = 0;
            physicsRef.current.targetRotation = 0;
        }
    }, []);

    const handleMouseDown = (e: React.MouseEvent) => {
        // Prevent if clicking delete button or resize handle
        if ((e.target as HTMLElement).closest(`.${styles.deleteButton}`)) {
            return;
        }
        if ((e.target as HTMLElement).closest(`.${styles.resizeHandle}`)) {
            return;
        }
        if ((e.target as HTMLElement).closest(`.${styles.textStickerCheckbox}`)) {
            return;
        }

        if (e.shiftKey) {
            onToggleBatchSelect?.();
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        // 在创意模式下...
        if (isCreativeMode && !isEditMode) {
            onSelect();
        }

        // 点击/按下时置顶
        onBringToTop();

        // 如果贴纸已固定，且不是在删除或调整尺寸按钮上（上面已过滤），则不允许拖拽
        if (sticker.isPinned) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        // 若上一次边缘回弹尚未结束，立即取消以免干扰新一轮拖拽
        if (bounceAnimRef.current) {
            bounceAnimRef.current.cancel();
            bounceAnimRef.current = null;
        }

        // 开始拖拽
        setIsDragging(true);
        isDraggingRef.current = true;
        onDragStart?.();

        dragStartRef.current = {
            x: e.clientX,
            y: e.clientY,
            stickerX: sticker.x,
            stickerY: sticker.y,
        };
        if (shakeClockRef.current) {
            shakeSampleRef.current = { x: e.clientX, y: e.clientY, time: e.timeStamp, lastShake: -Infinity };
        }

        // 重置物理效果
        physicsRef.current.lastX = e.clientX;
        physicsRef.current.targetRotation = 0;

        // 开始动画循环
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(updatePhysics);

        e.preventDefault();
        e.stopPropagation();
    };

    // 具有 RAF 节流的拖拽效果
    useEffect(() => {
        if (!isDragging) return;

        let positionRafId: number | null = null;
        let pendingPosition: { x: number; y: number } | null = null;
        let pendingDeltaPx = { dx: 0, dy: 0 };
        let pendingPointer = { x: 0, y: 0 };
        let recycleBinEl: HTMLElement | null = document.getElementById('sticker-recycle-bin');

        const getRecycleBin = () => {
            if (!recycleBinEl || !recycleBinEl.isConnected) {
                recycleBinEl = document.getElementById('sticker-recycle-bin');
            }
            return recycleBinEl;
        };

        const handleMouseMove = (e: MouseEvent) => {
            if (!dragStartRef.current) return;

            const shakeClock = shakeClockRef.current;
            if (shakeClock) {
                const sample = shakeSampleRef.current;
                const elapsed = e.timeStamp - sample.time;
                if (elapsed >= 24) {
                    const dx = e.clientX - sample.x;
                    const dy = e.clientY - sample.y;
                    const duration = Math.min(elapsed, 48);
                    if (Math.hypot(dx, dy) > Math.max(18, duration * 0.85) && e.timeStamp - sample.lastShake > 180) {
                        shakeClock.shake(dx / duration, dy / duration);
                        sample.lastShake = e.timeStamp;
                    }
                    sample.x = e.clientX;
                    sample.y = e.clientY;
                    sample.time = e.timeStamp;
                }
            }

            const dx = e.clientX - dragStartRef.current.x;
            const dy = e.clientY - dragStartRef.current.y;

            // RAF 节流 - 保存待处理的位置更新
            // 将屏幕像素位移转换为原始坐标系
            pendingDeltaPx = { dx, dy };
            pendingPointer = { x: e.clientX, y: e.clientY };
            pendingPosition = {
                x: dragStartRef.current.stickerX + dx / viewportScale,
                y: dragStartRef.current.stickerY + dy / viewportScale,
            };
            onBatchPositionPreview?.(sticker.id, dx / viewportScale, dy / viewportScale);

            // 物理计算（立即执行，不影响物理动画流畅度）
            const moveDx = e.clientX - physicsRef.current.lastX;
            physicsRef.current.lastX = e.clientX;

            // 根据移动速度计算目标旋转角度
            const SENSITIVITY = 0.4;
            const MAX_ROTATION = 12;
            let target = -moveDx * SENSITIVITY;
            target = Math.max(-MAX_ROTATION, Math.min(MAX_ROTATION, target));
            physicsRef.current.targetRotation = target;

            if (positionRafId === null) {
                positionRafId = requestAnimationFrame(() => {
                    positionRafId = null;
                    // 拖拽期间使用 GPU 合成的独立 translate 属性，避免每帧触发 left/top 布局重排与 SVG 描边重绘
                    if (pendingPosition && elementRef.current) {
                        elementRef.current.style.translate = `${Math.round(pendingDeltaPx.dx)}px ${Math.round(pendingDeltaPx.dy)}px`;
                    }

                    // 将垃圾桶命中检测合帧至 rAF 内执行，彻底消除高频 mousemove 触发的强制同步回流
                    const recycleBin = getRecycleBin();
                    if (recycleBin && pendingPosition) {
                        const binRect = recycleBin.getBoundingClientRect();
                        const isOverBin = pendingPointer.x >= binRect.left &&
                            pendingPointer.x <= binRect.right &&
                            pendingPointer.y >= binRect.top &&
                            pendingPointer.y <= binRect.bottom;

                        if (isOverBin) {
                            recycleBin.classList.add(styles.dragOver);
                            if (elementRef.current) {
                                elementRef.current.classList.add(styles.deleting);
                                elementRef.current.classList.remove(styles.returningFromDelete);
                                if (cleaningTimerRef.current) clearTimeout(cleaningTimerRef.current);
                            }
                        } else {
                            if (elementRef.current && elementRef.current.classList.contains(styles.deleting)) {
                                elementRef.current.classList.remove(styles.deleting);
                                elementRef.current.classList.add(styles.returningFromDelete);

                                if (cleaningTimerRef.current) clearTimeout(cleaningTimerRef.current);
                                cleaningTimerRef.current = setTimeout(() => {
                                    if (elementRef.current) {
                                        elementRef.current.classList.remove(styles.returningFromDelete);
                                    }
                                }, 300);
                            }

                            recycleBin.classList.remove(styles.dragOver);
                        }
                    }
                });
            }
        };

        const finishDrag = (clientX?: number, clientY?: number) => {
            // 确保最终位置被更新
            if (positionRafId !== null) {
                cancelAnimationFrame(positionRafId);
                positionRafId = null;
            }

            // 获取贴纸元素边界以便进行重叠检测
            const stickerEl = elementRef.current;
            if (!stickerEl) {
                setIsDragging(false);
                isDraggingRef.current = false;
                dragStartRef.current = null;
                onDragEnd?.();
                return;
            }

            // 检查鼠标位置是否在垃圾桶内
            const recycleBin = getRecycleBin();
            if (recycleBin && clientX !== undefined && clientY !== undefined) {
                const binRect = recycleBin.getBoundingClientRect();
                const isOverBin = clientX >= binRect.left &&
                    clientX <= binRect.right &&
                    clientY >= binRect.top &&
                    clientY <= binRect.bottom;

                if (isOverBin) {
                    // Stop physics animation immediately to freeze rotation
                    if (rafRef.current) cancelAnimationFrame(rafRef.current);

                    // Trigger fade-out animation
                    setIsDropDeleting(true);
                    setIsDragging(false);
                    isDraggingRef.current = false;
                    dragStartRef.current = null;
                    onDragEnd?.();

                    // Actual delete after animation
                    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
                    deleteTimerRef.current = setTimeout(() => {
                        if (isBatchSelected) {
                            onBatchDelete?.(sticker.id);
                        } else {
                            onDelete();
                        }
                    }, 300);
                    return;
                }
            }

            // 从待处理或当前位置计算最终位置
            let finalX = pendingPosition?.x ?? sticker.x;
            let finalY = pendingPosition?.y ?? sticker.y;
            const windowWidth = window.innerWidth;
            const windowHeight = window.innerHeight;
            let needsAdjustment = false;

            // 获取贴纸尺寸（从当前元素近似得出）
            const stickerRect = stickerEl.getBoundingClientRect();
            const stickerWidth = stickerRect.width;
            const stickerHeight = stickerRect.height;

            // 计算贴纸屏幕边界
            const screenX = finalX * viewportScale;
            const screenY = finalY * viewportScale;
            const stickerScreenRect = {
                left: screenX,
                top: screenY,
                right: screenX + stickerWidth,
                bottom: screenY + stickerHeight,
            };

            // 检查矩形重叠的辅助函数
            const rectsOverlap = (r1: typeof stickerScreenRect, r2: DOMRect) => {
                return !(r1.right < r2.left || r1.left > r2.right ||
                    r1.bottom < r2.top || r1.top > r2.bottom);
            };

            // 检查与底部区域（Searcher + Dock 容器）的重叠
            const bottomZone = document.querySelector('[data-ui-zone="bottom"]');
            if (bottomZone) {
                const bottomRect = bottomZone.getBoundingClientRect();
                if (rectsOverlap(stickerScreenRect, bottomRect)) {
                    // 计算每个方向的最小逃逸距离
                    const escapeUp = stickerScreenRect.bottom - bottomRect.top + UI_ZONES.EDGE_MARGIN;
                    const escapeLeft = stickerScreenRect.right - bottomRect.left + UI_ZONES.EDGE_MARGIN;
                    const escapeRight = bottomRect.right - stickerScreenRect.left + UI_ZONES.EDGE_MARGIN;

                    // 检查向左/向右逃逸是否有效（贴纸不会超出屏幕）
                    const canEscapeLeft = (stickerScreenRect.left - escapeLeft) >= UI_ZONES.EDGE_MARGIN;
                    const canEscapeRight = (stickerScreenRect.right + escapeRight) <= (windowWidth - UI_ZONES.EDGE_MARGIN);

                    // 找到最小的有效逃逸距离
                    let minEscape = escapeUp;
                    let escapeDirection: 'up' | 'left' | 'right' = 'up';

                    if (canEscapeLeft && escapeLeft < minEscape) {
                        minEscape = escapeLeft;
                        escapeDirection = 'left';
                    }
                    if (canEscapeRight && escapeRight < minEscape) {
                        minEscape = escapeRight;
                        escapeDirection = 'right';
                    }

                    // 根据方向应用逃逸位移
                    switch (escapeDirection) {
                        case 'up':
                            finalY = (bottomRect.top - stickerHeight - UI_ZONES.EDGE_MARGIN) / viewportScale;
                            break;
                        case 'left':
                            finalX = (bottomRect.left - stickerWidth - UI_ZONES.EDGE_MARGIN) / viewportScale;
                            break;
                        case 'right':
                            finalX = (bottomRect.right + UI_ZONES.EDGE_MARGIN) / viewportScale;
                            break;
                    }
                    needsAdjustment = true;
                }
            }

            // 确保贴纸保持在屏幕边界内
            // 将贴纸尺寸转换为原始坐标系以实现正确的边界计算
            const stickerWidthOriginal = stickerWidth / viewportScale;
            const stickerHeightOriginal = stickerHeight / viewportScale;
            const maxX = (windowWidth / viewportScale) - stickerWidthOriginal - (UI_ZONES.EDGE_MARGIN / viewportScale);
            const maxY = (windowHeight / viewportScale) - stickerHeightOriginal - (UI_ZONES.EDGE_MARGIN / viewportScale);
            const minX = UI_ZONES.EDGE_MARGIN / viewportScale;
            const minY = UI_ZONES.EDGE_MARGIN / viewportScale;

            // 检查位置是否需要限制（将触发弹回动画）
            let clampedX = finalX;
            if (maxX < minX) {
                // 贴纸比屏幕宽：允许平移，但保持贴纸覆盖屏幕（或至少在边界内）
                clampedX = Math.max(maxX, Math.min(minX, finalX));
            } else {
                // 贴纸比屏幕窄：保持在屏幕边界内
                clampedX = Math.max(minX, Math.min(maxX, finalX));
            }

            let clampedY = finalY;
            if (maxY < minY) {
                // 贴纸比屏幕高
                clampedY = Math.max(maxY, Math.min(minY, finalY));
            } else {
                // 贴纸比屏幕矮
                clampedY = Math.max(minY, Math.min(maxY, finalY));
            }

            // 如果位置被限制，则标记为需要调整
            if (Math.abs(clampedX - finalX) > 0.1 || Math.abs(clampedY - finalY) > 0.1) {
                needsAdjustment = true;
            }

            finalX = clampedX;
            finalY = clampedY;

            // 如果需要调整（由于 Dock/Searcher 重叠或边缘限制），直接落位至目标坐标，
            // 并用 WAAPI 在 GPU 独立 translate 通道上从松手位置平滑回弹到 (0, 0)，
            // 避免同帧切换 left/top 与 translate 时触发浏览器从拖拽前原位置重播过渡。
            if (needsAdjustment) {
                if (elementRef.current) {
                    const basePxX = Math.round(sticker.x * viewportScale);
                    const basePxY = Math.round(sticker.y * viewportScale);
                    const droppedPxX = pendingPosition ? basePxX + Math.round(pendingDeltaPx.dx) : basePxX;
                    const droppedPxY = pendingPosition ? basePxY + Math.round(pendingDeltaPx.dy) : basePxY;
                    const finalPxX = Math.round(finalX * viewportScale);
                    const finalPxY = Math.round(finalY * viewportScale);
                    const offsetX = droppedPxX - finalPxX;
                    const offsetY = droppedPxY - finalPxY;

                    elementRef.current.style.left = `${finalPxX}px`;
                    elementRef.current.style.top = `${finalPxY}px`;
                    elementRef.current.style.translate = '';

                    if (bounceAnimRef.current) {
                        bounceAnimRef.current.cancel();
                        bounceAnimRef.current = null;
                    }
                    if (offsetX !== 0 || offsetY !== 0) {
                        const anim = elementRef.current.animate(
                            [
                                { translate: `${offsetX}px ${offsetY}px` },
                                { translate: '0px 0px' },
                            ],
                            {
                                duration: 350,
                                easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
                            }
                        );
                        bounceAnimRef.current = anim;
                        anim.onfinish = () => {
                            if (bounceAnimRef.current === anim) {
                                bounceAnimRef.current = null;
                            }
                        };
                    }
                }
            } else if (elementRef.current) {
                elementRef.current.style.translate = '';
                if (pendingPosition) {
                    elementRef.current.style.left = `${Math.round(finalX * viewportScale)}px`;
                    elementRef.current.style.top = `${Math.round(finalY * viewportScale)}px`;
                }
            }

            if (needsAdjustment || pendingPosition) {
                onPositionChange(finalX, finalY);
                const dragStart = dragStartRef.current;
                if (pendingPosition && dragStart) {
                    onBatchPositionCommit?.(
                        sticker.id,
                        finalX - dragStart.stickerX,
                        finalY - dragStart.stickerY
                    );
                }
            }

            setIsDragging(false);
            isDraggingRef.current = false;
            dragStartRef.current = null;
            onDragEnd?.();

            // Clear dragOver state
            const cleanupRecycleBin = getRecycleBin();
            if (cleanupRecycleBin) {
                cleanupRecycleBin.classList.remove(styles.dragOver);
            }
            if (elementRef.current) {
                elementRef.current.classList.remove(styles.deleting);
                elementRef.current.classList.remove(styles.returningFromDelete);
                if (cleaningTimerRef.current) clearTimeout(cleaningTimerRef.current);
            }

            // 将目标旋转重置为 0 以便动画返回
            physicsRef.current.targetRotation = 0;
        };

        const handleMouseUp = (e: MouseEvent) => finishDrag(e.clientX, e.clientY);
        const handleWindowBlur = () => finishDrag();

        // 使用捕获阶段确保拖拽事件通过所有 UI 层正常工作
        document.addEventListener('mousemove', handleMouseMove, { capture: true });
        // 使用捕获阶段进行 mouseup，以确保即使鼠标在可能停止传播的 Searcher/Dock 上方松开时，我们也能收到事件
        document.addEventListener('mouseup', handleMouseUp, { capture: true });
        window.addEventListener('blur', handleWindowBlur);

        return () => {
            document.removeEventListener('mousemove', handleMouseMove, { capture: true });
            document.removeEventListener('mouseup', handleMouseUp, { capture: true });
            window.removeEventListener('blur', handleWindowBlur);
            if (positionRafId !== null) {
                cancelAnimationFrame(positionRafId);
            }
        };
    }, [isDragging, isBatchSelected, onBatchDelete, onBatchPositionCommit, onBatchPositionPreview, onDelete, onPositionChange, sticker.id, sticker.x, sticker.y, updatePhysics, viewportScale]);

    // 卸载时清理 RAF、回弹动画和所有定时器
    useEffect(() => {
        return () => {
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            if (cleaningTimerRef.current) clearTimeout(cleaningTimerRef.current);
            if (bounceAnimRef.current) {
                bounceAnimRef.current.cancel();
                bounceAnimRef.current = null;
            }
            if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
        };
    }, []);

    // 调整大小控制柄开始
    const handleResizeStart = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();

        if (sticker.isPinned) return;

        setIsResizing(true);
        resizeStartRef.current = {
            x: e.clientX,
            y: e.clientY,
            startScale: sticker.scale || 1,
        };
    };

    // 具有 RAF 节流的调整大小效果
    useEffect(() => {
        if (!isResizing) return;

        const releaseBgPerf = beginUiInteraction();
        let resizeRafId: number | null = null;
        let pendingScale: number | null = null;

        const handleMouseMove = (e: MouseEvent) => {
            if (!resizeStartRef.current) return;

            const dx = e.clientX - resizeStartRef.current.x;
            const dy = e.clientY - resizeStartRef.current.y;
            const delta = (dx + dy) / 2;

            const scaleDelta = delta / (200 * viewportScale);
            const newScale = Math.max(0.2, Math.min(3, resizeStartRef.current.startScale + scaleDelta));

            // RAF 节流
            pendingScale = newScale;
            if (resizeRafId === null) {
                resizeRafId = requestAnimationFrame(() => {
                    resizeRafId = null;
                    // Only this sticker renders before paint while the pointer moves.
                    flushSync(() => setResizePreviewScale(pendingScale));
                });
            }
        };

        const handleMouseUp = () => {
            if (resizeRafId !== null) {
                cancelAnimationFrame(resizeRafId);
            }
            if (pendingScale !== null && pendingScale !== resizeStartRef.current?.startScale) {
                onScaleChange(pendingScale);
            }
            setResizePreviewScale(null);
            setIsResizing(false);
            resizeStartRef.current = null;
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
        window.addEventListener('blur', handleMouseUp);

        return () => {
            releaseBgPerf();
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
            window.removeEventListener('blur', handleMouseUp);
            if (resizeRafId !== null) {
                cancelAnimationFrame(resizeRafId);
            }
        };
    }, [isResizing, onScaleChange, viewportScale]);

    // 获取图片原始宽度以进行缩放计算
    const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
        setImageNaturalWidth(e.currentTarget.naturalWidth);
        requestAnimationFrame(() => onContentSizeReady?.());
    };

    const handleDoubleClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (sticker.linkCard) {
            openSafeUrl(sticker.linkCard.url, openInNewTab);
            return;
        }
        onDoubleClick?.();
    };

    const classNames = [
        styles.sticker,
        sticker.type === 'text' && styles.stickerText,
        isDragging && styles.dragging,
        isResizing && styles.resizing,
        isDropDeleting && styles.dropDelete,
        isSelected && !isBatchSelected && styles.selected,
        isBatchSelected && styles.batchSelected,
        isCreativeMode && styles.creativeHover,
    ].filter(Boolean).join(' ');

    // 位置与尺寸同步乘以 viewportScale，保持舞台相对构图一致
    const displayScale = resizePreviewScale ?? (sticker.scale || 1);
    const renderedScale = displayScale * viewportScale;
    const imageWidth = sticker.type === 'image'
        ? Math.min(imageNaturalWidth, IMAGE_MAX_WIDTH) * renderedScale
        : undefined;

    // 文字贴纸字号随舞台等比缩放
    const scaledFontSize = (sticker.style?.fontSize || 40) * viewportScale;

    return (
        <>
            <div
                ref={elementRef}
                className={classNames}
                style={{
                    left: Math.round(sticker.x * viewportScale),
                    top: Math.round(sticker.y * viewportScale),
                    '--sticker-viewport-scale': viewportScale,
                    // 拖拽期间提升 z-index 以保持在 UI 元素之上
                    zIndex: isDragging ? 'var(--z-modal)' : (sticker.zIndex || 'var(--z-canvas)'),
                } as React.CSSProperties}
                data-sticker-id={sticker.id}
                onMouseDown={handleMouseDown}
                onDoubleClick={handleDoubleClick}
            >
                {sticker.type === 'text' ? (
                    <div className={[sticker.hasCheckbox ? styles.textStickerContainer : '', sticker.linkCard ? styles.hasLinkCard : ''].filter(Boolean).join(' ')}>
                        {sticker.hasCheckbox && (
                            <button
                                className={`${styles.textStickerCheckbox} ${sticker.isChecked ? styles.textStickerCheckboxChecked : ''}`}
                                onPointerDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation(); // prevent dragging/selecting
                                    onToggleCheckbox?.();
                                }}
                                onDoubleClick={(e) => {
                                    e.stopPropagation(); // prevent entering edit mode
                                }}
                                title={sticker.isChecked ? 'Uncheck' : 'Check'}
                            >
                                {sticker.isChecked && (
                                    <span
                                        className={styles.toolbarIcon}
                                        style={{ WebkitMaskImage: `url(${checkIcon})`, maskImage: `url(${checkIcon})`, backgroundColor: 'var(--black)', width: 'calc(var(--icon-size-sm) * var(--sticker-viewport-scale, 1))', height: 'calc(var(--icon-size-sm) * var(--sticker-viewport-scale, 1))', position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }}
                                    />
                                )}
                            </button>
                        )}
                        {sticker.linkCard ? (
                            <article className={`${styles.linkCardSticker} ${!sticker.linkCard.imageUrl ? styles.noImage : ''}`}>
                                {sticker.linkCard.imageUrl && (
                                    <img
                                        src={sticker.linkCard.imageUrl}
                                        alt=""
                                        className={styles.linkCardImage}
                                        draggable={false}
                                    />
                                )}
                                <div className={styles.linkCardContent}>
                                    <div className={styles.linkCardTitle}>{sticker.linkCard.title}</div>
                                    <div className={styles.linkCardSubtitle}>{sticker.linkCard.subtitle}</div>
                                </div>
                            </article>
                        ) : (
                            <div
                                className={[
                                    styles.textSticker,
                                    isDragging && styles.dragging,
                                    isCreativeMode && styles.creativeHover,
                                    sticker.isChecked && styles.textStickerCrossedOut,
                                ].filter(Boolean).join(' ')}
                                style={{
                                    color: getThemeAwareColor(sticker.style?.color || '#1C1C1E', theme),
                                    textAlign: sticker.style?.textAlign || 'left',
                                    fontSize: scaledFontSize,
                                }}
                            >
                            {hasMarkdownLinks(sticker.content) ? (
                                splitTextWithLinks(sticker.content).map((fragment, index) => (
                                    fragment.type === 'link' ? (
                                        <a
                                            key={index}
                                            href={fragment.url}
                                            className={styles.stickerLink}
                                            target={openInNewTab ? '_blank' : '_self'}
                                            rel={openInNewTab ? 'noopener noreferrer' : undefined}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            {fragment.content}
                                        </a>
                                    ) : (
                                        <span key={index}>{fragment.content}</span>
                                    )
                                ))
                            ) : (
                                sticker.content
                            )}
                            </div>
                        )}
                    </div>
                ) : sticker.type === 'widget' && ['dateClock', 'flipClock', 'shakeClock', 'posterClock', 'numeralClock', 'calendar', 'focus', 'countdown', 'coin', 'dice'].includes(sticker.widgetType || '') ? (
                    <div className={[styles.widgetContainer, styles.productivityWidgetContainer, isDragging && styles.dragging, isCreativeMode && styles.creativeHover].filter(Boolean).join(' ')}>
                        <ProductivityWidget sticker={sticker} scale={renderedScale} shakeClockRef={shakeClockRef} />
                        <ResizeHandle onMouseDown={handleResizeStart} />
                    </div>
                ) : sticker.type === 'widget' && sticker.widgetType === 'roundedAnalogClock' ? (
                    <div className={[styles.widgetContainer, styles.analogWidgetContainer, isDragging && styles.dragging, isCreativeMode && styles.creativeHover].filter(Boolean).join(' ')}>
                        <AnalogClockWidget scale={renderedScale} shape="roundedSquare" />
                        <ResizeHandle onMouseDown={handleResizeStart} />
                    </div>
                ) : sticker.type === 'widget' && sticker.widgetType === 'analogClock' ? (
                    <div className={[styles.widgetContainer, styles.analogWidgetContainer, isDragging && styles.dragging, isCreativeMode && styles.creativeHover].filter(Boolean).join(' ')}>
                        <AnalogClockWidget scale={renderedScale} />
                        <ResizeHandle onMouseDown={handleResizeStart} />
                    </div>
                ) : sticker.type === 'widget' && sticker.widgetType === 'clock' ? (
                    <div className={[styles.widgetContainer, styles.digitalWidgetContainer, isDragging && styles.dragging, isCreativeMode && styles.creativeHover].filter(Boolean).join(' ')}>
                        <ClockWidget scale={renderedScale} />
                        <ResizeHandle onMouseDown={handleResizeStart} />
                    </div>
                ) : (
                    <div className={[
                        styles.imageContainer,
                        isSvgImage && styles.svgStickerWrapper,
                        isSvgImage && isDragging && styles.dragging,
                        isSvgImage && isCreativeMode && styles.creativeHover,
                    ].filter(Boolean).join(' ')}>
                        <img
                            src={resolvedImageUrl || ''}
                            alt="sticker"
                            className={[
                                styles.imageSticker,
                                isSvgImage && styles.svgSticker,
                                !isSvgImage && isDragging && styles.dragging,
                                !isSvgImage && isCreativeMode && styles.creativeHover,
                            ].filter(Boolean).join(' ')}
                            style={{ width: imageWidth }}
                            draggable={false}
                            onLoad={handleImageLoad}
                        />
                        {/* 调整大小控制柄 - 仅在悬停时可见 */}
                        <ResizeHandle onMouseDown={handleResizeStart} />
                    </div>
                )}

                {/* 删除按钮 - 在创意模式下悬停时可见 */}
                {isCreativeMode && !isEditMode && (
                    <button
                        className={styles.deleteButton}
                        onClick={(e) => {
                            e.stopPropagation();
                            onDelete();
                        }}
                    >
                        ×
                    </button>
                )}
            </div>

            {/* 用于选中文字贴纸的悬浮工具栏 */}
            {isSelected && sticker.type === 'text' && stickerRect && (
                <FloatingToolbar
                    sticker={sticker}
                    stickerRect={stickerRect}
                    onStyleChange={onStyleChange}
                />
            )}
        </>
    );
};

// ============================================================================
// 具有自定义比较的 React.memo
// ============================================================================

const arePropsEqual = (prev: StickerItemProps, next: StickerItemProps) => {
    return (
        prev.sticker.id === next.sticker.id &&
        prev.sticker.x === next.sticker.x &&
        prev.sticker.y === next.sticker.y &&
        prev.sticker.content === next.sticker.content &&
        prev.sticker.zIndex === next.sticker.zIndex &&
        prev.sticker.scale === next.sticker.scale &&
        prev.sticker.type === next.sticker.type &&
        prev.sticker.widgetType === next.sticker.widgetType &&
        prev.sticker.focus === next.sticker.focus &&
        prev.sticker.countdown === next.sticker.countdown &&
        prev.sticker.coin === next.sticker.coin &&
        prev.sticker.dice === next.sticker.dice &&
        prev.sticker.isPinned === next.sticker.isPinned &&
        prev.sticker.hasCheckbox === next.sticker.hasCheckbox &&
        prev.sticker.isChecked === next.sticker.isChecked &&
        prev.sticker.linkCard?.url === next.sticker.linkCard?.url &&
        prev.sticker.linkCard?.title === next.sticker.linkCard?.title &&
        prev.sticker.linkCard?.subtitle === next.sticker.linkCard?.subtitle &&
        prev.sticker.linkCard?.imageUrl === next.sticker.linkCard?.imageUrl &&
        prev.sticker.style?.color === next.sticker.style?.color &&
        prev.sticker.style?.textAlign === next.sticker.style?.textAlign &&
        prev.sticker.style?.fontSize === next.sticker.style?.fontSize &&
        prev.isSelected === next.isSelected &&
        prev.isBatchSelected === next.isBatchSelected &&
        prev.isCreativeMode === next.isCreativeMode &&
        prev.isEditMode === next.isEditMode &&
        prev.viewportScale === next.viewportScale
    );
};

export const StickerItem = React.memo(StickerItemComponent, arePropsEqual);
