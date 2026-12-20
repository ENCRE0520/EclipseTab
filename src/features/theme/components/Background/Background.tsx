import React from 'react';
import { useThemeData } from '@/features/theme/context/ThemeContext';
import {
    DistortionWaveEngine,
    consumeThemeTransitionOrigin,
    renderBackgroundSnapshot,
    type BackgroundSnapshotInput,
} from '@/features/theme/utils/distortionWave';
import { GlobeTexture } from './GlobeTexture';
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

export const Background: React.FC = () => {
    const {
        theme,
        gradientId,
        solidId,
        skyTimeMode,
        texture,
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

    const [isWaveVisible, setIsWaveVisible] = React.useState(false);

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

    // 供外部判断当前切换是否应使用即时 DOM 替换（交由 WebGL 波纹过渡）
    const useWaveModeRef = React.useRef(false);

    // 用于区分「主动切换主题/背景」与「自动天空渐变每分钟静默微调」
    const intentKey = [
        theme,
        gradientId ?? '',
        solidId ?? '',
        skyTimeMode,
        texture,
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
            blendMode: backgroundBlendMode,
            containerEl: containerRef.current,
        };
    }, [
        backgroundBaseValue,
        wallpaperType,
        backgroundTextureValue,
        backgroundTextureTileSize,
        backgroundGlobeColor,
        backgroundBlendMode,
    ]);

    // 初始化并空闲预热 WebGL 2 引擎，避免首次切换编译着色器卡顿
    React.useEffect(() => {
        const canvas = waveCanvasRef.current;
        if (!canvas) return;
        const engine = new DistortionWaveEngine(canvas);
        waveEngineRef.current = engine;

        const prewarmTimer = window.setTimeout(() => {
            if (!prefersReducedMotion()) {
                engine.init();
            }
        }, 120);

        return () => {
            window.clearTimeout(prewarmTimer);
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
                if (waveEngineRef.current?.isPlaying()) return;
                const snapshotInput: BackgroundSnapshotInput = {
                    ...currentSnapshotInput,
                    containerEl: containerRef.current,
                };
                renderBackgroundSnapshot(snapshotInput).then((canvas) => {
                    prevSnapshotCanvasRef.current = canvas;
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

    // 4. 主题 / 背景切换时触发 Distortion Wave 过渡动画
    React.useLayoutEffect(() => {
        const nextInput: BackgroundSnapshotInput = {
            ...currentSnapshotInput,
            containerEl: containerRef.current,
        };

        // 首次挂载：仅记录基线快照，不播放动画
        if (!isMountedRef.current) {
            isMountedRef.current = true;
            prevIntentKeyRef.current = intentKey;
            prevSnapshotInputRef.current = nextInput;
            const seq = ++transitionSeqRef.current;

            const captureInitial = async () => {
                await waitNextFrame();
                if (seq !== transitionSeqRef.current) return;
                if (nextInput.globeColor) {
                    await waitForGlobeCanvas(containerRef.current, nextInput.globeColor);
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

        // 静默天空时段微调、开启减少动态效果或无 WebGL 2 时，沿用柔和淡入淡出
        if (!isIntentionalChange || prefersReducedMotion() || !engine) {
            useWaveModeRef.current = false;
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
        const seq = ++transitionSeqRef.current;

        // 若上一次波纹正在播放，截取当前波纹画面作为无缝起点
        const interruptedFrame = engine.captureCurrentFrame();
        const cachedPrevCanvas = interruptedFrame ?? prevSnapshotCanvasRef.current;

        // 在异步准备新背景快照前先用上一帧盖住底层 DOM，防止切换瞬间出现 1 帧闪烁
        if (cachedPrevCanvas && engine.holdFrame(cachedPrevCanvas)) {
            setIsWaveVisible(true);
        }

        const runWave = async () => {
            const prevCanvas =
                cachedPrevCanvas ??
                (prevInput ? await renderBackgroundSnapshot(prevInput) : null);

            if (seq !== transitionSeqRef.current) return;

            // 目标背景包含地球纹理时，等待 GlobeTexture 挂载并用目标颜色完成绘制后再截帧
            if (nextInput.globeColor) {
                await waitForGlobeCanvas(containerRef.current, nextInput.globeColor);
                if (seq !== transitionSeqRef.current) return;
            }

            const nextCanvas = await renderBackgroundSnapshot({
                ...nextInput,
                containerEl: containerRef.current,
            });

            if (seq !== transitionSeqRef.current) return;

            if (!prevCanvas) {
                prevSnapshotCanvasRef.current = nextCanvas;
                useWaveModeRef.current = false;
                setIsWaveVisible(false);
                return;
            }

            setIsWaveVisible(true);
            const started = engine.play({
                prevCanvas,
                nextCanvas,
                origin,
                palette: theme,
                durationMs: 1600,
                onFinish: () => {
                    if (seq !== transitionSeqRef.current) return;
                    prevSnapshotCanvasRef.current = nextCanvas;
                    useWaveModeRef.current = false;
                    setIsWaveVisible(false);
                },
            });

            if (!started) {
                prevSnapshotCanvasRef.current = nextCanvas;
                useWaveModeRef.current = false;
                setIsWaveVisible(false);
            }
        };

        void runWave();
    }, [intentKey, currentSnapshotInput, theme]);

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

            {/* WebGL 2 Distortion Wave 过渡层 */}
            <canvas
                ref={waveCanvasRef}
                className={`${styles.waveCanvas} ${isWaveVisible ? '' : styles.waveCanvasHidden}`}
                aria-hidden="true"
            />
        </div>
    );
};
