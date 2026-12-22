/**
 * 背景 WebGL 帧率协同调度状态（零 React 重渲染开销）
 * - 在用户拖拽/缩放/编辑贴纸期间，适度降低背景云朵/云海渲染帧率，把 GPU 预算让给 UI 合成
 * - 在 DistortionWave 切换波纹播放期间，将背景云朵/云海同步降频至波纹纹理刷新频率，避免双 WebGL 上下文争抢 GPU
 */

let uiInteractingCount = 0;
let waveTransitioning = false;

export function beginUiInteraction(): () => void {
    uiInteractingCount++;
    let released = false;
    return () => {
        if (released) return;
        released = true;
        uiInteractingCount = Math.max(0, uiInteractingCount - 1);
    };
}

export function isUiInteracting(): boolean {
    return uiInteractingCount > 0;
}

export function setWaveTransitioning(active: boolean): void {
    waveTransitioning = active;
}

export function isWaveTransitioning(): boolean {
    return waveTransitioning;
}

/**
 * 根据当前交互与动画状态返回动态背景的目标最小帧间隔（毫秒）：
 * - 点击打散波纹或调色板过渡：60fps（16ms）保证即时响应
 * - 切换波纹播放中：20fps（50ms）与波纹快照刷新对齐，避免双 WebGL 争抢
 * - 拖拽/缩放/编辑贴纸中：15fps（66ms）让出 GPU 给 60/120fps 贴纸交互
 * - 常规悠闲漂移：30fps（33ms）视觉与 60/120fps 无异，GPU 负载降低 50%–75%
 */
export function getAdaptiveBgFrameIntervalMs(
    hasActiveInteraction: boolean,
    isPaletteTransitioning: boolean,
): number {
    if (waveTransitioning) return 50;
    if (uiInteractingCount > 0) return 66;
    if (hasActiveInteraction || isPaletteTransitioning) return 16;
    return 33;
}
