import React from 'react';
import { useThemeData } from '@/features/theme/context/ThemeContext';
import {
    DistortionWaveEngine,
    beginThemeDomHold,
    consumeThemeTransitionOrigin,
    createLiveSnapshotUpdater,
    flushThemeDomSync,
    renderBackgroundSnapshot,
    renderBackgroundSnapshotSync,
    type BackgroundSnapshotInput,
} from '@/features/theme/utils/distortionWave';
import { setWaveTransitioning } from '@/features/theme/utils/bgPerfMode';
import { GlobeTexture } from './GlobeTexture';
import { CloudSkyEffect, prewarmCloudSkyNoise } from './CloudSkyEffect';
import { CloudSeaEffect, prewarmCloudSeaNoise } from './CloudSeaEffect';
import styles from './Background.module.css';

// 辅助函数：从背景值中提取 URL
// 仅当背景是纯壁纸图像（无纹理叠加）时返回 URL
const extractWallpaperUrl = (bgValue: string): string | null => {
    // 如果背景包含逗号，则它具有多个图层（例如，纹理 + 颜色）
    // 在这种情况下，我们应该将其渲染为具有背景样式的 div，而不是 img
    if (bgValue.includes(',')) {
        return null;
    }
    // 仅当整个值是单个 url() 且不是 data URL（data URL 是纹理）时匹配
    const match = bgValue.match(/^url\(['"]?([^'"]+)['"]?\)$/);
    if (match && !match[1].startsWith('data:')) {
        return match[1];
    }
    return null;
};

const prefersReducedMotion = (): boolean =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const waitNextFrame = (): Promise<void> =>
    new Promise((resolve) => requestAnimationFrame(() => resolve()));

const waitForGlobeCanvas = async (
    container: HTMLElement | null,
    expectedColor: string,
    maxFrames = 12,
): Promise<void> => {
    if (!container) return;
    for (let i = 0; i < maxFrames; i++) {
        const canvases = container.querySelectorAll<HTMLCanvasElement>('canvas[data-bg-layer="globe"]');
        for (const canvas of canvases) {
            if (canvas.width > 0 && canvas.height > 0 && canvas.dataset.globeColor === expectedColor) {
                return;
            }
        }
        await waitNextFrame();
    }
};

const waitForCloudCanvas = async (
    container: HTMLElement | null,
    layerName: 'clouds' | 'cloud-sea',
    maxFrames = 12,
): Promise<void> => {
    if (!container) return;
    for (let i = 0; i < maxFrames; i++) {
        const canvas = container.querySelector<HTMLCanvasElement>(`canvas[data-bg-layer="${layerName}"]`);
        if (canvas && canvas.width > 0 && canvas.height > 0) {
            return;
        }
        await waitNextFrame();
    }
};

export const Background: React.FC = React.memo(() => {
    const {
        theme,
        gradientId,
        solidId,
        skyTimeMode,
        isUsingDefaultSky,
        texture,
        glassEffect,
        showCloudSky,
        showCloudSea,
        wallpaper,
        wallpaperId,
        backgroundBaseValue,
        backgroundTextureValue,
        backgroundTextureTileSize,
        backgroundGlobeColor,
        backgroundBlendMode,
        wallpaperType,
    } = useThemeData();

    // ========================================================================
    // 性能优化: 使用递增计数器代替 Date.now() 作为图层 ID
    // 避免 zIndex 使用过大的时间戳值
    // ========================================================================
    const layerIdCounter = React.useRef(0);
    const getNextLayerId = () => ++layerIdCounter.current;

    const containerRef = React.useRef<HTMLDivElement>(null);
    const waveCanvasRef = React.useRef<HTMLCanvasElement>(null);
    const waveEngineRef = React.useRef<DistortionWaveEngine | null>(null);
    const prevSnapshotCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const prevSnapshotInputRef = React.useRef<BackgroundSnapshotInput | null>(null);
    const prevIntentKeyRef = React.useRef<string | null>(null);
    const transitionSeqRef = React.useRef(0);
    const isMountedRef = React.useRef(false);
    const isWavePendingRef = React.useRef(false);

    const [isWaveVisible, setIsWaveVisible] = React.useState(false);

    const showWaveCanvasSync = React.useCallback(() => {
        waveCanvasRef.current?.classList.remove(styles.waveCanvasHidden);
        setIsWaveVisible(true);
    }, []);

    const hideWaveCanvasSync = React.useCallback(() => {
        waveCanvasRef.current?.classList.add(styles.waveCanvasHidden);
        setIsWaveVisible(false);
    }, []);

    // 管理基础图层 (淡入淡出，波纹切换时立即切换并由 WebGL 画布接管过渡)
    const [baseLayers, setBaseLayers] = React.useState<Array<{
        id: number;
        value: string;
        wallpaperUrl: string | null;
        isVideo: boolean;
        visible: boolean;
    }>>([]);

    // 管理纹理图层
    const [textureLayers, setTextureLayers] = React.useState<Array<{
        id: number;
        value: string | null;
        tileSize: string;
        visible: boolean;
    }>>([]);

    // 管理地球纹理图层
    const [globeLayers, setGlobeLayers] = React.useState<Array<{
        id: number;
        color: string;
        visible: boolean;
    }>>([]);

    // 管理毛玻璃主题云朵天空 / 云海图层
    const [cloudMounted, setCloudMounted] = React.useState<boolean>(showCloudSky);
    const [cloudVisible, setCloudVisible] = React.useState<boolean>(showCloudSky);
    const [cloudSeaMounted, setCloudSeaMounted] = React.useState<boolean>(showCloudSea);
    const [cloudSeaVisible, setCloudSeaVisible] = React.useState<boolean>(showCloudSea);

    // 供外部判断当前切换是否应使用即时 DOM 替换（交由 WebGL 波纹过渡）
    const useWaveModeRef = React.useRef(false);

    // 用于区分「主动切换主题/背景」与「自动天空渐变每分钟静默微调」
    const intentKey = [
        theme,
        gradientId ?? '',
        solidId ?? '',
        skyTimeMode,
        texture,
        glassEffect,
        wallpaper ?? '',
        wallpaperId ?? '',
        wallpaperType,
    ].join('|');

    const currentSnapshotInput: BackgroundSnapshotInput = React.useMemo(() => {
        const wallpaperUrl = extractWallpaperUrl(backgroundBaseValue);
        return {
            baseValue: backgroundBaseValue,
            wallpaperUrl,
            isVideo: wallpaperUrl ? wallpaperType === 'video' : false,
            textureValue: backgroundTextureValue,
            textureTileSize: backgroundTextureTileSize,
            globeColor: backgroundGlobeColor,
            showCloudSky,
            showCloudSea,
            blendMode: backgroundBlendMode,
            containerEl: containerRef.current,
        };
    }, [
        backgroundBaseValue,
        wallpaperType,
        backgroundTextureValue,
        backgroundTextureTileSize,
        backgroundGlobeColor,
        showCloudSky,
        showCloudSea,
        backgroundBlendMode,
    ]);

    // 初始化并空闲预热 WebGL 2 引擎及云朵/云海噪点纹理，消除首次切换时的主线程卡顿
    React.useEffect(() => {
        const canvas = waveCanvasRef.current;
        if (!canvas) return;
        const engine = new DistortionWaveEngine(canvas);
        waveEngineRef.current = engine;

        let cancelled = false;
        const prewarmTimer = window.setTimeout(() => {
            if (!cancelled && !prefersReducedMotion()) {
                engine.init();
            }
        }, 120);

        const scheduleIdle = (cb: () => void, delayMs: number): number => {
            return window.setTimeout(() => {
                if (cancelled) return;
                const ric = (window as Window & { requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
                if (typeof ric === 'function') {
                    ric(() => { if (!cancelled) cb(); }, { timeout: 2500 });
                } else {
                    cb();
                }
            }, delayMs);
        };

        const skyNoiseTimer = scheduleIdle(prewarmCloudSkyNoise, 500);
        const seaNoiseTimer = scheduleIdle(prewarmCloudSeaNoise, 1100);

        return () => {
            cancelled = true;
            window.clearTimeout(prewarmTimer);
            window.clearTimeout(skyNoiseTimer);
            window.clearTimeout(seaNoiseTimer);
            setWaveTransitioning(false);
            flushThemeDomSync();
            engine.destroy();
            waveEngineRef.current = null;
        };
    }, []);

    // 窗口尺寸变化时更新已缓存的背景快照，保证下次切换分辨率精确匹配
    React.useEffect(() => {
        let timer: number | null = null;
        const handleResize = () => {
            if (timer !== null) window.clearTimeout(timer);
            timer = window.setTimeout(() => {
                if (waveEngineRef.current?.isPlaying() || isWavePendingRef.current) return;
                const seq = transitionSeqRef.current;
                const snapshotInput: BackgroundSnapshotInput = {
                    ...currentSnapshotInput,
                    containerEl: containerRef.current,
                };
                renderBackgroundSnapshot(snapshotInput).then((canvas) => {
                    if (seq === transitionSeqRef.current) {
                        prevSnapshotCanvasRef.current = canvas;
                    }
                });
            }, 180);
        };

        window.addEventListener('resize', handleResize);
        return () => {
            if (timer !== null) window.clearTimeout(timer);
            window.removeEventListener('resize', handleResize);
        };
    }, [currentSnapshotInput]);

    // 1. 处理基础背景更改
    React.useEffect(() => {
        const layerId = getNextLayerId();
        const wallpaperUrl = extractWallpaperUrl(backgroundBaseValue);

        const newLayer = {
            id: layerId,
            value: backgroundBaseValue,
            wallpaperUrl,
            isVideo: wallpaperUrl ? wallpaperType === 'video' : false,
            visible: useWaveModeRef.current || !isMountedRef.current,
        };

        if (useWaveModeRef.current || !isMountedRef.current) {
            setBaseLayers([newLayer]);
            return;
        }

        setBaseLayers(prev => {
            const activeLayers = prev.slice(-1);
            return [...activeLayers, newLayer];
        });

        const animTimer = setTimeout(() => {
            setBaseLayers(prev => prev.map(l =>
                l.id === layerId ? { ...l, visible: true } : l
            ));
        }, 50);

        const cleanupTimer = setTimeout(() => {
            setBaseLayers(prev => prev.filter(l => l.id === layerId));
        }, 300);

        return () => {
            clearTimeout(animTimer);
            clearTimeout(cleanupTimer);
        };
    }, [backgroundBaseValue, wallpaperType]);

    // 2. 处理纹理更改
    React.useEffect(() => {
        const layerId = getNextLayerId();

        if (!backgroundTextureValue) {
            if (useWaveModeRef.current) {
                setTextureLayers([]);
                return;
            }
            setTextureLayers(prev => prev.map(l => ({ ...l, visible: false })));
            const cleanupTimer = setTimeout(() => {
                setTextureLayers([]);
            }, 300);
            return () => clearTimeout(cleanupTimer);
        }

        const newLayer = {
            id: layerId,
            value: backgroundTextureValue,
            tileSize: backgroundTextureTileSize,
            visible: useWaveModeRef.current || !isMountedRef.current,
        };

        if (useWaveModeRef.current || !isMountedRef.current) {
            setTextureLayers([newLayer]);
            return;
        }

        setTextureLayers(prev => {
            const activeLayers = prev.slice(-1);
            return [...activeLayers, newLayer];
        });

        const animTimer = setTimeout(() => {
            setTextureLayers(prev => prev.map(l =>
                l.id === layerId ? { ...l, visible: true } : l
            ));
        }, 50);

        const cleanupTimer = setTimeout(() => {
            setTextureLayers(prev => prev.filter(l => l.id === layerId));
        }, 300);

        return () => {
            clearTimeout(animTimer);
            clearTimeout(cleanupTimer);
        };
    }, [backgroundTextureValue, backgroundTextureTileSize]);

    // 3. 处理地球纹理更改
    React.useEffect(() => {
        const layerId = getNextLayerId();

        if (!backgroundGlobeColor) {
            if (useWaveModeRef.current) {
                setGlobeLayers([]);
                return;
            }
            setGlobeLayers(prev => prev.map(l => ({ ...l, visible: false })));
            const cleanupTimer = setTimeout(() => {
                setGlobeLayers([]);
            }, 300);
            return () => clearTimeout(cleanupTimer);
        }

        const newLayer = {
            id: layerId,
            color: backgroundGlobeColor,
            visible: useWaveModeRef.current || !isMountedRef.current,
        };

        if (useWaveModeRef.current || !isMountedRef.current) {
            setGlobeLayers([newLayer]);
            return;
        }

        setGlobeLayers(prev => {
            const activeLayers = prev.slice(-1);
            return [...activeLayers, newLayer];
        });

        const animTimer = setTimeout(() => {
            setGlobeLayers(prev => prev.map(l =>
                l.id === layerId ? { ...l, visible: true } : l
            ));
        }, 50);

        const cleanupTimer = setTimeout(() => {
            setGlobeLayers(prev => prev.filter(l => l.id === layerId));
        }, 300);

        return () => {
            clearTimeout(animTimer);
            clearTimeout(cleanupTimer);
        };
    }, [backgroundGlobeColor]);

    // 3.5 处理毛玻璃主题云朵天空显示与淡入淡出
    React.useEffect(() => {
        if (!showCloudSky) {
            if (useWaveModeRef.current) {
                setCloudVisible(false);
                setCloudMounted(false);
                return;
            }
            setCloudVisible(false);
            const cleanupTimer = setTimeout(() => {
                setCloudMounted(false);
            }, 300);
            return () => clearTimeout(cleanupTimer);
        }

        setCloudMounted(true);
        if (useWaveModeRef.current || !isMountedRef.current) {
            setCloudVisible(true);
            return;
        }

        const animTimer = setTimeout(() => {
            setCloudVisible(true);
        }, 50);
        return () => clearTimeout(animTimer);
    }, [showCloudSky]);

    // 3.6 处理毛玻璃主题云海显示与淡入淡出
    React.useEffect(() => {
        if (!showCloudSea) {
            if (useWaveModeRef.current) {
                setCloudSeaVisible(false);
                setCloudSeaMounted(false);
                return;
            }
            setCloudSeaVisible(false);
            const cleanupTimer = setTimeout(() => {
                setCloudSeaMounted(false);
            }, 300);
            return () => clearTimeout(cleanupTimer);
        }

        setCloudSeaMounted(true);
        if (useWaveModeRef.current || !isMountedRef.current) {
            setCloudSeaVisible(true);
            return;
        }

        const animTimer = setTimeout(() => {
            setCloudSeaVisible(true);
        }, 50);
        return () => clearTimeout(animTimer);
    }, [showCloudSea]);

    // 4. 主题 / 背景切换时触发 Distortion Wave 过渡动画
    React.useLayoutEffect(() => {
        const nextInput: BackgroundSnapshotInput = {
            ...currentSnapshotInput,
            containerEl: containerRef.current,
        };

        // 首次挂载：先尝试同步捕获基线快照，再异步补齐图片/动态画布，避免首次切换前快照为空
        if (!isMountedRef.current) {
            isMountedRef.current = true;
            prevIntentKeyRef.current = intentKey;
            prevSnapshotInputRef.current = nextInput;
            const seq = ++transitionSeqRef.current;

            const syncInitial = renderBackgroundSnapshotSync(nextInput);
            if (syncInitial) {
                prevSnapshotCanvasRef.current = syncInitial;
            }

            const captureInitial = async () => {
                await waitNextFrame();
                if (seq !== transitionSeqRef.current) return;
                if (nextInput.globeColor) {
                    await waitForGlobeCanvas(containerRef.current, nextInput.globeColor);
                    if (seq !== transitionSeqRef.current) return;
                }
                if (nextInput.showCloudSky) {
                    await waitForCloudCanvas(containerRef.current, 'clouds');
                    if (seq !== transitionSeqRef.current) return;
                }
                if (nextInput.showCloudSea) {
                    await waitForCloudCanvas(containerRef.current, 'cloud-sea');
                    if (seq !== transitionSeqRef.current) return;
                }
                const canvas = await renderBackgroundSnapshot({
                    ...nextInput,
                    containerEl: containerRef.current,
                });
                if (seq === transitionSeqRef.current) {
                    prevSnapshotCanvasRef.current = canvas;
                }
            };
            void captureInitial();
            return;
        }

        const prevIntentKey = prevIntentKeyRef.current;
        const prevInput = prevSnapshotInputRef.current;
        prevIntentKeyRef.current = intentKey;
        prevSnapshotInputRef.current = nextInput;

        const { origin, fromUserAction } = consumeThemeTransitionOrigin();
        const isIntentionalChange = intentKey !== prevIntentKey || fromUserAction;
        const engine = waveEngineRef.current;

        // 若非主动切换（如每分钟自动天空微调），且当前已有波纹在准备/播放中，则不中断正在进行的过渡
        if (!isIntentionalChange && (engine?.isPlaying() || isWavePendingRef.current)) {
            return;
        }

        // 静默天空时段微调、开启减少动态效果或无 WebGL 2 时，沿用柔和淡入淡出并立即同步主题属性
        if (!isIntentionalChange || prefersReducedMotion() || !engine) {
            useWaveModeRef.current = false;
            isWavePendingRef.current = false;
            flushThemeDomSync();
            const seq = ++transitionSeqRef.current;
            waitNextFrame().then(() => {
                if (seq !== transitionSeqRef.current) return;
                renderBackgroundSnapshot({
                    ...nextInput,
                    containerEl: containerRef.current,
                }).then((canvas) => {
                    if (seq === transitionSeqRef.current) {
                        prevSnapshotCanvasRef.current = canvas;
                    }
                });
            });
            return;
        }

        useWaveModeRef.current = true;
        isWavePendingRef.current = true;
        setWaveTransitioning(true);
        beginThemeDomHold();
        const seq = ++transitionSeqRef.current;

        // 优先截取正在播放/持帧的波纹画面；否则在旧 DOM 尚未替换前同步捕获当前实时画面，最后回退到缓存快照
        const interruptedFrame = engine.captureCurrentFrame();
        const livePrevFrame =
            !interruptedFrame && prevInput
                ? renderBackgroundSnapshotSync({
                      ...prevInput,
                      containerEl: containerRef.current,
                  })
                : null;
        const cachedPrevCanvas = interruptedFrame ?? livePrevFrame ?? prevSnapshotCanvasRef.current;

        // 在浏览器绘制新 DOM 前同步持帧并显示波纹画布，彻底杜绝背景在动画触发前提前切换
        if (cachedPrevCanvas && engine.holdFrame(cachedPrevCanvas)) {
            showWaveCanvasSync();
        }

        const runWave = async () => {
            const prevCanvas =
                cachedPrevCanvas ??
                (prevInput ? await renderBackgroundSnapshot(prevInput) : null);

            if (seq !== transitionSeqRef.current) return;

            if (!cachedPrevCanvas && prevCanvas && engine.holdFrame(prevCanvas)) {
                showWaveCanvasSync();
            }

            // 目标背景包含地球纹理时，等待 GlobeTexture 挂载并用目标颜色完成绘制后再截帧
            if (nextInput.globeColor) {
                await waitForGlobeCanvas(containerRef.current, nextInput.globeColor);
                if (seq !== transitionSeqRef.current) return;
            }
            if (nextInput.showCloudSky) {
                await waitForCloudCanvas(containerRef.current, 'clouds');
                if (seq !== transitionSeqRef.current) return;
            }
            if (nextInput.showCloudSea) {
                await waitForCloudCanvas(containerRef.current, 'cloud-sea');
                if (seq !== transitionSeqRef.current) return;
            }

            const nextLiveInput: BackgroundSnapshotInput = {
                ...nextInput,
                containerEl: containerRef.current,
            };
            const nextCanvas = await renderBackgroundSnapshot(nextLiveInput);

            if (seq !== transitionSeqRef.current) return;

            if (!prevCanvas) {
                prevSnapshotCanvasRef.current = nextCanvas;
                useWaveModeRef.current = false;
                isWavePendingRef.current = false;
                setWaveTransitioning(false);
                flushThemeDomSync();
                hideWaveCanvasSync();
                return;
            }

            // 波纹过渡期间持续合成实时动态图层（云朵 / 云海 / 地球 / 视频），避免切换过程中画面先静止再突然开始运动
            const getNextFrame = await createLiveSnapshotUpdater(nextLiveInput, nextCanvas);
            if (seq !== transitionSeqRef.current) return;

            const sharesMountedLiveLayer = Boolean(
                !interruptedFrame &&
                prevInput &&
                (
                    (prevInput.showCloudSky && nextLiveInput.showCloudSky && prevInput.baseValue === nextLiveInput.baseValue) ||
                    (prevInput.showCloudSea && nextLiveInput.showCloudSea && prevInput.baseValue === nextLiveInput.baseValue) ||
                    (prevInput.globeColor && prevInput.globeColor === nextLiveInput.globeColor) ||
                    (prevInput.wallpaperUrl && prevInput.isVideo && nextLiveInput.isVideo && prevInput.wallpaperUrl === nextLiveInput.wallpaperUrl)
                ),
            );
            const getPrevFrame = sharesMountedLiveLayer && prevInput
                ? await createLiveSnapshotUpdater(
                      { ...prevInput, containerEl: containerRef.current },
                      prevCanvas,
                  )
                : null;
            if (seq !== transitionSeqRef.current) return;

            showWaveCanvasSync();
            const started = engine.play({
                prevCanvas,
                nextCanvas,
                getPrevFrame: getPrevFrame ?? undefined,
                getNextFrame: getNextFrame ?? undefined,
                origin,
                palette: theme,
                durationMs: 1600,
                onRevealStart: () => {
                    if (seq !== transitionSeqRef.current) return;
                    flushThemeDomSync();
                },
                onFinish: () => {
                    if (seq !== transitionSeqRef.current) return;
                    prevSnapshotCanvasRef.current = nextCanvas;
                    useWaveModeRef.current = false;
                    isWavePendingRef.current = false;
                    setWaveTransitioning(false);
                    flushThemeDomSync();
                    hideWaveCanvasSync();
                },
            });

            if (!started) {
                prevSnapshotCanvasRef.current = nextCanvas;
                useWaveModeRef.current = false;
                isWavePendingRef.current = false;
                setWaveTransitioning(false);
                flushThemeDomSync();
                hideWaveCanvasSync();
            }
        };

        void runWave();
    }, [intentKey, currentSnapshotInput, theme, showWaveCanvasSync, hideWaveCanvasSync]);

    return (
        <div ref={containerRef} className={styles.container}>
            {/* 基础背景图层 */}
            {baseLayers.map((layer) => (
                <div key={`base-${layer.id}`} className={styles.layerWrapper} style={{ zIndex: 'var(--z-base)' }}>
                    {layer.wallpaperUrl ? (
                        layer.isVideo ? (
                            <video
                                src={layer.wallpaperUrl}
                                className={styles.layer}
                                autoPlay
                                loop
                                muted
                                playsInline
                                style={{
                                    opacity: layer.visible ? 1 : 0,
                                    zIndex: layer.id,
                                }}
                            />
                        ) : (
                            <img
                                src={layer.wallpaperUrl}
                                alt=""
                                className={styles.layer}
                                style={{
                                    opacity: layer.visible ? 1 : 0,
                                    zIndex: layer.id,
                                }}
                            />
                        )
                    ) : (
                        <div
                            className={styles.layer}
                            style={{
                                background: layer.value,
                                backgroundSize: 'cover',
                                backgroundPosition: 'center',
                                backgroundRepeat: 'no-repeat',
                                opacity: layer.visible ? 1 : 0,
                                zIndex: layer.id,
                            }}
                        />
                    )}
                </div>
            ))}

            {/* 纹理图层 (叠加层) */}
            {textureLayers.map((layer) => layer.value ? (
                <div
                    key={`tex-${layer.id}`}
                    className={styles.layerWrapper}
                    style={{ zIndex: 'var(--z-canvas)', mixBlendMode: backgroundBlendMode as any }}
                >
                    <div
                        className={styles.layer}
                        style={{
                            backgroundImage: layer.value,
                            backgroundSize: layer.tileSize || 'var(--background-size)',
                            backgroundPosition: 'center',
                            backgroundRepeat: 'repeat',
                            opacity: layer.visible ? 1 : 0,
                            zIndex: layer.id,
                        }}
                    />
                </div>
            ) : null)}

            {/* 圆点地球纹理图层 */}
            {globeLayers.map((layer) => (
                <div
                    key={`globe-${layer.id}`}
                    className={styles.layerWrapper}
                    style={{ zIndex: 'var(--z-canvas)', mixBlendMode: backgroundBlendMode as any }}
                >
                    <GlobeTexture
                        color={layer.color}
                        className={styles.layer}
                        style={{
                            opacity: layer.visible ? 1 : 0,
                            zIndex: layer.id,
                        }}
                    />
                </div>
            ))}

            {/* 毛玻璃主题实时云朵天空图层 */}
            {cloudMounted && (
                <div
                    className={styles.layerWrapper}
                    style={{ zIndex: 'var(--z-canvas)' }}
                >
                    <CloudSkyEffect
                        skyTimeMode={skyTimeMode}
                        isDefaultSky={isUsingDefaultSky}
                        gradientId={gradientId}
                        className={styles.layer}
                        style={{
                            opacity: cloudVisible ? 1 : 0,
                        }}
                    />
                </div>
            )}

            {/* 毛玻璃主题实时云海图层 */}
            {cloudSeaMounted && (
                <div
                    className={styles.layerWrapper}
                    style={{ zIndex: 'var(--z-canvas)' }}
                >
                    <CloudSeaEffect
                        skyTimeMode={skyTimeMode}
                        isDefaultSky={isUsingDefaultSky}
                        className={styles.layer}
                        style={{
                            opacity: cloudSeaVisible ? 1 : 0,
                        }}
                    />
                </div>
            )}

            {/* WebGL 2 Distortion Wave 过渡层 */}
            <canvas
                ref={waveCanvasRef}
                className={`${styles.waveCanvas} ${isWaveVisible ? '' : styles.waveCanvasHidden}`}
                aria-hidden="true"
            />
        </div>
    );
});
Background.displayName = 'Background';
