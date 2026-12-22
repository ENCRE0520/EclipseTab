export const STAGE_REFERENCE_WIDTH = 1920;
export const STAGE_REFERENCE_HEIGHT = 1080;
export const MIN_VIEWPORT_SCALE = 0.7;
export const HARD_MIN_VIEWPORT_SCALE = 0.25;
export const MAX_VIEWPORT_SCALE = 1.5;
export const STAGE_FIT_MARGIN = 20;
export const DOCK_CLEARANCE_MARGIN = 16;

export interface StageItemBounds {
    x: number;
    y: number;
    right: number;
    bottom: number;
}

export interface StageContentBounds {
    maxX: number;
    maxY: number;
    items?: StageItemBounds[];
}

export interface UiZoneRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

export interface FitViewportOptions {
    dockRect?: UiZoneRect | null;
    dockPosition?: 'bottom' | 'center';
}

/**
 * 计算 ZenShelf 舞台的基准等比缩放系数：
 * - 同时参考视口宽高，避免单独拉窄或压扁窗口时造成内容变形或挤压
 * - 日常窗口缩放下保持 MIN_VIEWPORT_SCALE 以上的舒适可读尺寸
 */
export const getViewportScale = (
    width: number = typeof window !== 'undefined' ? window.innerWidth : STAGE_REFERENCE_WIDTH,
    height: number = typeof window !== 'undefined' ? window.innerHeight : STAGE_REFERENCE_HEIGHT
): number => {
    if (width <= 0 || height <= 0) return 1;
    const rawScale = Math.min(
        width / STAGE_REFERENCE_WIDTH,
        height / STAGE_REFERENCE_HEIGHT
    );
    return Math.max(MIN_VIEWPORT_SCALE, Math.min(MAX_VIEWPORT_SCALE, rawScale));
};

/**
 * 在基准缩放基础上结合当前已摆放内容的逻辑包围盒做弹性适配：
 * - 若所有贴纸都在视口及避让区内，保持基准缩放不变
 * - 若有贴纸即将超出右/下边缘，或底部模式下即将被搜索框/Dock 遮挡，
 *   则等比继续缩小舞台（不修改原始坐标），窗口拉回原尺寸时完全无损恢复
 */
export const getFittedViewportScale = (
    bounds: StageContentBounds | null,
    width: number = typeof window !== 'undefined' ? window.innerWidth : STAGE_REFERENCE_WIDTH,
    height: number = typeof window !== 'undefined' ? window.innerHeight : STAGE_REFERENCE_HEIGHT,
    options?: FitViewportOptions
): number => {
    const baseScale = getViewportScale(width, height);
    if (!bounds || (bounds.maxX <= 0 && bounds.maxY <= 0)) {
        return baseScale;
    }

    const availableWidth = Math.max(1, width - STAGE_FIT_MARGIN);
    const availableHeight = Math.max(1, height - STAGE_FIT_MARGIN);

    let fitScale = baseScale;
    if (bounds.maxX > 0 && bounds.maxX * fitScale > availableWidth) {
        fitScale = Math.min(fitScale, availableWidth / bounds.maxX);
    }
    if (bounds.maxY > 0 && bounds.maxY * fitScale > availableHeight) {
        fitScale = Math.min(fitScale, availableHeight / bounds.maxY);
    }

    // 底部 Dock / 搜索框避让：
    // 仅在 bottom 模式下启用（center 模式下缩小会把下方的贴纸往上拉进居中 Dock）
    const dockRect = options?.dockRect;
    const dockPosition = options?.dockPosition ?? 'bottom';
    const items = bounds.items;

    if (dockPosition === 'bottom' && dockRect && items && items.length > 0 && dockRect.top > DOCK_CLEARANCE_MARGIN) {
        const dockLeft = dockRect.left - DOCK_CLEARANCE_MARGIN;
        const dockRight = dockRect.right + DOCK_CLEARANCE_MARGIN;
        const safeBottom = Math.max(1, dockRect.top - DOCK_CLEARANCE_MARGIN);

        // 最多迭代 3 次以在“横向是否与 Dock 重叠”随缩放变化时快速收敛
        for (let pass = 0; pass < 3; pass++) {
            let nextScale = fitScale;
            for (const item of items) {
                const screenLeft = item.x * fitScale;
                const screenRight = item.right * fitScale;
                const overlapsDockX = screenLeft < dockRight && screenRight > dockLeft;
                if (overlapsDockX && item.bottom > 0 && item.bottom * fitScale > safeBottom) {
                    nextScale = Math.min(nextScale, safeBottom / item.bottom);
                }
            }
            nextScale = Math.max(HARD_MIN_VIEWPORT_SCALE, nextScale);
            if (Math.abs(nextScale - fitScale) < 0.001) {
                fitScale = nextScale;
                break;
            }
            fitScale = nextScale;
        }
    }

    return Math.max(HARD_MIN_VIEWPORT_SCALE, fitScale);
};

let activeViewportScale: number | null = null;

export const setActiveViewportScale = (scale: number) => {
    activeViewportScale = scale;
};

export const getActiveViewportScale = (): number => {
    return activeViewportScale ?? getViewportScale();
};
