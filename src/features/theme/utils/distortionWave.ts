/**
 * Distortion Wave 主题/背景切换 WebGL 2 动效引擎
 * 忠实还原 https://libraries.dev/waves (Distortion Waves - Vertical 模式)：
 * - 始终从视口底部中间向上涌起的弧形液态波前（带横向脊线与边缘自然滞后）
 * - 0.00–0.16：向底部中心柔和蓄力回拉（anticipation pull / inhale）与底部聚光
 * - 0.14–0.78：厚实液态光学透镜膨胀（swell）、多采样渐进模糊（progressive blur）与明显 RGB 色散
 * - 随波前推进的多色调流光脊线（前沿亮白细线 + 饱满彩虹主光带 + 渐变尾迹）与漂浮微粒
 * - 波前扫过视口四边时逐段点亮的边缘彩晕（带有机脉动与 1.5px 玻璃边缘高光线），
 *   在画面中央彻底清晰后短暂驻留再缓缓消散
 * - 自动遵循 prefers-reduced-motion，无 WebGL 2 时优雅降级
 */

export type WavePaletteKey = 'default' | 'light' | 'dark';

export interface WaveOrigin {
    x: number;
    y: number;
}

export interface BackgroundSnapshotInput {
    baseValue: string;
    wallpaperUrl: string | null;
    isVideo: boolean;
    textureValue: string | null;
    textureTileSize: string;
    globeColor: string | null;
    showCloudSky?: boolean;
    showCloudSea?: boolean;
    blendMode: string;
    containerEl: HTMLElement | null;
}

// ============================================================================
// 用户主动触发标记（区分点击设置切换 vs 自动天空每分钟静默漂移）
// ============================================================================

const ACTION_TTL_MS = 1200;

let lastUserActionTimestamp: number | null = null;

export function recordThemeTransitionOrigin(
    _target?: HTMLElement | null,
    _event?: { clientX?: number; clientY?: number } | null,
): void {
    if (typeof window === 'undefined') return;
    lastUserActionTimestamp = performance.now();
}

export function consumeThemeTransitionOrigin(): { origin: WaveOrigin; fromUserAction: boolean } {
    const now = performance.now();
    const fromUserAction =
        lastUserActionTimestamp !== null && now - lastUserActionTimestamp <= ACTION_TTL_MS;
    lastUserActionTimestamp = null;

    // Vertical 模式：始终从视口底部正中间向上扩散
    return {
        origin: {
            x: typeof window !== 'undefined' ? window.innerWidth * 0.5 : 0,
            y: typeof window !== 'undefined' ? window.innerHeight : 0,
        },
        fromUserAction,
    };
}

// ============================================================================
// 主题 DOM 属性同步器（避免 data-theme / 亮度属性在波纹尚未触发时提前切换完成）
// ============================================================================

let themeDomHoldActive = false;
let themeDomHoldFallbackTimer: number | null = null;
const pendingThemeDomUpdates = new Map<string, () => void>();

export function beginThemeDomHold(fallbackMs = 700): void {
    if (typeof window === 'undefined') return;
    themeDomHoldActive = true;
    if (themeDomHoldFallbackTimer !== null) {
        window.clearTimeout(themeDomHoldFallbackTimer);
    }
    themeDomHoldFallbackTimer = window.setTimeout(() => {
        flushThemeDomSync();
    }, fallbackMs);
}

export function scheduleThemeDomSync(key: string, applyFn: () => void): void {
    if (!themeDomHoldActive) {
        applyFn();
        return;
    }
    pendingThemeDomUpdates.set(key, applyFn);
}

export function flushThemeDomSync(): void {
    themeDomHoldActive = false;
    if (themeDomHoldFallbackTimer !== null) {
        window.clearTimeout(themeDomHoldFallbackTimer);
        themeDomHoldFallbackTimer = null;
    }
    if (pendingThemeDomUpdates.size === 0) return;
    const tasks = Array.from(pendingThemeDomUpdates.values());
    pendingThemeDomUpdates.clear();
    for (const task of tasks) {
        task();
    }
}

// ============================================================================
// 主题调色板（5 色流光：青 -> 钴蓝 -> 紫罗兰 -> 洋红/霞粉 -> 柔光青白）
// ============================================================================

interface WavePalette {
    c0: [number, number, number]; // 尾迹深色
    c1: [number, number, number]; // 过渡鲜艳色
    c2: [number, number, number]; // 主光带亮色
    c3: [number, number, number]; // 前沿高光浅色
    c4: [number, number, number]; // 辅助折射色
    isLight: number;              // 1.0 表示浅色背景适配，0.0 表示深色/模糊背景
    colorStrength: number;
    edgeStrength: number;
    hairlineOpacity: number;
}

const WAVE_PALETTES: Record<WavePaletteKey, WavePalette> = {
    default: {
        c0: [0.16, 0.24, 0.86], // 深钴靛
        c1: [0.14, 0.72, 0.99], // 电子青蓝
        c2: [0.58, 0.42, 0.99], // 霓虹紫罗兰
        c3: [0.99, 0.46, 0.74], // 霞光洋红
        c4: [0.30, 0.94, 0.86], // 晶透薄荷青
        isLight: 0.0,
        colorStrength: 0.92,
        edgeStrength: 0.84,
        hairlineOpacity: 0.88,
    },
    light: {
        c0: [0.24, 0.44, 0.94], // 清澈钴蓝
        c1: [0.18, 0.74, 0.98], // 晴空青
        c2: [0.56, 0.46, 0.98], // 柔和鸢尾紫
        c3: [0.96, 0.48, 0.76], // 柔粉洋红
        c4: [0.22, 0.86, 0.76], // 清透碧青
        isLight: 1.0,
        colorStrength: 0.78,
        edgeStrength: 0.72,
        hairlineOpacity: 0.78,
    },
    dark: {
        c0: [0.12, 0.22, 0.82], // 深海靛
        c1: [0.12, 0.78, 0.98], // 极光青
        c2: [0.54, 0.44, 1.00], // 电光紫
        c3: [0.98, 0.42, 0.82], // 霓虹粉紫
        c4: [0.28, 0.95, 0.84], // 荧光碧青
        isLight: 0.0,
        colorStrength: 0.96,
        edgeStrength: 0.88,
        hairlineOpacity: 0.92,
    },
};

// ============================================================================
// 背景快照光栅化器（支持纯色 / 弧形径向渐变 / 线性渐变 / 图片 / 视频 / 纹理 / 地球）
// ============================================================================

const imageCache = new Map<string, HTMLImageElement>();
const MAX_IMAGE_CACHE = 24;

function loadImage(src: string): Promise<HTMLImageElement | null> {
    const cached = imageCache.get(src);
    if (cached && cached.complete && cached.naturalWidth > 0) {
        return Promise.resolve(cached);
    }

    return new Promise((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
            const finish = () => {
                if (imageCache.size >= MAX_IMAGE_CACHE) {
                    const firstKey = imageCache.keys().next().value;
                    if (firstKey) imageCache.delete(firstKey);
                }
                imageCache.set(src, img);
                resolve(img);
            };
            if (typeof img.decode === 'function') {
                img.decode().then(finish, finish);
            } else {
                finish();
            }
        };
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

function drawCover(
    ctx: CanvasRenderingContext2D,
    source: HTMLImageElement | HTMLVideoElement,
    canvasWidth: number,
    canvasHeight: number,
): void {
    const srcWidth = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
    const srcHeight = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
    if (!srcWidth || !srcHeight) return;

    const scale = Math.max(canvasWidth / srcWidth, canvasHeight / srcHeight);
    const drawWidth = srcWidth * scale;
    const drawHeight = srcHeight * scale;
    const dx = (canvasWidth - drawWidth) * 0.5;
    const dy = (canvasHeight - drawHeight) * 0.5;

    ctx.drawImage(source, dx, dy, drawWidth, drawHeight);
}

/** 分割 CSS 函数参数（忽略嵌套括号中的逗号，例如 rgba(0, 0, 0, 0.5)） */
function splitCssArgs(input: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < input.length; i++) {
        const ch = input[i];
        if (ch === '(') depth++;
        else if (ch === ')') depth = Math.max(0, depth - 1);
        else if (ch === ',' && depth === 0) {
            parts.push(input.slice(start, i).trim());
            start = i + 1;
        }
    }
    const tail = input.slice(start).trim();
    if (tail) parts.push(tail);
    return parts;
}

interface ParsedColorStop {
    color: string;
    offset: number;
}

function parseColorStops(stopTokens: string[]): ParsedColorStop[] {
    const raw = stopTokens.map((token) => {
        const match = token.match(/^(.*?)\s+(-?[\d.]+)%\s*$/);
        if (match) {
            return { color: match[1].trim(), offset: Math.min(1, Math.max(0, parseFloat(match[2]) / 100)) };
        }
        return { color: token.trim(), offset: null as number | null };
    });

    const count = raw.length;
    return raw.map((item, idx) => ({
        color: item.color,
        offset: item.offset !== null ? item.offset : count > 1 ? idx / (count - 1) : 0,
    }));
}

function drawCssGradient(
    ctx: CanvasRenderingContext2D,
    cssValue: string,
    width: number,
    height: number,
): boolean {
    const radialMatch = cssValue.match(/^radial-gradient\((.*)\)$/i);
    if (radialMatch) {
        const args = splitCssArgs(radialMatch[1]);
        if (args.length < 2) return false;

        let rx = width * 0.5;
        let ry = height * 0.5;
        let cx = width * 0.5;
        let cy = height * 0.5;
        let stopStartIdx = 0;

        const firstArg = args[0];
        const shapeMatch = firstArg.match(
            /ellipse\s+([\d.]+)%\s+([\d.]+)%\s+at\s+(-?[\d.]+)%\s+(-?[\d.]+)%/i,
        );
        if (shapeMatch) {
            rx = (parseFloat(shapeMatch[1]) / 100) * width;
            ry = (parseFloat(shapeMatch[2]) / 100) * height;
            cx = (parseFloat(shapeMatch[3]) / 100) * width;
            cy = (parseFloat(shapeMatch[4]) / 100) * height;
            stopStartIdx = 1;
        } else if (/^(circle|ellipse|closest-|farthest-|at\s)/i.test(firstArg)) {
            stopStartIdx = 1;
        }

        const stops = parseColorStops(args.slice(stopStartIdx));
        if (stops.length === 0) return false;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(Math.max(1, rx), Math.max(1, ry));
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        for (const stop of stops) {
            try {
                grad.addColorStop(stop.offset, stop.color);
            } catch {
                // 忽略无效色标
            }
        }
        ctx.fillStyle = grad;
        ctx.fillRect(
            -cx / Math.max(1, rx) - 0.1,
            -cy / Math.max(1, ry) - 0.1,
            width / Math.max(1, rx) + 0.2,
            height / Math.max(1, ry) + 0.2,
        );
        ctx.restore();
        return true;
    }

    const linearMatch = cssValue.match(/^linear-gradient\((.*)\)$/i);
    if (linearMatch) {
        const args = splitCssArgs(linearMatch[1]);
        if (args.length < 2) return false;

        let angleDeg = 180;
        let stopStartIdx = 0;
        const degMatch = args[0].match(/^(-?[\d.]+)deg$/i);
        if (degMatch) {
            angleDeg = parseFloat(degMatch[1]);
            stopStartIdx = 1;
        }

        const rad = ((angleDeg - 90) * Math.PI) / 180;
        const dx = Math.cos(rad);
        const dy = Math.sin(rad);
        const halfLen = (Math.abs(dx) * width + Math.abs(dy) * height) * 0.5;
        const cx = width * 0.5;
        const cy = height * 0.5;

        const grad = ctx.createLinearGradient(
            cx - dx * halfLen,
            cy - dy * halfLen,
            cx + dx * halfLen,
            cy + dy * halfLen,
        );
        const stops = parseColorStops(args.slice(stopStartIdx));
        for (const stop of stops) {
            try {
                grad.addColorStop(stop.offset, stop.color);
            } catch {
                // 忽略无效色标
            }
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
        return true;
    }

    return false;
}

function mapBlendModeToCompositeOp(blendMode: string): GlobalCompositeOperation {
    const allowed: ReadonlySet<string> = new Set([
        'multiply',
        'screen',
        'overlay',
        'darken',
        'lighten',
        'color-dodge',
        'color-burn',
        'hard-light',
        'soft-light',
        'difference',
        'exclusion',
        'hue',
        'saturation',
        'color',
        'luminosity',
    ]);
    return allowed.has(blendMode) ? (blendMode as GlobalCompositeOperation) : 'source-over';
}

function extractCssUrl(value: string): string | null {
    const match = value.trim().match(/^url\((['"]?)(.*?)\1\)$/);
    return match ? match[2] : null;
}

function parseTileSizePx(tileSize: string): number | null {
    const match = tileSize.match(/([\d.]+)px/);
    return match ? parseFloat(match[1]) : null;
}

function drawTexturePattern(
    ctx: CanvasRenderingContext2D,
    texImg: HTMLImageElement,
    tileSize: string,
    blendMode: string,
    width: number,
    height: number,
    dpr: number,
): void {
    const tilePx = (parseTileSizePx(tileSize) ?? texImg.naturalWidth) * dpr;
    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = Math.max(1, Math.round(tilePx));
    tileCanvas.height = Math.max(1, Math.round(tilePx));
    const tileCtx = tileCanvas.getContext('2d');
    if (!tileCtx) return;
    tileCtx.drawImage(texImg, 0, 0, tileCanvas.width, tileCanvas.height);
    const pattern = ctx.createPattern(tileCanvas, 'repeat');
    if (!pattern) return;
    ctx.save();
    ctx.globalCompositeOperation = mapBlendModeToCompositeOp(blendMode);
    const offsetX = ((width - tileCanvas.width) * 0.5) % tileCanvas.width;
    const offsetY = ((height - tileCanvas.height) * 0.5) % tileCanvas.height;
    ctx.translate(offsetX, offsetY);
    ctx.fillStyle = pattern;
    ctx.fillRect(
        -offsetX - tileCanvas.width,
        -offsetY - tileCanvas.height,
        width + tileCanvas.width * 2,
        height + tileCanvas.height * 2,
    );
    ctx.restore();
}

function drawLiveCanvasOverlays(
    ctx: CanvasRenderingContext2D,
    input: BackgroundSnapshotInput,
    width: number,
    height: number,
): void {
    if (!input.containerEl) return;

    // 3. 圆点地球纹理层
    if (input.globeColor) {
        const globeCanvases = Array.from(
            input.containerEl.querySelectorAll<HTMLCanvasElement>('canvas[data-bg-layer="globe"]'),
        );
        const globeCanvas =
            globeCanvases.find(
                (el) => el.width > 0 && el.height > 0 && el.dataset.globeColor === input.globeColor,
            ) ??
            [...globeCanvases].reverse().find((el) => el.width > 0 && el.height > 0);
        if (globeCanvas) {
            ctx.save();
            ctx.globalCompositeOperation = mapBlendModeToCompositeOp(input.blendMode);
            ctx.drawImage(globeCanvas, 0, 0, width, height);
            ctx.restore();
        }
    }

    // 4. 毛玻璃天空云朵 / 云海层
    if (input.showCloudSky) {
        const cloudCanvases = Array.from(
            input.containerEl.querySelectorAll<HTMLCanvasElement>('canvas[data-bg-layer="clouds"]'),
        );
        const cloudCanvas = [...cloudCanvases].reverse().find((el) => el.width > 0 && el.height > 0);
        if (cloudCanvas) {
            ctx.save();
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(cloudCanvas, 0, 0, width, height);
            ctx.restore();
        }
    }
    if (input.showCloudSea) {
        const cloudSeaCanvases = Array.from(
            input.containerEl.querySelectorAll<HTMLCanvasElement>('canvas[data-bg-layer="cloud-sea"]'),
        );
        const cloudSeaCanvas = [...cloudSeaCanvases].reverse().find((el) => el.width > 0 && el.height > 0);
        if (cloudSeaCanvas) {
            ctx.save();
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(cloudSeaCanvas, 0, 0, width, height);
            ctx.restore();
        }
    }
}

/**
 * 同步捕获当前已渲染在屏幕上的背景快照（优先使用已加载的 DOM 图片/视频/实时画布与缓存）。
 * 若所需异步图片/纹理尚未就绪，则返回 null 交由调用方回退到缓存或异步渲染。
 */
export function renderBackgroundSnapshotSync(
    input: BackgroundSnapshotInput,
    targetCanvas?: HTMLCanvasElement,
): HTMLCanvasElement | null {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.max(1, Math.round(window.innerWidth * dpr));
    const height = Math.max(1, Math.round(window.innerHeight * dpr));

    let wallpaperSource: HTMLImageElement | HTMLVideoElement | null = null;
    if (input.wallpaperUrl) {
        if (input.isVideo) {
            const videoEl = input.containerEl?.querySelector<HTMLVideoElement>('video');
            if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth <= 0) {
                return null;
            }
            wallpaperSource = videoEl;
        } else {
            const cached = imageCache.get(input.wallpaperUrl);
            if (cached && cached.complete && cached.naturalWidth > 0) {
                wallpaperSource = cached;
            } else if (input.containerEl) {
                const imgs = Array.from(input.containerEl.querySelectorAll<HTMLImageElement>('img'));
                const liveImg = imgs.find(
                    (el) => el.complete && el.naturalWidth > 0 && el.getAttribute('src') === input.wallpaperUrl,
                ) ?? imgs.find((el) => el.complete && el.naturalWidth > 0);
                if (!liveImg) return null;
                wallpaperSource = liveImg;
            } else {
                return null;
            }
        }
    }

    let texImg: HTMLImageElement | null = null;
    if (input.textureValue) {
        const texUrl = extractCssUrl(input.textureValue);
        if (texUrl) {
            const cached = imageCache.get(texUrl);
            if (!cached || !cached.complete || cached.naturalWidth <= 0) {
                return null;
            }
            texImg = cached;
        }
    }

    const canvas = targetCanvas ?? document.createElement('canvas');
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#1c1c1e';
    ctx.fillRect(0, 0, width, height);

    if (wallpaperSource) {
        drawCover(ctx, wallpaperSource, width, height);
    } else if (input.baseValue) {
        const drewGradient = drawCssGradient(ctx, input.baseValue, width, height);
        if (!drewGradient) {
            ctx.fillStyle = input.baseValue;
            ctx.fillRect(0, 0, width, height);
        }
    }

    if (texImg) {
        drawTexturePattern(ctx, texImg, input.textureTileSize, input.blendMode, width, height, dpr);
    }

    drawLiveCanvasOverlays(ctx, input, width, height);

    ctx.restore();
    return canvas;
}

/**
 * 将当前背景配置（基础层 + 纹理层 + 地球层）精准绘制到指定离屏 2D Canvas 上。
 */
export async function renderBackgroundSnapshot(
    input: BackgroundSnapshotInput,
    targetCanvas?: HTMLCanvasElement,
): Promise<HTMLCanvasElement> {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.max(1, Math.round(window.innerWidth * dpr));
    const height = Math.max(1, Math.round(window.innerHeight * dpr));

    const canvas = targetCanvas ?? document.createElement('canvas');
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#1c1c1e';
    ctx.fillRect(0, 0, width, height);

    // 1. 基础背景层
    if (input.wallpaperUrl) {
        if (input.isVideo) {
            const videoEl = input.containerEl?.querySelector<HTMLVideoElement>('video');
            if (videoEl) {
                if (videoEl.readyState < 2) {
                    await new Promise<void>((resolve) => {
                        const timer = window.setTimeout(resolve, 250);
                        const onReady = () => {
                            window.clearTimeout(timer);
                            resolve();
                        };
                        videoEl.addEventListener('loadeddata', onReady, { once: true });
                        videoEl.addEventListener('error', onReady, { once: true });
                    });
                }
                if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
                    drawCover(ctx, videoEl, width, height);
                }
            }
        } else {
            const img = await loadImage(input.wallpaperUrl);
            if (img) {
                drawCover(ctx, img, width, height);
            }
        }
    } else if (input.baseValue) {
        const drewGradient = drawCssGradient(ctx, input.baseValue, width, height);
        if (!drewGradient) {
            ctx.fillStyle = input.baseValue;
            ctx.fillRect(0, 0, width, height);
        }
    }

    // 2. 平铺 SVG 纹理层（圆点 / 叉号）
    if (input.textureValue) {
        const texUrl = extractCssUrl(input.textureValue);
        if (texUrl) {
            const texImg = await loadImage(texUrl);
            if (texImg) {
                const tilePx = (parseTileSizePx(input.textureTileSize) ?? texImg.naturalWidth) * dpr;
                const tileCanvas = document.createElement('canvas');
                tileCanvas.width = Math.max(1, Math.round(tilePx));
                tileCanvas.height = Math.max(1, Math.round(tilePx));
                const tileCtx = tileCanvas.getContext('2d');
                if (tileCtx) {
                    tileCtx.drawImage(texImg, 0, 0, tileCanvas.width, tileCanvas.height);
                    const pattern = ctx.createPattern(tileCanvas, 'repeat');
                    if (pattern) {
                        ctx.save();
                        ctx.globalCompositeOperation = mapBlendModeToCompositeOp(input.blendMode);
                        const offsetX = ((width - tileCanvas.width) * 0.5) % tileCanvas.width;
                        const offsetY = ((height - tileCanvas.height) * 0.5) % tileCanvas.height;
                        ctx.translate(offsetX, offsetY);
                        ctx.fillStyle = pattern;
                        ctx.fillRect(
                            -offsetX - tileCanvas.width,
                            -offsetY - tileCanvas.height,
                            width + tileCanvas.width * 2,
                            height + tileCanvas.height * 2,
                        );
                        ctx.restore();
                    }
                }
            }
        }
    }

    // 3. 圆点地球纹理层
    if (input.globeColor && input.containerEl) {
        const globeCanvases = Array.from(
            input.containerEl.querySelectorAll<HTMLCanvasElement>('canvas[data-bg-layer="globe"]'),
        );
        const globeCanvas =
            globeCanvases.find(
                (el) => el.width > 0 && el.height > 0 && el.dataset.globeColor === input.globeColor,
            ) ??
            [...globeCanvases].reverse().find((el) => el.width > 0 && el.height > 0);
        if (globeCanvas) {
            ctx.save();
            ctx.globalCompositeOperation = mapBlendModeToCompositeOp(input.blendMode);
            ctx.drawImage(globeCanvas, 0, 0, width, height);
            ctx.restore();
        }
    }

    // 4. 毛玻璃天空云朵 / 云海层
    if (input.showCloudSky && input.containerEl) {
        const cloudCanvases = Array.from(
            input.containerEl.querySelectorAll<HTMLCanvasElement>('canvas[data-bg-layer="clouds"]'),
        );
        const cloudCanvas = [...cloudCanvases].reverse().find((el) => el.width > 0 && el.height > 0);
        if (cloudCanvas) {
            ctx.save();
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(cloudCanvas, 0, 0, width, height);
            ctx.restore();
        }
    }
    if (input.showCloudSea && input.containerEl) {
        const cloudSeaCanvases = Array.from(
            input.containerEl.querySelectorAll<HTMLCanvasElement>('canvas[data-bg-layer="cloud-sea"]'),
        );
        const cloudSeaCanvas = [...cloudSeaCanvases].reverse().find((el) => el.width > 0 && el.height > 0);
        if (cloudSeaCanvas) {
            ctx.save();
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(cloudSeaCanvas, 0, 0, width, height);
            ctx.restore();
        }
    }

    ctx.restore();
    return canvas;
}

// ============================================================================
// WebGL 2 Distortion Wave Shader 引擎（Vertical 底部中心向上扩散）
// ============================================================================

const VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;

const vec2 POSITIONS[3] = vec2[3](
    vec2(-1.0, -1.0),
    vec2( 3.0, -1.0),
    vec2(-1.0,  3.0)
);

out vec2 vUv;

void main() {
    vec2 pos = POSITIONS[gl_VertexID];
    vUv = pos * 0.5 + 0.5;
    gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPrevTex;
uniform sampler2D uNextTex;
uniform vec2 uResolution;
uniform float uDpr;
uniform float uProgress;        // 0..1 总体进度
uniform float uTime;            // 经过秒数
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
uniform vec3 uC4;
uniform float uIsLight;
uniform float uColorStrength;
uniform float uEdgeStrength;
uniform float uHairlineOpacity;

const float PI = 3.14159265359;

float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
}

float easeOutCubic(float x) {
    float inv = 1.0 - clamp(x, 0.0, 1.0);
    return 1.0 - inv * inv * inv;
}

float easeInOutCubic(float x) {
    x = clamp(x, 0.0, 1.0);
    return x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) * 0.5;
}

// 5 色循环流光调色板
vec3 sampleSpectrum(float t) {
    float f = fract(t) * 5.0;
    float k = smoothstep(0.0, 1.0, fract(f));
    if (f < 1.0) return mix(uC1, uC2, k);
    if (f < 2.0) return mix(uC2, uC3, k);
    if (f < 3.0) return mix(uC3, uC4, k);
    if (f < 4.0) return mix(uC4, uC0, k);
    return mix(uC0, uC1, k);
}

// 柔和合成：深色背景偏 screen 发光，浅色背景兼顾饱和度与通透感
vec3 blendLuminous(vec3 base, vec3 tint, float amount) {
    float a = clamp(amount, 0.0, 1.0);
    vec3 screened = 1.0 - (1.0 - base) * (1.0 - tint);
    vec3 glazed = mix(base, tint, 0.78);
    vec3 target = mix(screened, glazed, uIsLight * 0.62);
    return mix(base, target, a);
}

vec3 sampleViews(vec2 uv, float revealMask) {
    vec2 clamped = clamp(uv, vec2(0.001), vec2(0.999));
    if (revealMask <= 0.001) return texture(uPrevTex, clamped).rgb;
    if (revealMask >= 0.999) return texture(uNextTex, clamped).rgb;
    vec3 prevC = texture(uPrevTex, clamped).rgb;
    vec3 nextC = texture(uNextTex, clamped).rgb;
    return mix(prevC, nextC, revealMask);
}

// 计算到「底部中心胶囊弧形波前」的有向距离与法向
// 对应 libraries.dev/waves Vertical 模式：以底部中间水平脊线为核，向上拱起扩散
void evalVerticalWaveField(
    vec2 uv,
    float aspect,
    float travel,
    out float distToCore,
    out vec2 normalUv,
    out float alongParam
) {
    // 源点位于底部中间 (0.5, -0.02)，随波前推进脊线略微舒展
    vec2 p = vec2((uv.x - 0.5) * aspect, uv.y + 0.02);

    // 底部宽脊线：让波前呈现宽阔的弧形穹顶而非细小圆点
    float halfSpine = aspect * mix(0.20, 0.30, travel);
    // 垂直方向轻微压扁，使弧顶居中领跑、两侧柔和滞后
    float squashX = mix(0.86, 0.94, travel);

    vec2 q = vec2(p.x * squashX, p.y);
    float clampedX = clamp(q.x, -halfSpine, halfSpine);
    vec2 closest = vec2(clampedX, 0.0);
    vec2 diff = q - closest;

    distToCore = length(diff);
    vec2 nScaled = distToCore > 0.0001 ? diff / distToCore : vec2(0.0, 1.0);
    normalUv = normalize(vec2(nScaled.x * squashX / max(0.001, aspect), nScaled.y));

    // 沿波前横向参数 (0..1)，用于颜色流动与起伏
    alongParam = clamp(uv.x, 0.0, 1.0);
}

void main() {
    float aspect = uResolution.x / max(1.0, uResolution.y);

    // ------------------------------------------------------------------------
    // 时间轴规划 (总时长 1.6s，按比例保留 libraries.dev/waves 节奏)
    // - 蓄力阶段 (Anticipation): 0.00 -> 0.24 (~380ms，先快收缓停，再顺着波纹推出平滑释放)
    // - 主波前推进 (Travel):      0.11 -> 0.80 (~1100ms，丝滑舒展)
    // - 边缘彩晕驻留消散 (Edge):  0.22 -> 1.00 (波前过境后驻留再缓缓淡出)
    // ------------------------------------------------------------------------
    float pullPhase = clamp(uProgress / 0.24, 0.0, 1.0);
    float pullPeak = 0.42;
    float pullInT = clamp(pullPhase / pullPeak, 0.0, 1.0);
    float pullOutT = clamp((pullPhase - pullPeak) / (1.0 - pullPeak), 0.0, 1.0);
    float pullIn = mix(easeInOutCubic(pullInT), easeOutCubic(pullInT), 0.60);
    float pullOut = 1.0 - easeInOutCubic(pullOutT);
    float pullEnv = pullPhase < pullPeak ? pullIn : pullOut;
    float travelRaw = clamp((uProgress - 0.11) / 0.69, 0.0, 1.0);
    // 前段柔和加速，中后段舒展减速，避免一闪而过
    float travel = mix(easeInOutCubic(travelRaw), easeOutCubic(travelRaw), 0.52);

    float distToCore;
    vec2 normalUv;
    float alongParam;
    evalVerticalWaveField(vUv, aspect, travel, distToCore, normalUv, alongParam);

    // 计算覆盖视口顶角所需的完整半径（匹配胶囊脊线几何）
    float topCornerHalfSpine = aspect * 0.30;
    float topCornerDx = max(0.0, (0.5 * aspect) * 0.94 - topCornerHalfSpine);
    float maxRadius = length(vec2(topCornerDx, 1.04));

    // 有机波前微起伏（波峰如液态玻璃般轻微荡漾）
    float waveRipple = (
        sin(alongParam * PI * 3.0 + uTime * 2.8) * 0.018 +
        sin(alongParam * PI * 5.0 - uTime * 3.6 + 1.2) * 0.009
    ) * sin(travelRaw * PI);

    // 厚实光学透镜带宽（对应 Lens width ~150pt）
    float lensWidth = mix(0.14, 0.24, travel);
    float frontRadius = mix(-0.08, maxRadius + lensWidth * 1.35, travel) + waveRipple;

    // signedDist > 0 表示在波前上方（旧背景），signedDist < 0 表示波前已扫过（新背景）
    float signedDist = distToCore - frontRadius;
    float normD = signedDist / max(0.001, lensWidth);

    // ------------------------------------------------------------------------
    // 1. 蓄力回拉 (Anticipation Pull & Inhale：画面向底部中心轻柔缩小吸入，再涌出波纹)
    // 反向采样需向外偏移 UV，才能在视觉上呈现出向底部中心收缩的效果；边缘平滑衰减避免拉伸伪影
    // ------------------------------------------------------------------------
    vec2 fromBottomCenter = vec2(vUv.x - 0.5, vUv.y);
    float bottomProx = exp(-length(vec2((vUv.x - 0.5) * aspect, vUv.y)) * 1.9);
    float pullEdgeDamp = smoothstep(0.0, 0.12, vUv.x)
        * smoothstep(1.0, 0.88, vUv.x)
        * smoothstep(1.0, 0.88, vUv.y);
    vec2 pullOffset = fromBottomCenter * (0.042 * pullEnv * (0.45 + 0.55 * bottomProx) * pullEdgeDamp);

    // ------------------------------------------------------------------------
    // 2. 新旧背景柔和切换遮罩 + 液态透镜膨胀折射 (Swell)
    // ------------------------------------------------------------------------
    float revealMask = uProgress < 0.11 ? 0.0 : smoothstep(lensWidth * 0.42, -lensWidth * 0.42, signedDist);

    float waveActive = smoothstep(0.08, 0.20, uProgress) * (1.0 - smoothstep(0.72, 0.88, uProgress));
    float swellEnv = exp(-normD * normD * 2.15) * waveActive;
    float tightCrest = exp(-normD * normD * 13.5) * waveActive;

    // 透镜双极折射：前沿轻微压缩，波峰隆起放大，后沿顺滑回弹
    float lensPush = (-normD * exp(-normD * normD * 1.85) * 0.088 + swellEnv * 0.024) * waveActive;
    vec2 warpedUv = vUv + pullOffset + normalUv * lensPush;

    // ------------------------------------------------------------------------
    // 3. 多采样渐进模糊 (Progressive Blur) + 鲜明 RGB 色散 (Chromatic Aberration)
    // ------------------------------------------------------------------------
    float blurRadius = 0.028 * swellEnv;
    float chromaSplit = 0.020 * swellEnv;

    // 远离波峰（swellEnv 趋近 0）时模糊与色散均为 0，直接单次采样，跳过 27 次冗余纹理查询
    vec3 color;
    if (swellEnv < 0.002) {
        color = sampleViews(warpedUv, revealMask);
    } else {
        // 沿着波前法向 + 轻微切向做 9-tap 渐进模糊，波峰处柔和厚重，远离波峰完全锐利
        vec2 tangentUv = vec2(-normalUv.y, normalUv.x);
        vec3 colorAccum = vec3(0.0);
        float weightSum = 0.0;

        for (int i = -4; i <= 4; i++) {
            float fi = float(i);
            float w = exp(-fi * fi * 0.24);
            vec2 radialShift = normalUv * (fi * blurRadius * 0.36);
            vec2 subtleCross = tangentUv * (sin(fi * 1.7) * blurRadius * 0.08);
            vec2 tapBase = warpedUv + radialShift + subtleCross;

            // RGB 三通道沿法向错开，形成棱镜色散边
            float r = sampleViews(tapBase + normalUv * chromaSplit, revealMask).r;
            float g = sampleViews(tapBase, revealMask).g;
            float b = sampleViews(tapBase - normalUv * chromaSplit, revealMask).b;

            colorAccum += vec3(r, g, b) * w;
            weightSum += w;
        }

        color = colorAccum / max(0.001, weightSum);
    }

    // ------------------------------------------------------------------------
    // 4. 多色调波峰光带、前沿亮白玻璃脊线与尾迹
    // ------------------------------------------------------------------------
    float colorPhase = alongParam * 0.92 - uTime * 0.24 + normD * 0.26
        + sin(alongParam * PI * 2.0 + uTime * 1.1) * 0.08;
    vec3 bandColor = sampleSpectrum(colorPhase) * 0.55
        + sampleSpectrum(colorPhase + 0.14) * 0.25
        + sampleSpectrum(colorPhase - 0.14) * 0.20;

    // 波前稍后方的渐变彩色尾迹（wake），在波峰后拖出丝滑光晕
    float behind = max(-signedDist, 0.0);
    float wake = smoothstep(0.0, lensWidth * 0.25, behind)
        * exp(-behind / (lensWidth * 1.35))
        * waveActive;
    vec3 wakeColor = mix(bandColor, uC0, smoothstep(0.0, lensWidth * 1.8, behind));

    // 波前极轻微暗雾（ahead haze），衬托前沿亮白高光线
    float aheadHaze = smoothstep(0.0, lensWidth * 0.12, signedDist)
        * exp(-max(signedDist, 0.0) / (lensWidth * 0.45))
        * waveActive * (0.10 - 0.04 * uIsLight);
    color *= (1.0 - aheadHaze);

    // 合成尾迹与主彩光带
    color = blendLuminous(color, wakeColor, wake * 0.46 * uColorStrength);
    color = blendLuminous(color, bandColor, swellEnv * 0.62 * uColorStrength);

    // 前沿清亮白/淡彩玻璃脊线（hairline crest）
    vec3 crestHighlight = mix(bandColor, vec3(1.0), 0.72);
    color = blendLuminous(color, crestHighlight, tightCrest * 0.68 * uColorStrength);

    // 蓄力阶段底部中心聚光辉光
    float gatherGlow = exp(-length(vec2((vUv.x - 0.5) * aspect * 0.75, vUv.y * 2.6)) * 2.2)
        * pullEnv * (1.0 - smoothstep(0.14, 0.28, uProgress));
    color = blendLuminous(color, bandColor, gatherGlow * 0.65 * uColorStrength);

    // ------------------------------------------------------------------------
    // 5. 随波前漂浮上升的柔和微粒 (Drifting Sparkle Particles)
    // ------------------------------------------------------------------------
    float particleBand = clamp(swellEnv * 1.15 + wake * 0.55 + gatherGlow * 0.7, 0.0, 1.0);
    if (particleBand > 0.002) {
        float sparkleMask = 0.0;
        // 两层不同尺度的微粒随波前向上漂浮，呈现景深与自然闪烁
        for (int layer = 0; layer < 2; layer++) {
            float fl = float(layer);
            float cellSize = (layer == 0 ? 28.0 : 42.0) * uDpr;
            vec2 drift = vec2(0.0, -uTime * (layer == 0 ? 68.0 : 42.0) * uDpr);
            vec2 pCoord = vUv * uResolution + drift;
            vec2 cell = floor(pCoord / cellSize);
            float rnd = hash21(cell + fl * 37.1);

            if (rnd > 0.72) {
                vec2 jitter = vec2(fract(rnd * 19.3), fract(rnd * 73.7)) * 0.62 + 0.19;
                vec2 local = fract(pCoord / cellSize) - jitter;
                float r = length(local) * cellSize;
                float dotSize = mix(1.4, 3.2, fract(rnd * 41.7)) * uDpr;
                float dotGlow = smoothstep(dotSize, dotSize * 0.18, r);
                float twinkle = 0.45 + 0.55 * sin(uTime * (6.5 + fl * 3.0) + rnd * 62.83);
                sparkleMask += dotGlow * twinkle * (layer == 0 ? 0.75 : 0.55);
            }
        }
        color = blendLuminous(color, mix(bandColor, vec3(1.0), 0.68), clamp(sparkleMask * particleBand * 0.75, 0.0, 0.85));
    }

    // ------------------------------------------------------------------------
    // 6. 随波前逐段点亮的视口边缘彩晕 + 1.5px 玻璃高光线 (Edge Glow & Hairline)
    // ------------------------------------------------------------------------
    vec2 px = vUv * uResolution;
    float edgeDistPx = min(min(px.x, uResolution.x - px.x), min(px.y, uResolution.y - px.y));
    float edgeWidthPx = 26.0 * uDpr;

    // 边缘仅在波前经过该处后才点亮（自下而上依次流过左右边，最后抵达顶边），
    // 并在画面中央已恢复清晰后继续驻留，最后自然消散
    float passedEdge = smoothstep(lensWidth * 0.30, -lensWidth * 0.25, signedDist);
    float edgeLingerFade = 1.0 - easeInOutCubic(clamp((uProgress - 0.66) / 0.34, 0.0, 1.0));
    float edgePresence = passedEdge * edgeLingerFade * smoothstep(0.06, 0.16, uProgress);

    // 沿视口周界的轻微脉动（rimPulse），让边缘彩晕像流动的光学折射而非静态描边
    float perimeterCoord = (vUv.x + vUv.y) * 1.15;
    float rimPulse = 0.82 + 0.18 * sin(perimeterCoord * PI * 3.0 - uTime * 2.4)
        + 0.10 * sin(perimeterCoord * PI * 6.0 + uTime * 1.7);

    vec3 edgeColor = sampleSpectrum(perimeterCoord * 0.55 - uTime * 0.18);
    float softEdgeGlow = exp(-edgeDistPx / edgeWidthPx) * edgePresence * rimPulse * 0.58 * uEdgeStrength;
    float innerEdgeCore = exp(-edgeDistPx / (7.5 * uDpr)) * edgePresence * rimPulse * 0.42 * uEdgeStrength;

    // 1.5px 精细玻璃边缘高光线
    float hairlineWidthPx = 1.5 * uDpr;
    float hairline = (1.0 - smoothstep(hairlineWidthPx * 0.4, hairlineWidthPx * 1.65, edgeDistPx))
        * edgePresence * 0.78 * uHairlineOpacity;

    color = blendLuminous(color, edgeColor, softEdgeGlow);
    color = blendLuminous(color, mix(edgeColor, vec3(1.0), 0.35), innerEdgeCore);
    color = blendLuminous(color, mix(edgeColor, vec3(1.0), 0.68), hairline);

    fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

export function hasLiveAnimatedLayer(input: BackgroundSnapshotInput): boolean {
    return Boolean(
        input.showCloudSky ||
        input.showCloudSea ||
        input.globeColor ||
        (input.wallpaperUrl && input.isVideo),
    );
}

/**
 * 为包含实时动画图层（云朵 / 云海 / 地球 / 视频）的背景创建轻量逐帧合成器：
 * 仅预先渲染一次静态底图，后续每帧只做 2D drawImage 叠加实时画布，供波纹过渡期间无缝更新纹理。
 */
export async function createLiveSnapshotUpdater(
    input: BackgroundSnapshotInput,
    targetCanvas: HTMLCanvasElement,
): Promise<(() => HTMLCanvasElement | null) | null> {
    if (!hasLiveAnimatedLayer(input)) return null;

    const isVideoBg = Boolean(input.wallpaperUrl && input.isVideo);
    const staticBaseCanvas = isVideoBg
        ? null
        : await renderBackgroundSnapshot({
              ...input,
              globeColor: null,
              showCloudSky: false,
              showCloudSea: false,
          });

    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return null;

    return () => {
        const width = targetCanvas.width;
        const height = targetCanvas.height;
        if (width === 0 || height === 0) return null;

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;

        if (isVideoBg) {
            const videoEl = input.containerEl?.querySelector<HTMLVideoElement>('video');
            if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
                ctx.fillStyle = '#1c1c1e';
                ctx.fillRect(0, 0, width, height);
                drawCover(ctx, videoEl, width, height);
            }
        } else if (staticBaseCanvas) {
            ctx.drawImage(staticBaseCanvas, 0, 0, width, height);
        }

        drawLiveCanvasOverlays(ctx, input, width, height);
        ctx.restore();
        return targetCanvas;
    };
}

export interface PlayWaveOptions {
    prevCanvas: HTMLCanvasElement;
    nextCanvas: HTMLCanvasElement;
    getPrevFrame?: () => HTMLCanvasElement | null;
    getNextFrame?: () => HTMLCanvasElement | null;
    origin: WaveOrigin;
    palette: WavePaletteKey;
    durationMs?: number;
    onRevealStart?: () => void;
    onFinish?: () => void;
}

export class DistortionWaveEngine {
    private canvas: HTMLCanvasElement;
    private gl: WebGL2RenderingContext | null = null;
    private program: WebGLProgram | null = null;
    private vao: WebGLVertexArrayObject | null = null;
    private prevTex: WebGLTexture | null = null;
    private nextTex: WebGLTexture | null = null;
    private uniforms: {
        uPrevTex: WebGLUniformLocation | null;
        uNextTex: WebGLUniformLocation | null;
        uResolution: WebGLUniformLocation | null;
        uDpr: WebGLUniformLocation | null;
        uProgress: WebGLUniformLocation | null;
        uTime: WebGLUniformLocation | null;
        uC0: WebGLUniformLocation | null;
        uC1: WebGLUniformLocation | null;
        uC2: WebGLUniformLocation | null;
        uC3: WebGLUniformLocation | null;
        uC4: WebGLUniformLocation | null;
        uIsLight: WebGLUniformLocation | null;
        uColorStrength: WebGLUniformLocation | null;
        uEdgeStrength: WebGLUniformLocation | null;
        uHairlineOpacity: WebGLUniformLocation | null;
    } | null = null;

    private rafId: number | null = null;
    private playing = false;
    private holding = false;
    private initialized = false;
    private unsupported = false;

    constructor(canvas: HTMLCanvasElement) {
        this.canvas = canvas;
    }

    public isPlaying(): boolean {
        return this.playing;
    }

    public init(): boolean {
        if (this.initialized) return true;
        if (this.unsupported) return false;

        const gl = this.canvas.getContext('webgl2', {
            alpha: false,
            antialias: false,
            depth: false,
            stencil: false,
            premultipliedAlpha: false,
            preserveDrawingBuffer: true,
            powerPreference: 'high-performance',
        });

        if (!gl) {
            this.unsupported = true;
            return false;
        }

        const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
        const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
        if (!vs || !fs) {
            this.unsupported = true;
            return false;
        }

        const program = gl.createProgram();
        if (!program) {
            this.unsupported = true;
            return false;
        }

        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);

        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            console.warn('[DistortionWave] Program link failed:', gl.getProgramInfoLog(program));
            gl.deleteProgram(program);
            this.unsupported = true;
            return false;
        }

        const vao = gl.createVertexArray();
        const prevTex = this.createTexture(gl);
        const nextTex = this.createTexture(gl);
        if (!vao || !prevTex || !nextTex) {
            this.unsupported = true;
            return false;
        }

        this.gl = gl;
        this.program = program;
        this.vao = vao;
        this.prevTex = prevTex;
        this.nextTex = nextTex;
        this.uniforms = {
            uPrevTex: gl.getUniformLocation(program, 'uPrevTex'),
            uNextTex: gl.getUniformLocation(program, 'uNextTex'),
            uResolution: gl.getUniformLocation(program, 'uResolution'),
            uDpr: gl.getUniformLocation(program, 'uDpr'),
            uProgress: gl.getUniformLocation(program, 'uProgress'),
            uTime: gl.getUniformLocation(program, 'uTime'),
            uC0: gl.getUniformLocation(program, 'uC0'),
            uC1: gl.getUniformLocation(program, 'uC1'),
            uC2: gl.getUniformLocation(program, 'uC2'),
            uC3: gl.getUniformLocation(program, 'uC3'),
            uC4: gl.getUniformLocation(program, 'uC4'),
            uIsLight: gl.getUniformLocation(program, 'uIsLight'),
            uColorStrength: gl.getUniformLocation(program, 'uColorStrength'),
            uEdgeStrength: gl.getUniformLocation(program, 'uEdgeStrength'),
            uHairlineOpacity: gl.getUniformLocation(program, 'uHairlineOpacity'),
        };

        this.initialized = true;
        return true;
    }

    private compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
        const shader = gl.createShader(type);
        if (!shader) return null;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            console.warn('[DistortionWave] Shader compile failed:', gl.getShaderInfoLog(shader));
            gl.deleteShader(shader);
            return null;
        }
        return shader;
    }

    private createTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
        const tex = gl.createTexture();
        if (!tex) return null;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return tex;
    }

    private uploadTexture(gl: WebGL2RenderingContext, tex: WebGLTexture, unit: number, source: HTMLCanvasElement): void {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }

    private updateTexture(gl: WebGL2RenderingContext, tex: WebGLTexture, unit: number, source: HTMLCanvasElement): void {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }

    /** 将当前正在播放或持帧的 WebGL 画面复制到 2D canvas，用于连续快速切换时无缝衔接 */
    public captureCurrentFrame(): HTMLCanvasElement | null {
        if ((!this.playing && !this.holding) || this.canvas.width === 0 || this.canvas.height === 0) return null;
        const copy = document.createElement('canvas');
        copy.width = this.canvas.width;
        copy.height = this.canvas.height;
        const ctx = copy.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(this.canvas, 0, 0);
        return copy;
    }

    public cancel(): void {
        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
        this.playing = false;
        this.holding = false;
    }

    /** 在等待新背景快照期间静止展示上一帧，避免 DOM 切换产生 1 帧闪烁 */
    public holdFrame(sourceCanvas: HTMLCanvasElement): boolean {
        if (!this.init() || !this.gl || !this.program || !this.vao || !this.prevTex || !this.nextTex || !this.uniforms) {
            return false;
        }

        this.cancel();

        const gl = this.gl;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const width = Math.max(1, Math.round(window.innerWidth * dpr));
        const height = Math.max(1, Math.round(window.innerHeight * dpr));

        if (this.canvas.width !== width || this.canvas.height !== height) {
            this.canvas.width = width;
            this.canvas.height = height;
        }

        gl.viewport(0, 0, width, height);
        this.uploadTexture(gl, this.prevTex, 0, sourceCanvas);
        this.uploadTexture(gl, this.nextTex, 1, sourceCanvas);

        gl.useProgram(this.program);
        gl.bindVertexArray(this.vao);
        gl.uniform1i(this.uniforms.uPrevTex, 0);
        gl.uniform1i(this.uniforms.uNextTex, 1);
        gl.uniform2f(this.uniforms.uResolution, width, height);
        gl.uniform1f(this.uniforms.uDpr, dpr);
        gl.uniform1f(this.uniforms.uProgress, 0);
        gl.uniform1f(this.uniforms.uTime, 0);
        gl.uniform3f(this.uniforms.uC0, 0, 0, 0);
        gl.uniform3f(this.uniforms.uC1, 0, 0, 0);
        gl.uniform3f(this.uniforms.uC2, 0, 0, 0);
        gl.uniform3f(this.uniforms.uC3, 0, 0, 0);
        gl.uniform3f(this.uniforms.uC4, 0, 0, 0);
        gl.uniform1f(this.uniforms.uIsLight, 0);
        gl.uniform1f(this.uniforms.uColorStrength, 0);
        gl.uniform1f(this.uniforms.uEdgeStrength, 0);
        gl.uniform1f(this.uniforms.uHairlineOpacity, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.holding = true;
        return true;
    }

    public play(options: PlayWaveOptions): boolean {
        if (!this.init() || !this.gl || !this.program || !this.vao || !this.prevTex || !this.nextTex || !this.uniforms) {
            return false;
        }

        this.cancel();

        const gl = this.gl;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const width = Math.max(1, Math.round(window.innerWidth * dpr));
        const height = Math.max(1, Math.round(window.innerHeight * dpr));

        if (this.canvas.width !== width || this.canvas.height !== height) {
            this.canvas.width = width;
            this.canvas.height = height;
        }

        gl.viewport(0, 0, width, height);
        this.uploadTexture(gl, this.prevTex, 0, options.prevCanvas);
        this.uploadTexture(gl, this.nextTex, 1, options.nextCanvas);

        const palette = WAVE_PALETTES[options.palette];
        // 默认 1.6s 完整节奏（含蓄力、主波推进与边缘驻留消散）
        const durationMs = options.durationMs ?? 1600;

        gl.useProgram(this.program);
        gl.bindVertexArray(this.vao);
        gl.uniform1i(this.uniforms.uPrevTex, 0);
        gl.uniform1i(this.uniforms.uNextTex, 1);
        gl.uniform2f(this.uniforms.uResolution, width, height);
        gl.uniform1f(this.uniforms.uDpr, dpr);
        gl.uniform3fv(this.uniforms.uC0, palette.c0);
        gl.uniform3fv(this.uniforms.uC1, palette.c1);
        gl.uniform3fv(this.uniforms.uC2, palette.c2);
        gl.uniform3fv(this.uniforms.uC3, palette.c3);
        gl.uniform3fv(this.uniforms.uC4, palette.c4);
        gl.uniform1f(this.uniforms.uIsLight, palette.isLight);
        gl.uniform1f(this.uniforms.uColorStrength, palette.colorStrength);
        gl.uniform1f(this.uniforms.uEdgeStrength, palette.edgeStrength);
        gl.uniform1f(this.uniforms.uHairlineOpacity, palette.hairlineOpacity);

        this.playing = true;
        this.holding = false;
        const startTime = performance.now();
        let revealNotified = false;
        let lastLiveUploadTime = startTime;
        // 动态背景（云朵 / 云海 / 地球 / 视频）在 1.6s 过渡期内按 20fps 同步刷新纹理，
        // 既保持动态背景丝滑流动，又将跨上下文 GPU 回读与 texSubImage2D 带宽降低 70%–85%
        const LIVE_TEX_UPDATE_INTERVAL_MS = 50;

        const drawFrame = (now: number) => {
            if (!this.playing || !this.gl || !this.uniforms) return;

            const elapsed = Math.max(0, now - startTime);
            const progress = Math.min(1, elapsed / durationMs);

            if (elapsed > 0 && now - lastLiveUploadTime >= LIVE_TEX_UPDATE_INTERVAL_MS) {
                lastLiveUploadTime = now;
                if (options.getPrevFrame && this.prevTex && progress < 0.85) {
                    const livePrev = options.getPrevFrame();
                    if (livePrev) {
                        this.updateTexture(gl, this.prevTex, 0, livePrev);
                    }
                }
                if (options.getNextFrame && this.nextTex && progress >= 0.08) {
                    const liveNext = options.getNextFrame();
                    if (liveNext) {
                        this.updateTexture(gl, this.nextTex, 1, liveNext);
                    }
                }
            }

            gl.uniform1f(this.uniforms.uProgress, progress);
            gl.uniform1f(this.uniforms.uTime, elapsed * 0.001);
            gl.drawArrays(gl.TRIANGLES, 0, 3);

            if (!revealNotified && progress >= 0.11) {
                revealNotified = true;
                options.onRevealStart?.();
            }

            if (progress < 1) {
                this.rafId = requestAnimationFrame(drawFrame);
            } else {
                this.rafId = null;
                this.playing = false;
                if (!revealNotified) {
                    revealNotified = true;
                    options.onRevealStart?.();
                }
                options.onFinish?.();
            }
        };

        // 同步绘制首帧，避免切换瞬间出现空白闪烁
        drawFrame(startTime);
        return true;
    }

    public destroy(): void {
        this.cancel();
        if (this.gl) {
            if (this.prevTex) this.gl.deleteTexture(this.prevTex);
            if (this.nextTex) this.gl.deleteTexture(this.nextTex);
            if (this.vao) this.gl.deleteVertexArray(this.vao);
            if (this.program) this.gl.deleteProgram(this.program);
        }
        this.gl = null;
        this.program = null;
        this.vao = null;
        this.prevTex = null;
        this.nextTex = null;
        this.uniforms = null;
        this.initialized = false;
    }
}
