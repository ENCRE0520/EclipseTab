import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { DEFAULT_THEME_COLORS, Theme, useTheme, Texture, GlassEffect } from '@/features/theme/context/ThemeContext';
import { useSystemTheme } from '@/features/theme/hooks/useSystemTheme';
import { useLanguage } from '@/shared/context/LanguageContext';
import { useZenShelf } from '@/features/shelf/context/ZenShelfContext';
import { useDockData } from '@/features/dock/context/DockContext';
import { CUSTOM_SEARCH_PRESETS, normalizeSearchEngineUrl, SEARCH_ENGINES, SearchEnginePreset } from '@/features/search/constants/searchEngines';
import { SearchEngine } from '@/shared/types';
import { getActiveViewportScale } from '@/features/shelf/utils/viewportScale';
import { CLOCK_WIDGET_CORNER_RADIUS, CLOCK_WIDGET_SIZE, ClockWidget } from '@/features/shelf/components/ZenShelf/ClockWidget';
import { ANALOG_CLOCK_WIDGET_CORNER_RADIUS, ANALOG_CLOCK_WIDGET_SIZE, AnalogClockWidget } from '@/features/shelf/components/ZenShelf/AnalogClockWidget';
import { WIDGET_SIZE } from '@/features/shelf/components/ZenShelf/widgets/WidgetFrame';
import { CalendarWidget } from '@/features/shelf/components/ZenShelf/widgets/CalendarWidget';
import { DateClockWidget } from '@/features/shelf/components/ZenShelf/widgets/DateClockWidget';
import { FlipClockWidget } from '@/features/shelf/components/ZenShelf/widgets/FlipClockWidget';
import { ShakeClockWidget } from '@/features/shelf/components/ZenShelf/widgets/ShakeClockWidget';
import { PosterClockWidget } from '@/features/shelf/components/ZenShelf/widgets/PosterClockWidget';
import { NumeralClockWidget } from '@/features/shelf/components/ZenShelf/widgets/NumeralClockWidget';
import { FocusWidget } from '@/features/shelf/components/ZenShelf/widgets/FocusWidget';
import { CountdownWidget } from '@/features/shelf/components/ZenShelf/widgets/CountdownWidget';
import { CoinWidget } from '@/features/shelf/components/ZenShelf/widgets/CoinWidget';
import { DiceWidget } from '@/features/shelf/components/ZenShelf/widgets/DiceWidget';
import { GRADIENT_PRESETS, SKY_TIME_MODE_LABELS, getNextSkyTimeMode, getSkyGradientForMode } from '@/features/theme/constants/gradients';
import { recordThemeTransitionOrigin } from '@/features/theme/utils/distortionWave';
import { scaleFadeIn, scaleFadeOut } from '@/shared/utils/animations';
import { Tooltip } from '@/shared/components/Tooltip/Tooltip';
import styles from './SettingsModal.module.css';
import { TEXTURE_PATTERNS } from '@/features/theme/constants/textures';
import defaultIcon from '@/assets/icons/intersect-square.svg';
import lightIcon from '@/assets/icons/sun.svg';
import darkIcon from '@/assets/icons/moon.svg';
import autoIcon from '@/assets/icons/monitor.svg';
import slashIcon from '@/assets/icons/slash.svg';
import circleIcon from '@/assets/icons/texture background/circle-preview.svg';
import crossIcon from '@/assets/icons/texture background/cross-preview.svg';
import globeIcon from '@/assets/icons/texture background/globe-preview.svg';
import cloudIcon from '@/assets/icons/texture background/cloud-preview.svg';
import cloudSeaIcon from '@/assets/icons/texture background/cloud-sea-preview.svg';
import { WallpaperGallery } from '@/features/theme/components/WallpaperGallery/WallpaperGallery';
import { testConnection, uploadToCloud, fullSyncFromCloud, isAutoSyncEnabled, setAutoSyncEnabled } from '@/features/sync/services/syncManager';
import { getLastSyncTimeLabel } from '@/features/sync/services/syncData';
import { exportFullBackup, importFullBackup } from '@/shared/utils/backup';


interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    initialSection?: SettingsSection;
}

type SettingsSection = 'appearance' | 'behavior' | 'data' | 'widgets';

const SETTINGS_SECTION_HEIGHT = 42;
const SETTINGS_PANEL_CORNER_RADIUS = 22;
const SETTINGS_CONNECTOR_RADIUS = 8;
const SETTINGS_CORNER_MORPH_DISTANCE = SETTINGS_PANEL_CORNER_RADIUS + SETTINGS_CONNECTOR_RADIUS;
const WIDGET_PREVIEW_CONTENT_SIZE = 90;
const WIDGET_PREVIEW_OUTLINE_WIDTH = 3;

const setSurfaceGeometry = (surface: HTMLDivElement, offset: number) => {
    // When both vertical radii no longer fit in the available distance, shrink
    // only their Y axes. X stays fixed, preserving the width of each curve.
    const distanceProgress = Math.min(1, Math.max(0, offset / SETTINGS_CORNER_MORPH_DISTANCE));
    surface.style.setProperty('--sidebar-highlight-offset', `${offset}px`);
    surface.style.setProperty('--settings-panel-radius-y', `${SETTINGS_PANEL_CORNER_RADIUS * distanceProgress}px`);
    surface.style.setProperty('--settings-connector-radius-y', `${SETTINGS_CONNECTOR_RADIUS * distanceProgress}px`);
};

const WidgetPreview: React.FC<{
    size: number;
    addLabel: string;
    onAdd: () => void;
    children: (scale: number) => React.ReactNode;
}> = ({ size, addLabel, onAdd, children }) => {
    const previewRef = useRef<HTMLDivElement>(null);
    const [previewWidth, setPreviewWidth] = useState(0);
    const [rotation] = useState(() => {
        const direction = Math.random() < 0.5 ? -1 : 1;
        return direction * (1.5 + Math.random() * 1.5);
    });

    useLayoutEffect(() => {
        const preview = previewRef.current;
        if (!preview) return;
        const updateWidth = () => setPreviewWidth(preview.clientWidth);
        updateWidth();
        const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateWidth) : null;
        resizeObserver?.observe(preview);
        return () => resizeObserver?.disconnect();
    }, []);

    const scale = previewWidth > 0
        ? Math.max(0.05, (previewWidth - WIDGET_PREVIEW_OUTLINE_WIDTH * 2) / size)
        : WIDGET_PREVIEW_CONTENT_SIZE / size;

    return (
        <div ref={previewRef} className={styles.widgetPreview}
            style={{ '--widget-preview-rotation': `${rotation}deg` } as React.CSSProperties}>
            <div className={styles.widgetPreviewContent} aria-hidden="true">{children(scale)}</div>
            <button type="button" className={styles.widgetAddOverlay} onClick={onAdd} aria-label={addLabel} />
        </div>
    );
};

// 简单的权限切换组件
const PermissionToggle: React.FC = () => {
    const [enabled, setEnabled] = useState<boolean | null>(null);
    const [loading, setLoading] = useState(false);
    const { t } = useLanguage();

    // 一致地定义所有必需的源域
    const REQUIRED_ORIGINS = [
        'https://suggestqueries.google.com/*',
        'https://www.google.com/*',
        'https://suggestion.baidu.com/*'
    ];

    useEffect(() => {
        // 检查初始权限状态
        if (typeof chrome !== 'undefined' && chrome.permissions) {
            chrome.permissions.contains({
                origins: REQUIRED_ORIGINS
            }, (result) => {
                setEnabled(result);
            });
        } else {
            // 开发模式回退 - 检查本地存储
            const savedState = localStorage.getItem('search_suggestions_enabled');
            setEnabled(savedState === 'true');
        }
    }, []);

    const handleToggle = () => {
        if (loading || enabled === null) return;
        setLoading(true);

        // 开发模式回退：如果缺少 chrome API，模拟切换并保存到本地存储
        if (typeof chrome === 'undefined' || !chrome.permissions) {
            setTimeout(() => {
                const newState = !enabled;
                setEnabled(newState);
                localStorage.setItem('search_suggestions_enabled', String(newState));
                setLoading(false);
            }, 300);
            return;
        }

        if (enabled) {
            // 移除权限
            chrome.permissions.remove({ origins: REQUIRED_ORIGINS }, (removed) => {
                if (removed) {
                    setEnabled(false);
                }
                setLoading(false);
            });
        } else {
            // 请求权限
            chrome.permissions.request({ origins: REQUIRED_ORIGINS }, (granted) => {
                if (granted) {
                    setEnabled(true);
                }
                setLoading(false);
            });
        }
    };

    return (
        <div className={`${styles.layoutToggleGroup} ${loading ? styles.layoutToggleLoading : ''}`}>
            {enabled !== null && (
                <div
                    className={styles.layoutHighlight}
                    style={{
                        transform: `translateX(${enabled ? 0 : 100}%)`,
                    }}
                    aria-hidden="true"
                />
            )}
            <button
                type="button"
                className={styles.layoutToggleOption}
                onClick={enabled === true ? undefined : handleToggle}
                disabled={loading || enabled === null}
                aria-pressed={enabled === true}
                title={t.settings.on}
            >
                {t.settings.on}
            </button>
            <button
                type="button"
                className={styles.layoutToggleOption}
                onClick={enabled === false ? undefined : handleToggle}
                disabled={loading || enabled === null}
                aria-pressed={enabled === false}
                title={t.settings.off}
            >
                {t.settings.off}
            </button>
        </div>
    );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, initialSection = 'appearance' }) => {
    const {
        theme,
        setTheme,
        followSystem,
        setFollowSystem,
        wallpaper,
        setWallpaper,
        wallpaperId,
        setWallpaperId,
        uploadWallpaper,
        gradientId,
        setGradientId,
        solidId,
        setSolidId,
        skyTimeMode,
        setSkyTimeMode,
        defaultSkyGradient,
        texture,
        setTexture,
        glassEffect,
        setGlassEffect,
        dockPosition,
        setDockPosition,
        iconSize,
        setIconSize,
        openInNewTab,
        setOpenInNewTab,
        compressPastedImages,
        setCompressPastedImages,
    } = useTheme();

    const { language, setLanguage, t } = useLanguage();
    const { addSticker } = useZenShelf();
    const {
        searchEngines,
        addSearchEngine,
        updateSearchEngine,
        deleteSearchEngine,
        resetSearchEngines,
    } = useDockData();

    const systemTheme = useSystemTheme();
    const [isVisible, setIsVisible] = useState(isOpen);
    const modalRef = useRef<HTMLDivElement>(null);
    const surfaceShapeRef = useRef<HTMLDivElement>(null);
    const surfaceAnimationFrameRef = useRef<number | null>(null);
    const surfaceOffsetRef = useRef(0);
    const surfaceVelocityRef = useRef(0);
    const surfaceWasOpenRef = useRef(false);
    const isClosingRef = useRef(false);
    const [activeSection, setActiveSection] = useState<SettingsSection>(initialSection);
    const activeSectionIndex = ['appearance', 'behavior', 'data', 'widgets'].indexOf(activeSection);

    // 云同步状态沿用原同步弹窗的本地配置与交互逻辑
    const [serverUrl, setServerUrl] = useState(localStorage.getItem('EclipseTab_webdav_url') || '');
    const [username, setUsername] = useState(localStorage.getItem('EclipseTab_webdav_user') || '');
    const [password, setPassword] = useState(localStorage.getItem('EclipseTab_webdav_pass') || '');
    const [status, setStatus] = useState<'untested' | 'success' | 'failed'>('untested');
    const [statusMsg, setStatusMsg] = useState('');
    const [statusSource, setStatusSource] = useState<'test' | 'sync' | null>(null);
    const [isWebDavConfigOpen, setIsWebDavConfigOpen] = useState(false);
    const [isCustomSearchOpen, setIsCustomSearchOpen] = useState(false);
    const [isAddingSearchEngine, setIsAddingSearchEngine] = useState(false);
    const [customEngineName, setCustomEngineName] = useState('');
    const [customEngineUrl, setCustomEngineUrl] = useState('');
    const [editingCustomEngineId, setEditingCustomEngineId] = useState<string | null>(null);
    const [customEngineError, setCustomEngineError] = useState('');
    const [isTesting, setIsTesting] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [isDownloading, setIsDownloading] = useState(false);
    const [syncWallpaper, setSyncWallpaper] = useState(() => localStorage.getItem('EclipseTab_syncWallpaper') === 'true');
    const [syncStickers, setSyncStickers] = useState(() => localStorage.getItem('EclipseTab_syncStickers') === 'true');
    const [autoSync, setAutoSync] = useState(() => isAutoSyncEnabled());
    const [isBackupBusy, setIsBackupBusy] = useState(false);
    const backupInputRef = useRef<HTMLInputElement>(null);
    const defaultColorBtnRef = useRef<HTMLButtonElement>(null);
    const [showSkyModeTooltip, setShowSkyModeTooltip] = useState(false);

    // 确定我们是处于“默认”模式还是“浅色/深色”模式的逻辑
    const isDefaultTheme = theme === 'default' && !followSystem;
    const activeColorId = (isDefaultTheme ? gradientId : solidId || gradientId) || 'theme-default';

    // 注意：纹理仅在非默认主题中显示（在 ThemeContext 中处理）
    // 我们不再在切换到默认主题时重置纹理，这样它就可以被记住

    // 动画效果 - 打开
    useEffect(() => {
        if (isOpen) {
            isClosingRef.current = false;
            setIsVisible(true);
            setActiveSection(initialSection);
        }
    }, [isOpen, initialSection]);

    useEffect(() => {
        if (isOpen && isVisible && modalRef.current) {
            scaleFadeIn(modalRef.current);
        }
    }, [isOpen, isVisible]);

    // 动画效果 - 关闭（由父组件设置 isOpen=false 触发）
    useEffect(() => {
        if (!isOpen && isVisible && !isClosingRef.current) {
            isClosingRef.current = true;
            if (modalRef.current) {
                scaleFadeOut(modalRef.current, 300, () => setIsVisible(false));
            } else {
                setIsVisible(false);
            }
        }
    }, [isOpen, isVisible]);

    const handleThemeSelect = useCallback((selectedTheme: Theme, event?: React.MouseEvent<HTMLElement>) => {
        if (!followSystem && theme === selectedTheme) return;
        recordThemeTransitionOrigin(event?.currentTarget, event);
        setTheme(selectedTheme);
        // 不再需要在 handleThemeSelect 中重置 gradientId，因为它现在是独立的
        if (followSystem) {
            setFollowSystem(false);
        }
    }, [theme, setTheme, followSystem, setFollowSystem]);

    const handleToggleFollowSystem = useCallback((event?: React.MouseEvent<HTMLElement>) => {
        recordThemeTransitionOrigin(event?.currentTarget, event);
        setFollowSystem(!followSystem);
    }, [followSystem, setFollowSystem]);

    const handleGradientSelect = useCallback((id: string, event?: React.MouseEvent<HTMLElement>) => {
        const wasWallpaperActive = Boolean(wallpaper);
        if (!wasWallpaperActive && id !== 'theme-default' && activeColorId === id) {
            return;
        }
        recordThemeTransitionOrigin(event?.currentTarget, event);
        // 如果有壁纸，只需清除它
        if (wasWallpaperActive) {
            setWallpaper(null);
        }

        // 根据当前是否为默认主题，决定更新哪一个 ID
        if (isDefaultTheme) {
            if (id === 'theme-default') {
                const isAlreadyDefaultSky = !wasWallpaperActive && activeColorId === 'theme-default';
                if (isAlreadyDefaultSky) {
                    setSkyTimeMode(getNextSkyTimeMode(skyTimeMode));
                } else {
                    setGradientId('theme-default');
                    setSkyTimeMode('auto');
                }
                return;
            }

            if (gradientId !== id) {
                setGradientId(id);
            }
        } else {
            setSolidId(id);
        }
    }, [wallpaper, setWallpaper, gradientId, setGradientId, setSolidId, isDefaultTheme, activeColorId, skyTimeMode, setSkyTimeMode]);

    const handleTextureSelect = useCallback((selectedTexture: Texture, event?: React.MouseEvent<HTMLElement>) => {
        if (texture === selectedTexture) return;
        recordThemeTransitionOrigin(event?.currentTarget, event);
        setTexture(selectedTexture);
    }, [texture, setTexture]);

    const handleGlassEffectSelect = useCallback((selectedEffect: GlassEffect, event?: React.MouseEvent<HTMLElement>) => {
        if (glassEffect === selectedEffect) return;
        recordThemeTransitionOrigin(event?.currentTarget, event);
        setGlassEffect(selectedEffect);
    }, [glassEffect, setGlassEffect]);

    const resetCustomEngineForm = useCallback(() => {
        setCustomEngineName('');
        setCustomEngineUrl('');
        setEditingCustomEngineId(null);
        setIsAddingSearchEngine(false);
        setCustomEngineError('');
    }, []);

    const handleCustomEngineSubmit = useCallback(() => {
        const trimmedName = customEngineName.trim();
        if (!trimmedName) {
            setCustomEngineError(t.settings.customSearchNameRequired);
            return;
        }
        const normalizedUrl = normalizeSearchEngineUrl(customEngineUrl);
        if (!normalizedUrl) {
            setCustomEngineError(t.settings.customSearchUrlInvalid);
            return;
        }
        const isDuplicate = searchEngines.some(
            (engine) => engine.id !== editingCustomEngineId && engine.url === normalizedUrl
        );
        if (isDuplicate) {
            setCustomEngineError(t.settings.customSearchDuplicateUrl);
            return;
        }

        if (editingCustomEngineId) {
            updateSearchEngine(editingCustomEngineId, { name: trimmedName, url: normalizedUrl });
        } else {
            addSearchEngine({ name: trimmedName, url: normalizedUrl });
        }
        resetCustomEngineForm();
    }, [
        customEngineName,
        customEngineUrl,
        searchEngines,
        editingCustomEngineId,
        addSearchEngine,
        updateSearchEngine,
        resetCustomEngineForm,
        t.settings.customSearchNameRequired,
        t.settings.customSearchUrlInvalid,
        t.settings.customSearchDuplicateUrl,
    ]);

    const handleEditCustomEngine = useCallback((engine: SearchEngine) => {
        if (editingCustomEngineId === engine.id) {
            resetCustomEngineForm();
            return;
        }
        setIsAddingSearchEngine(false);
        setEditingCustomEngineId(engine.id);
        setCustomEngineName(engine.name);
        setCustomEngineUrl(engine.url);
        setCustomEngineError('');
    }, [editingCustomEngineId, resetCustomEngineForm]);

    const handleOpenAddEngine = useCallback(() => {
        setEditingCustomEngineId(null);
        setCustomEngineName('');
        setCustomEngineUrl('');
        setCustomEngineError('');
        setIsAddingSearchEngine(true);
    }, []);

    const handleDeleteCustomEngine = useCallback((id: string) => {
        if (searchEngines.length <= 1) return;
        deleteSearchEngine(id);
        if (editingCustomEngineId === id) {
            resetCustomEngineForm();
        }
    }, [searchEngines.length, deleteSearchEngine, editingCustomEngineId, resetCustomEngineForm]);

    const handleAddPresetEngine = useCallback((preset: SearchEnginePreset) => {
        if (searchEngines.some((engine) => engine.url === preset.url)) return;
        addSearchEngine({ name: preset.name, url: preset.url });
        setCustomEngineError('');
    }, [searchEngines, addSearchEngine]);

    const handleResetSearchEngines = useCallback(() => {
        resetSearchEngines();
        resetCustomEngineForm();
    }, [resetSearchEngines, resetCustomEngineForm]);

    const hasModifiedBuiltIns = SEARCH_ENGINES.some((builtIn) => {
        const current = searchEngines.find((engine) => engine.id === builtIn.id);
        return !current || current.name !== builtIn.name || current.url !== builtIn.url;
    });

    const saveToStorage = useCallback((key: string, value: string) => {
        localStorage.setItem(key, value);
        setStatus('untested');
        setStatusMsg('');
        setStatusSource(null);
    }, []);

    const handleTestConnection = useCallback(async () => {
        if (isTesting) return;
        setIsTesting(true);
        setStatus('untested');
        setStatusMsg('');
        setStatusSource('test');

        const result = await testConnection();
        setStatus(result.ok ? 'success' : 'failed');
        setStatusMsg(result.message || (result.ok ? t.sync.statusSuccess : t.sync.statusFailed));
        setIsTesting(false);
    }, [isTesting, t.sync.statusFailed, t.sync.statusSuccess]);

    const handleUpload = useCallback(async () => {
        if (isUploading) return;
        setIsUploading(true);
        setStatusMsg('');
        setStatusSource('sync');

        const result = await uploadToCloud();
        setStatus(result.ok ? 'success' : 'failed');
        setStatusMsg(result.message || (result.ok ? t.sync.statusSuccess : t.sync.statusFailed));
        setIsUploading(false);
    }, [isUploading, t.sync.statusFailed, t.sync.statusSuccess]);

    const handleDownload = useCallback(async () => {
        if (isDownloading) return;
        setIsDownloading(true);
        setStatusMsg('');
        setStatusSource('sync');

        const result = await fullSyncFromCloud();
        if (!result.ok && result.hasConflict) {
            const force = window.confirm(result.message);
            if (force) {
                const forceResult = await fullSyncFromCloud(true);
                setStatus(forceResult.ok ? 'success' : 'failed');
                setStatusMsg(forceResult.message || (forceResult.ok ? t.sync.statusSuccess : t.sync.statusFailed));
            } else {
                setStatusMsg('Download cancelled');
            }
        } else {
            setStatus(result.ok ? 'success' : 'failed');
            setStatusMsg(result.message || (result.ok ? t.sync.statusSuccess : t.sync.statusFailed));
        }
        setIsDownloading(false);
    }, [isDownloading, t.sync.statusFailed, t.sync.statusSuccess]);

    const handleExportBackup = async () => {
        if (isBackupBusy) return;
        setIsBackupBusy(true);
        try {
            await exportFullBackup();
        } catch (error) {
            console.error('Backup failed:', error);
            window.alert(t.settings.backupFailed);
        } finally {
            setIsBackupBusy(false);
        }
    };

    const handleImportBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        if (!window.confirm(t.settings.importBackupConfirm)) return;

        setIsBackupBusy(true);
        try {
            await importFullBackup(file);
            window.location.reload();
        } catch (error) {
            console.error('Restore failed:', error);
            window.alert(t.settings.restoreFailed);
        } finally {
            setIsBackupBusy(false);
        }
    };

    const handleClose = useCallback(() => {
        if (isClosingRef.current) return;
        isClosingRef.current = true;

        if (modalRef.current) {
            scaleFadeOut(modalRef.current, 300, () => {
                setIsVisible(false);
                onClose();
            });
        } else {
            setIsVisible(false);
            onClose();
        }
    }, [onClose]);

    const getCenteredWidgetPosition = useCallback((size: number) => {
        const referenceScale = getActiveViewportScale();
        const renderedSize = size * referenceScale;
        return {
            x: Math.max(20, (window.innerWidth - renderedSize) / 2) / referenceScale,
            y: Math.max(60, (window.innerHeight - renderedSize) / 2) / referenceScale,
        };
    }, []);

    const handleAddProductivityWidget = (widgetType: 'dateClock' | 'flipClock' | 'shakeClock' | 'posterClock' | 'numeralClock' | 'calendar' | 'focus' | 'countdown' | 'coin' | 'dice') => {
        const { x, y } = getCenteredWidgetPosition(WIDGET_SIZE);
        addSticker({ type: 'widget', widgetType, content: widgetType, x, y, scale: 1 });
        handleClose();
    };

    const handleAddClockWidget = useCallback(() => {
        const { x, y } = getCenteredWidgetPosition(CLOCK_WIDGET_SIZE);
        addSticker({
            type: 'widget',
            widgetType: 'clock',
            content: 'clock',
            x,
            y,
            scale: 1,
        });
        handleClose();
    }, [addSticker, getCenteredWidgetPosition, handleClose]);

    const handleAddAnalogClockWidget = useCallback(() => {
        const { x, y } = getCenteredWidgetPosition(ANALOG_CLOCK_WIDGET_SIZE);
        addSticker({
            type: 'widget',
            widgetType: 'analogClock',
            content: 'analog-clock',
            x,
            y,
            scale: 1,
        });
        handleClose();
    }, [addSticker, getCenteredWidgetPosition, handleClose]);

    const handleAddRoundedAnalogClockWidget = useCallback(() => {
        const { x, y } = getCenteredWidgetPosition(ANALOG_CLOCK_WIDGET_SIZE);
        addSticker({
            type: 'widget',
            widgetType: 'roundedAnalogClock',
            content: 'rounded-analog-clock',
            x,
            y,
            scale: 1,
        });
        handleClose();
    }, [addSticker, getCenteredWidgetPosition, handleClose]);

    useEffect(() => {
        if (!isVisible) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                handleClose();
            }
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isVisible, handleClose]);

    useLayoutEffect(() => {
        const surface = surfaceShapeRef.current;
        if (!isOpen) {
            surfaceWasOpenRef.current = false;
            return;
        }
        if (!surface || !isVisible) return;

        const targetOffset = activeSectionIndex * SETTINGS_SECTION_HEIGHT;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const isOpening = !surfaceWasOpenRef.current;
        surfaceWasOpenRef.current = true;

        if (surfaceAnimationFrameRef.current !== null) {
            cancelAnimationFrame(surfaceAnimationFrameRef.current);
            surfaceAnimationFrameRef.current = null;
        }

        if (reducedMotion || isOpening) {
            surfaceOffsetRef.current = targetOffset;
            surfaceVelocityRef.current = 0;
            setSurfaceGeometry(surface, targetOffset);
            return;
        }

        let previousTime = performance.now();
        const stiffness = 420;
        const damping = 42;

        const animateSurface = (currentTime: number) => {
            const deltaSeconds = Math.min((currentTime - previousTime) / 1000, 1 / 30);
            previousTime = currentTime;

            const displacement = targetOffset - surfaceOffsetRef.current;
            const acceleration = stiffness * displacement - damping * surfaceVelocityRef.current;
            surfaceVelocityRef.current += acceleration * deltaSeconds;
            surfaceOffsetRef.current += surfaceVelocityRef.current * deltaSeconds;

            const isSettled = Math.abs(displacement) < 0.02 && Math.abs(surfaceVelocityRef.current) < 0.02;
            if (isSettled) {
                surfaceOffsetRef.current = targetOffset;
                surfaceVelocityRef.current = 0;
                setSurfaceGeometry(surface, targetOffset);
                surfaceAnimationFrameRef.current = null;
                return;
            }

            setSurfaceGeometry(surface, surfaceOffsetRef.current);
            surfaceAnimationFrameRef.current = requestAnimationFrame(animateSurface);
        };

        setSurfaceGeometry(surface, surfaceOffsetRef.current);
        surfaceAnimationFrameRef.current = requestAnimationFrame(animateSurface);

        return () => {
            if (surfaceAnimationFrameRef.current !== null) {
                cancelAnimationFrame(surfaceAnimationFrameRef.current);
                surfaceAnimationFrameRef.current = null;
            }
        };
    }, [activeSectionIndex, isOpen, isVisible]);

    if (!isVisible) return null;

    // 高亮索引：0 = 自动, 1 = 浅色, 2 = 深色
    let activeIndex = -1;
    if (followSystem) {
        activeIndex = 0;
    } else if (theme === 'light') {
        activeIndex = 1;
    } else if (theme === 'dark') {
        activeIndex = 2;
    }

    const highlightStyle: React.CSSProperties = {
        transform: activeIndex >= 0 ? `translateX(${activeIndex * 100}%)` : 'scale(0)',
        opacity: activeIndex >= 0 ? 1 : 0,
    };

    const sectionItems: Array<{ id: SettingsSection; label: string }> = [
        { id: 'appearance', label: t.settings.appearance },
        { id: 'behavior', label: t.settings.behavior },
        { id: 'data', label: t.settings.data },
        { id: 'widgets', label: `${t.settings.widgets} (Beta)` },
    ];
    const lastSyncLabel = getLastSyncTimeLabel();
    const serverHost = (() => {
        const trimmed = serverUrl.trim();
        if (!trimmed) return '';
        try {
            return new URL(trimmed).host || trimmed;
        } catch {
            return trimmed.replace(/^https?:\/\//, '').split('/')[0] || trimmed;
        }
    })();
    const isServerConfigured = Boolean(serverHost);
    const accountSubtitle = isServerConfigured
        ? (lastSyncLabel ? `${t.sync.lastSync}: ${lastSyncLabel}` : t.sync.neverSynced)
        : t.sync.notConfigured;

    return (
        <>
            <div className={styles.backdrop} onClick={handleClose} onDoubleClick={(e) => e.stopPropagation()} />
            <div className={styles.modalPositioner}>
                <div ref={modalRef} className={styles.modal} role="dialog" aria-modal="true" aria-label={t.settings.title} onDoubleClick={(e) => e.stopPropagation()}>
                    <div className={styles.innerContainer}>
                        <div className={styles.modalBody}>
                            <div
                                ref={surfaceShapeRef}
                                className={styles.surfaceShape}
                                aria-hidden="true"
                            >
                                <span className={styles.surfaceConnectors} aria-hidden="true" />
                            </div>
                            <nav className={styles.sidebar} aria-label={t.settings.title}>
                                <div className={styles.sidebarNav}>
                                    {sectionItems.map((section) => (
                                        <button
                                            key={section.id}
                                            className={`${styles.sidebarItem} ${activeSection === section.id ? styles.sidebarItemActive : ''}`}
                                            onClick={() => setActiveSection(section.id)}
                                            aria-current={activeSection === section.id ? 'page' : undefined}
                                        >
                                            {section.label}
                                        </button>
                                    ))}
                                </div>
                                <div className={styles.sidebarFooter}>
                                    <a href="https://github.com/ENCRE0520/EclipseTab" target="_blank" rel="noopener noreferrer" className={styles.githubLink} title="View on GitHub">
                                        <span>GitHub</span>
                                    </a>
                                </div>
                            </nav>

                            <main className={styles.sectionContent}>
                                {activeSection === 'appearance' && (
                                    <>
                                        <div className={styles.sectionHeading}>
                                            <h2>{t.settings.appearance}</h2>
                                            <p>{t.settings.appearanceDescription}</p>
                                        </div>

                                        <div className={styles.iconContainer}>
                                            <div className={styles.themeGroupContainer}>
                                                <div className={styles.highlightBackground} style={highlightStyle} aria-hidden="true" />
                                                <button className={styles.themeGroupOption} onClick={(e) => handleToggleFollowSystem(e)} title={t.settings.followSystem} aria-pressed={followSystem}>
                                                    <img src={autoIcon} alt={t.settings.followSystem} width={20} height={20} />
                                                </button>
                                                <button className={styles.themeGroupOption} onClick={(e) => handleThemeSelect('light', e)} title={t.settings.lightTheme} aria-pressed={activeIndex === 1}>
                                                    <img src={lightIcon} alt={t.settings.lightTheme} width={20} height={20} />
                                                </button>
                                                <button className={styles.themeGroupOption} onClick={(e) => handleThemeSelect('dark', e)} title={t.settings.darkTheme} aria-pressed={activeIndex === 2}>
                                                    <img src={darkIcon} alt={t.settings.darkTheme} width={20} height={20} />
                                                </button>
                                            </div>
                                            <button
                                                className={`${styles.defaultTheme} ${isDefaultTheme ? styles.defaultThemeActive : ''}`}
                                                onClick={(e) => handleThemeSelect('default', e)}
                                                title={t.settings.defaultTheme}
                                                aria-pressed={isDefaultTheme}
                                            >
                                                <img src={defaultIcon} alt={t.settings.defaultTheme} width={20} height={20} />
                                            </button>
                                        </div>

                                        <div className={`${styles.textureSectionWrapper} ${!wallpaper ? styles.textureSectionWrapperOpen : ''}`}>
                                            <div className={styles.textureSection}>
                                                <div
                                                    className={`${styles.textureTrack} ${!isDefaultTheme ? styles.textureTrackActive : ''}`}
                                                    aria-hidden={isDefaultTheme}
                                                >
                                                    <div
                                                        className={styles.textureHighlight}
                                                        style={{
                                                            transform: `translateX(${Math.max(0, (['none', 'point', 'cross', 'globe'] as const).indexOf(texture)) * 100}%)`,
                                                        }}
                                                        aria-hidden="true"
                                                    />
                                                    <button
                                                        type="button"
                                                        className={styles.textureOption}
                                                        onClick={(e) => handleTextureSelect('none', e)}
                                                        title={t.settings.noTexture}
                                                        aria-pressed={texture === 'none'}
                                                        tabIndex={!isDefaultTheme && !wallpaper ? 0 : -1}
                                                    >
                                                        <div className={styles.texturePreviewNone}>
                                                            <img src={slashIcon} alt={t.settings.noTexture} width={20} height={20} />
                                                        </div>
                                                    </button>
                                                    {(['point', 'cross', 'globe'] as const).map(textureId => {
                                                        const pattern = TEXTURE_PATTERNS[textureId];
                                                        const Icon = textureId === 'point' ? circleIcon : textureId === 'cross' ? crossIcon : globeIcon;
                                                        return (
                                                            <button
                                                                type="button"
                                                                key={textureId}
                                                                className={styles.textureOption}
                                                                onClick={(e) => handleTextureSelect(textureId, e)}
                                                                title={language === 'zh' ? pattern.nameZh : pattern.name}
                                                                aria-pressed={texture === textureId}
                                                                tabIndex={!isDefaultTheme && !wallpaper ? 0 : -1}
                                                            >
                                                                <div className={styles.texturePreviewNone}>
                                                                    <img src={Icon} alt={pattern.name} width={20} height={20} />
                                                                </div>
                                                            </button>
                                                        );
                                                    })}
                                                </div>

                                                <div
                                                    className={`${styles.textureTrack} ${isDefaultTheme ? styles.textureTrackActive : ''}`}
                                                    aria-hidden={!isDefaultTheme}
                                                >
                                                    <div
                                                        className={`${styles.textureHighlight} ${styles.glassEffectHighlight}`}
                                                        style={{
                                                            transform: `translateX(${Math.max(0, (['none', 'clouds', 'cloud-sea'] as const).indexOf(glassEffect)) * 100}%)`,
                                                        }}
                                                        aria-hidden="true"
                                                    />
                                                    <button
                                                        type="button"
                                                        className={styles.textureOption}
                                                        onClick={(e) => handleGlassEffectSelect('none', e)}
                                                        title={t.settings.noGlassEffect}
                                                        aria-pressed={glassEffect === 'none'}
                                                        tabIndex={isDefaultTheme && !wallpaper ? 0 : -1}
                                                    >
                                                        <div className={styles.texturePreviewNone}>
                                                            <img src={slashIcon} alt={t.settings.noGlassEffect} width={20} height={20} />
                                                        </div>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={styles.textureOption}
                                                        onClick={(e) => handleGlassEffectSelect('clouds', e)}
                                                        title={t.settings.cloudEffect}
                                                        aria-pressed={glassEffect === 'clouds'}
                                                        tabIndex={isDefaultTheme && !wallpaper ? 0 : -1}
                                                    >
                                                        <div className={styles.texturePreviewNone}>
                                                            <img src={cloudIcon} alt={t.settings.cloudEffect} width={20} height={20} />
                                                        </div>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={styles.textureOption}
                                                        onClick={(e) => handleGlassEffectSelect('cloud-sea', e)}
                                                        title={t.settings.cloudSeaEffect}
                                                        aria-pressed={glassEffect === 'cloud-sea'}
                                                        tabIndex={isDefaultTheme && !wallpaper ? 0 : -1}
                                                    >
                                                        <div className={styles.texturePreviewNone}>
                                                            <img src={cloudSeaIcon} alt={t.settings.cloudSeaEffect} width={20} height={20} />
                                                        </div>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        <div className={styles.colorOptionsContainer}>
                                            {GRADIENT_PRESETS.map(preset => {
                                                const isThemeDefault = preset.id === 'theme-default';
                                                const isActive = !wallpaper && activeColorId === preset.id;
                                                const currentSkyMode = isActive ? skyTimeMode : 'auto';
                                                const currentSkyLabel = SKY_TIME_MODE_LABELS[currentSkyMode][language];

                                                const isDarkTheme = theme === 'dark' || (followSystem && systemTheme === 'dark');
                                                let displayColor = '';
                                                if (isThemeDefault) {
                                                    displayColor = isDefaultTheme
                                                        ? (isActive ? defaultSkyGradient : getSkyGradientForMode('auto'))
                                                        : (isDarkTheme ? DEFAULT_THEME_COLORS.dark : DEFAULT_THEME_COLORS.light);
                                                } else if (isDefaultTheme) {
                                                    displayColor = preset.gradient;
                                                } else {
                                                    displayColor = isDarkTheme && 'solidDark' in preset ? preset.solidDark : preset.solid;
                                                }

                                                const skyTooltipText = !isActive
                                                    ? t.settings.skyModeTooltipInactive
                                                    : skyTimeMode === 'auto'
                                                        ? t.settings.skyModeTooltipAuto
                                                        : t.settings.skyModeTooltipLocked.replace('{mode}', currentSkyLabel);

                                                return (
                                                    <button
                                                        key={preset.id}
                                                        ref={isThemeDefault ? defaultColorBtnRef : undefined}
                                                        className={`${styles.colorOption} ${isActive ? styles.colorOptionActive : ''} ${isThemeDefault && isDefaultTheme ? styles.skyModeOption : ''}`}
                                                        onClick={(e) => handleGradientSelect(preset.id, e)}
                                                        onMouseEnter={isThemeDefault && isDefaultTheme ? () => setShowSkyModeTooltip(true) : undefined}
                                                        onMouseLeave={isThemeDefault && isDefaultTheme ? () => setShowSkyModeTooltip(false) : undefined}
                                                        onFocus={isThemeDefault && isDefaultTheme ? () => setShowSkyModeTooltip(true) : undefined}
                                                        onBlur={isThemeDefault && isDefaultTheme ? () => setShowSkyModeTooltip(false) : undefined}
                                                        title={isThemeDefault && isDefaultTheme ? undefined : (language === 'en' ? preset.nameEn : preset.name)}
                                                        aria-label={isThemeDefault && isDefaultTheme ? `${currentSkyLabel} - ${skyTooltipText}` : (language === 'en' ? preset.nameEn : preset.name)}
                                                        aria-pressed={isActive}
                                                        style={{ background: displayColor }}
                                                    >
                                                        {isThemeDefault && isDefaultTheme && (
                                                            <span className={styles.skyModeLabel}>
                                                                {currentSkyLabel}
                                                            </span>
                                                        )}
                                                    </button>
                                                );
                                            })}
                                            {isDefaultTheme && showSkyModeTooltip && (
                                                <Tooltip
                                                    text={(!wallpaper && activeColorId === 'theme-default')
                                                        ? (skyTimeMode === 'auto'
                                                            ? t.settings.skyModeTooltipAuto
                                                            : t.settings.skyModeTooltipLocked.replace('{mode}', SKY_TIME_MODE_LABELS[skyTimeMode][language]))
                                                        : t.settings.skyModeTooltipInactive}
                                                    targetRef={defaultColorBtnRef}
                                                />
                                            )}
                                        </div>

                                        <div className={styles.wallpaperSection}>
                                            <WallpaperGallery
                                                wallpaperId={wallpaperId}
                                                onWallpaperIdChange={setWallpaperId}
                                                onWallpaperClear={() => setWallpaper(null)}
                                                onWallpaperUpload={uploadWallpaper}
                                            />
                                        </div>
                                    </>
                                )}

                                {activeSection === 'behavior' && (
                                    <>
                                        <div className={styles.sectionHeading}>
                                            <h2>{t.settings.behavior}</h2>
                                            <p>{t.settings.behaviorDescription}</p>
                                        </div>
                                        <div className={styles.behaviorGroups}>
                                            <div className={styles.layoutSection}>
                                                <div className={styles.layoutRow}>
                                                    <span className={styles.layoutLabel}>{t.settings.language}</span>
                                                    <div className={styles.layoutToggleGroup}>
                                                        <div className={styles.layoutHighlight} style={{ transform: `translateX(${language === 'zh' ? 0 : 100}%)` }} aria-hidden="true" />
                                                        <button type="button" className={styles.layoutToggleOption} onClick={() => setLanguage('zh')} aria-pressed={language === 'zh'} title="中文">中文</button>
                                                        <button type="button" className={styles.layoutToggleOption} onClick={() => setLanguage('en')} aria-pressed={language === 'en'} title="EN">EN</button>
                                                    </div>
                                                </div>
                                                <div className={styles.layoutRow}>
                                                    <span className={styles.layoutLabel}>{t.settings.position}</span>
                                                    <div className={styles.layoutToggleGroup}>
                                                        <div className={styles.layoutHighlight} style={{ transform: `translateX(${dockPosition === 'bottom' ? 0 : 100}%)` }} aria-hidden="true" />
                                                        <button type="button" className={styles.layoutToggleOption} onClick={() => setDockPosition('bottom')} aria-pressed={dockPosition === 'bottom'} title={t.settings.bottom}>{t.settings.bottom}</button>
                                                        <button type="button" className={styles.layoutToggleOption} onClick={() => setDockPosition('center')} aria-pressed={dockPosition === 'center'} title={t.settings.center}>{t.settings.center}</button>
                                                    </div>
                                                </div>
                                                <div className={styles.layoutRow}>
                                                    <span className={styles.layoutLabel}>{t.settings.iconSize}</span>
                                                    <div className={styles.layoutToggleGroup}>
                                                        <div className={styles.layoutHighlight} style={{ transform: `translateX(${iconSize === 'large' ? 0 : 100}%)` }} aria-hidden="true" />
                                                        <button type="button" className={styles.layoutToggleOption} onClick={() => setIconSize('large')} aria-pressed={iconSize === 'large'} title={t.settings.large}>{t.settings.large}</button>
                                                        <button type="button" className={styles.layoutToggleOption} onClick={() => setIconSize('small')} aria-pressed={iconSize === 'small'} title={t.settings.small}>{t.settings.small}</button>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className={styles.layoutSection}>
                                                <div className={styles.layoutRow}>
                                                    <span className={styles.layoutLabel}>{t.settings.tabOpeningBehavior}</span>
                                                    <div className={styles.layoutToggleGroup}>
                                                        <div className={styles.layoutHighlight} style={{ transform: `translateX(${openInNewTab ? 0 : 100}%)` }} aria-hidden="true" />
                                                        <button type="button" className={styles.layoutToggleOption} onClick={() => setOpenInNewTab(true)} aria-pressed={openInNewTab} title={t.settings.openInNewTab}>{t.settings.openInNewTab}</button>
                                                        <button type="button" className={styles.layoutToggleOption} onClick={() => setOpenInNewTab(false)} aria-pressed={!openInNewTab} title={t.settings.openInCurrentTab}>{t.settings.openInCurrentTab}</button>
                                                    </div>
                                                </div>
                                                <div className={styles.layoutRow}>
                                                    <span className={styles.layoutLabel}>{t.settings.compressPastedImages}</span>
                                                    <div className={styles.layoutToggleGroup}>
                                                        <div className={styles.layoutHighlight} style={{ transform: `translateX(${compressPastedImages ? 0 : 100}%)` }} aria-hidden="true" />
                                                        <button type="button" className={styles.layoutToggleOption} onClick={() => setCompressPastedImages(true)} aria-pressed={compressPastedImages} title={t.settings.compressPastedImagesOn}>{t.settings.compressPastedImagesOn}</button>
                                                        <button type="button" className={styles.layoutToggleOption} onClick={() => setCompressPastedImages(false)} aria-pressed={!compressPastedImages} title={t.settings.compressPastedImagesOff}>{t.settings.compressPastedImagesOff}</button>
                                                    </div>
                                                </div>
                                                <div className={styles.layoutRow}>
                                                    <span className={styles.layoutLabel}>{t.settings.suggestions}</span>
                                                    <PermissionToggle />
                                                </div>
                                            </div>
                                            <div className={styles.dataCard}>
                                                <div className={styles.dataAccountRow}>
                                                    <div className={styles.dataAccountIcon} aria-hidden="true">
                                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                                            <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
                                                            <path d="M20 20L16.2 16.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                                                        </svg>
                                                    </div>
                                                    <div className={styles.dataAccountInfo}>
                                                        <div className={styles.dataAccountTitleRow}>
                                                            <span className={styles.dataAccountTitle}>
                                                                {t.settings.customSearchEngines}
                                                            </span>
                                                        </div>
                                                        <span className={styles.dataAccountMeta}>
                                                            {t.settings.customSearchEnginesCountMeta.replace('{count}', String(searchEngines.length))}
                                                        </span>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className={`${styles.dataConfigToggle} ${isCustomSearchOpen ? styles.dataConfigToggleOpen : ''}`}
                                                        onClick={() => setIsCustomSearchOpen((prev) => !prev)}
                                                        aria-expanded={isCustomSearchOpen}
                                                    >
                                                        <span>{isCustomSearchOpen ? t.sync.collapse : t.settings.customSearchManage}</span>
                                                        <svg className={styles.dataConfigChevron} width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                                                            <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                                        </svg>
                                                    </button>
                                                </div>

                                                <div className={`${styles.dataDrawer} ${isCustomSearchOpen ? styles.dataDrawerOpen : ''}`}>
                                                    <div className={styles.dataDrawerInner}>
                                                        {hasModifiedBuiltIns && (
                                                            <div className={styles.searchEngineListHeader}>
                                                                <button
                                                                    type="button"
                                                                    className={styles.searchEngineResetBtn}
                                                                    onClick={handleResetSearchEngines}
                                                                >
                                                                    {t.settings.customSearchResetDefaults}
                                                                </button>
                                                            </div>
                                                        )}

                                                        <div className={styles.searchEngineList}>
                                                            {searchEngines.map((engine) => {
                                                                const isEditing = editingCustomEngineId === engine.id;
                                                                const isOnlyEngine = searchEngines.length <= 1;
                                                                return (
                                                                    <div key={engine.id} className={styles.searchEngineItemBlock}>
                                                                        <div className={styles.searchEngineItem}>
                                                                            <div className={styles.searchEngineItemInfo}>
                                                                                <span className={styles.searchEngineItemName}>{engine.name}</span>
                                                                                <span className={styles.searchEngineItemUrl} title={engine.url}>{engine.url}</span>
                                                                            </div>
                                                                            <div className={styles.searchEngineItemActions}>
                                                                                <button
                                                                                    type="button"
                                                                                    className={`${styles.searchEngineIconBtn} ${isEditing ? styles.searchEngineIconBtnActive : ''}`}
                                                                                    onClick={() => handleEditCustomEngine(engine)}
                                                                                    title={t.modal.edit}
                                                                                    aria-expanded={isEditing}
                                                                                    aria-label={`${t.modal.edit} ${engine.name}`}
                                                                                >
                                                                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                                                                        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                                                                    </svg>
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    className={`${styles.searchEngineIconBtn} ${styles.searchEngineIconBtnDanger}`}
                                                                                    onClick={() => handleDeleteCustomEngine(engine.id)}
                                                                                    disabled={isOnlyEngine}
                                                                                    title={isOnlyEngine ? t.settings.customSearchMinOneTip : t.contextMenu.delete}
                                                                                    aria-label={`${t.contextMenu.delete} ${engine.name}`}
                                                                                >
                                                                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                                                                        <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                                                                                    </svg>
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                        {isEditing && (
                                                                            <div className={`${styles.dataDrawerBox} ${styles.searchEngineInlineEditor}`}>
                                                                                <div className={styles.dataInputList}>
                                                                                    <label className={styles.dataInputRow}>
                                                                                        <span className={styles.dataInputLabel}>{t.settings.customSearchNameLabel}</span>
                                                                                        <input
                                                                                            type="text"
                                                                                            className={styles.dataInputField}
                                                                                            value={customEngineName}
                                                                                            onChange={(e) => {
                                                                                                setCustomEngineName(e.target.value);
                                                                                                if (customEngineError) setCustomEngineError('');
                                                                                            }}
                                                                                            onKeyDown={(e) => {
                                                                                                if (e.key === 'Enter') {
                                                                                                    e.preventDefault();
                                                                                                    handleCustomEngineSubmit();
                                                                                                }
                                                                                            }}
                                                                                            placeholder={t.settings.customSearchNamePlaceholder}
                                                                                        />
                                                                                    </label>
                                                                                    <label className={styles.dataInputRow}>
                                                                                        <span className={styles.dataInputLabel}>{t.settings.customSearchUrlLabel}</span>
                                                                                        <input
                                                                                            type="text"
                                                                                            className={styles.dataInputField}
                                                                                            value={customEngineUrl}
                                                                                            onChange={(e) => {
                                                                                                setCustomEngineUrl(e.target.value);
                                                                                                if (customEngineError) setCustomEngineError('');
                                                                                            }}
                                                                                            onKeyDown={(e) => {
                                                                                                if (e.key === 'Enter') {
                                                                                                    e.preventDefault();
                                                                                                    handleCustomEngineSubmit();
                                                                                                }
                                                                                            }}
                                                                                            placeholder={t.settings.customSearchUrlPlaceholder}
                                                                                        />
                                                                                    </label>
                                                                                </div>
                                                                                <p className={styles.searchEngineHint}>{t.settings.customSearchUrlHint}</p>
                                                                                {customEngineError && (
                                                                                    <div className={`${styles.dataFeedbackBanner} ${styles.dataFeedbackFailed}`} role="alert">
                                                                                        <span className={styles.dataFeedbackDot} aria-hidden="true" />
                                                                                        <span className={styles.dataFeedbackText}>{customEngineError}</span>
                                                                                    </div>
                                                                                )}
                                                                                <div className={styles.searchEngineFormActions}>
                                                                                    <button
                                                                                        type="button"
                                                                                        className={`${styles.dataBtn} ${styles.dataBtnFull}`}
                                                                                        onClick={resetCustomEngineForm}
                                                                                    >
                                                                                        {t.modal.cancel}
                                                                                    </button>
                                                                                    <button
                                                                                        type="button"
                                                                                        className={`${styles.dataBtn} ${styles.dataBtnFull} ${styles.dataBtnPrimary}`}
                                                                                        onClick={handleCustomEngineSubmit}
                                                                                    >
                                                                                        {t.modal.save}
                                                                                    </button>
                                                                                </div>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>

                                                        {!isAddingSearchEngine ? (
                                                            <button
                                                                type="button"
                                                                className={styles.searchEngineAddTrigger}
                                                                onClick={handleOpenAddEngine}
                                                            >
                                                                <span>+</span>
                                                                <span>{t.settings.customSearchAddTitle}</span>
                                                            </button>
                                                        ) : (
                                                            <div className={`${styles.dataDrawerBox} ${styles.searchEngineAddPanel}`}>
                                                                <div className={styles.dataInputList}>
                                                                    <label className={styles.dataInputRow}>
                                                                        <span className={styles.dataInputLabel}>{t.settings.customSearchNameLabel}</span>
                                                                        <input
                                                                            type="text"
                                                                            className={styles.dataInputField}
                                                                            value={customEngineName}
                                                                            onChange={(e) => {
                                                                                setCustomEngineName(e.target.value);
                                                                                if (customEngineError) setCustomEngineError('');
                                                                            }}
                                                                            onKeyDown={(e) => {
                                                                                if (e.key === 'Enter') {
                                                                                    e.preventDefault();
                                                                                    handleCustomEngineSubmit();
                                                                                }
                                                                            }}
                                                                            placeholder={t.settings.customSearchNamePlaceholder}
                                                                        />
                                                                    </label>
                                                                    <label className={styles.dataInputRow}>
                                                                        <span className={styles.dataInputLabel}>{t.settings.customSearchUrlLabel}</span>
                                                                        <input
                                                                            type="text"
                                                                            className={styles.dataInputField}
                                                                            value={customEngineUrl}
                                                                            onChange={(e) => {
                                                                                setCustomEngineUrl(e.target.value);
                                                                                if (customEngineError) setCustomEngineError('');
                                                                            }}
                                                                            onKeyDown={(e) => {
                                                                                if (e.key === 'Enter') {
                                                                                    e.preventDefault();
                                                                                    handleCustomEngineSubmit();
                                                                                }
                                                                            }}
                                                                            placeholder={t.settings.customSearchUrlPlaceholder}
                                                                        />
                                                                    </label>
                                                                </div>
                                                                <p className={styles.searchEngineHint}>{t.settings.customSearchUrlHint}</p>
                                                                {customEngineError && (
                                                                    <div className={`${styles.dataFeedbackBanner} ${styles.dataFeedbackFailed}`} role="alert">
                                                                        <span className={styles.dataFeedbackDot} aria-hidden="true" />
                                                                        <span className={styles.dataFeedbackText}>{customEngineError}</span>
                                                                    </div>
                                                                )}
                                                                <div className={styles.searchEngineFormActions}>
                                                                    <button
                                                                        type="button"
                                                                        className={`${styles.dataBtn} ${styles.dataBtnFull}`}
                                                                        onClick={resetCustomEngineForm}
                                                                    >
                                                                        {t.modal.cancel}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className={`${styles.dataBtn} ${styles.dataBtnFull} ${styles.dataBtnPrimary}`}
                                                                        onClick={handleCustomEngineSubmit}
                                                                    >
                                                                        {t.modal.add}
                                                                    </button>
                                                                </div>
                                                                <div className={styles.searchPresetSection}>
                                                                    <span className={styles.searchPresetLabel}>{t.settings.customSearchPresetsTitle}</span>
                                                                    <div className={styles.searchPresetList}>
                                                                        {CUSTOM_SEARCH_PRESETS.map((preset) => {
                                                                            const isAdded = searchEngines.some((engine) => engine.url === preset.url);
                                                                            return (
                                                                                <button
                                                                                    key={preset.id}
                                                                                    type="button"
                                                                                    className={`${styles.searchPresetChip} ${isAdded ? styles.searchPresetChipAdded : ''}`}
                                                                                    onClick={() => handleAddPresetEngine(preset)}
                                                                                    disabled={isAdded}
                                                                                    title={preset.url}
                                                                                >
                                                                                    <span>{isAdded ? '✓' : '+'}</span>
                                                                                    <span>{preset.name}</span>
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </>
                                )}

                                {activeSection === 'data' && (
                                    <>
                                        <div className={styles.sectionHeading}>
                                            <h2>{t.settings.data}</h2>
                                            <p>{t.settings.dataDescription}</p>
                                        </div>

                                        <div className={styles.dataGroups}>
                                            <section className={styles.dataGroup} aria-label={t.sync.title}>
                                                <div className={styles.dataCard}>
                                                    <div className={styles.dataAccountRow}>
                                                        <div className={styles.dataAccountIcon} aria-hidden="true">
                                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                                                <path d="M6 16.5C4.067 16.5 2.5 14.933 2.5 13C2.5 11.2336 3.82137 9.77196 5.53982 9.53587C6.01258 6.84074 8.2435 4.80005 11 4.80005C13.9142 4.80005 16.3262 6.95315 16.8924 9.74204C17.1517 9.68452 17.4243 9.65342 17.7059 9.65342C20.3547 9.65342 22.5019 11.8006 22.5019 14.4495C22.5019 17.0983 20.3547 19.2455 17.7059 19.2455L6 19.2455" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                                                            </svg>
                                                        </div>
                                                        <div className={styles.dataAccountInfo}>
                                                            <div className={styles.dataAccountTitleRow}>
                                                                <span className={styles.dataAccountTitle}>
                                                                    {isServerConfigured ? serverHost : 'WebDAV'}
                                                                </span>
                                                                {status !== 'untested' && (
                                                                    <span
                                                                        className={`${styles.dataStatusDot} ${status === 'success' ? styles.dataStatusDotSuccess : styles.dataStatusDotFailed}`}
                                                                        title={status === 'success' ? t.sync.statusSuccess : t.sync.statusFailed}
                                                                    />
                                                                )}
                                                            </div>
                                                            <span className={styles.dataAccountMeta}>{accountSubtitle}</span>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className={`${styles.dataConfigToggle} ${isWebDavConfigOpen ? styles.dataConfigToggleOpen : ''}`}
                                                            onClick={() => setIsWebDavConfigOpen((prev) => !prev)}
                                                            aria-expanded={isWebDavConfigOpen}
                                                        >
                                                            <span>{isWebDavConfigOpen ? t.sync.collapse : t.sync.configure}</span>
                                                            <svg className={styles.dataConfigChevron} width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                                                                <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                                            </svg>
                                                        </button>
                                                    </div>

                                                    <div className={`${styles.dataDrawer} ${isWebDavConfigOpen ? styles.dataDrawerOpen : ''}`}>
                                                        <div className={styles.dataDrawerInner}>
                                                            <div className={styles.dataDrawerBox}>
                                                                <div className={styles.dataInputList}>
                                                                    <label className={styles.dataInputRow}>
                                                                        <span className={styles.dataInputLabel}>{t.sync.serverUrl}</span>
                                                                        <input
                                                                            type="text"
                                                                            className={styles.dataInputField}
                                                                            value={serverUrl}
                                                                            onChange={(e) => setServerUrl(e.target.value)}
                                                                            onBlur={(e) => saveToStorage('EclipseTab_webdav_url', e.target.value)}
                                                                            placeholder="https://dav.jianguoyun.com/dav/"
                                                                        />
                                                                    </label>
                                                                    <label className={styles.dataInputRow}>
                                                                        <span className={styles.dataInputLabel}>{t.sync.username}</span>
                                                                        <input
                                                                            type="text"
                                                                            className={styles.dataInputField}
                                                                            value={username}
                                                                            onChange={(e) => setUsername(e.target.value)}
                                                                            onBlur={(e) => saveToStorage('EclipseTab_webdav_user', e.target.value)}
                                                                            placeholder="user@example.com"
                                                                        />
                                                                    </label>
                                                                    <label className={styles.dataInputRow}>
                                                                        <span className={styles.dataInputLabel}>{t.sync.password}</span>
                                                                        <input
                                                                            type="password"
                                                                            className={styles.dataInputField}
                                                                            value={password}
                                                                            onChange={(e) => setPassword(e.target.value)}
                                                                            onBlur={(e) => saveToStorage('EclipseTab_webdav_pass', e.target.value)}
                                                                            placeholder={t.sync.password}
                                                                        />
                                                                    </label>
                                                                </div>
                                                                <div className={styles.dataDrawerActions}>
                                                                    <button
                                                                        type="button"
                                                                        className={`${styles.dataBtn} ${styles.dataBtnFull}`}
                                                                        onClick={handleTestConnection}
                                                                        disabled={isTesting}
                                                                    >
                                                                        {isTesting ? 'Testing...' : t.sync.testConnection}
                                                                    </button>
                                                                </div>
                                                                {statusSource === 'test' && statusMsg && (
                                                                    <div
                                                                        className={`${styles.dataFeedbackBanner} ${status === 'success' ? styles.dataFeedbackSuccess : status === 'failed' ? styles.dataFeedbackFailed : ''}`}
                                                                        role="status"
                                                                    >
                                                                        <span className={styles.dataFeedbackDot} aria-hidden="true" />
                                                                        <span className={styles.dataFeedbackText}>{statusMsg}</span>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className={styles.dataOptionList}>
                                                        <div className={styles.dataOptionRow}>
                                                            <span className={styles.dataOptionLabel}>{t.sync.autoSyncTitle}</span>
                                                            <button
                                                                type="button"
                                                                className={`${styles.dataToggle} ${autoSync ? styles.dataToggleActive : ''}`}
                                                                onClick={() => { const next = !autoSync; setAutoSync(next); setAutoSyncEnabled(next); }}
                                                                aria-pressed={autoSync}
                                                                aria-label={t.sync.autoSyncTitle}
                                                            >
                                                                <span className={styles.dataToggleKnob} />
                                                            </button>
                                                        </div>
                                                        <div className={styles.dataOptionRow}>
                                                            <span className={styles.dataOptionLabel}>{t.sync.syncWallpaper}</span>
                                                            <button
                                                                type="button"
                                                                className={`${styles.dataToggle} ${syncWallpaper ? styles.dataToggleActive : ''}`}
                                                                onClick={() => { const next = !syncWallpaper; setSyncWallpaper(next); localStorage.setItem('EclipseTab_syncWallpaper', String(next)); }}
                                                                aria-pressed={syncWallpaper}
                                                                aria-label={t.sync.syncWallpaper}
                                                            >
                                                                <span className={styles.dataToggleKnob} />
                                                            </button>
                                                        </div>
                                                        <div className={styles.dataOptionRow}>
                                                            <span className={styles.dataOptionLabel}>{t.sync.syncStickers}</span>
                                                            <button
                                                                type="button"
                                                                className={`${styles.dataToggle} ${syncStickers ? styles.dataToggleActive : ''}`}
                                                                onClick={() => { const next = !syncStickers; setSyncStickers(next); localStorage.setItem('EclipseTab_syncStickers', String(next)); }}
                                                                aria-pressed={syncStickers}
                                                                aria-label={t.sync.syncStickers}
                                                            >
                                                                <span className={styles.dataToggleKnob} />
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <div className={styles.dataActionBar}>
                                                        <div className={styles.dataActionRow}>
                                                            <button
                                                                type="button"
                                                                className={`${styles.dataBtn} ${styles.dataBtnFull}`}
                                                                onClick={handleDownload}
                                                                disabled={isDownloading}
                                                            >
                                                                {isDownloading ? 'Downloading...' : t.sync.downloadFromCloud}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className={`${styles.dataBtn} ${styles.dataBtnFull} ${styles.dataBtnPrimary}`}
                                                                onClick={handleUpload}
                                                                disabled={isUploading}
                                                            >
                                                                {isUploading ? 'Uploading...' : t.sync.uploadToCloud}
                                                            </button>
                                                        </div>
                                                        {statusSource === 'sync' && statusMsg && (
                                                            <div
                                                                className={`${styles.dataFeedbackBanner} ${status === 'success' ? styles.dataFeedbackSuccess : status === 'failed' ? styles.dataFeedbackFailed : ''}`}
                                                                role="status"
                                                            >
                                                                <span className={styles.dataFeedbackDot} aria-hidden="true" />
                                                                <span className={styles.dataFeedbackText}>{statusMsg}</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </section>

                                            <section className={styles.dataGroup} aria-labelledby="settings-local-backup-title">
                                                <div className={`${styles.dataCard} ${styles.dataBackupCard}`}>
                                                    <h3 id="settings-local-backup-title" className={styles.dataCardTitle}>
                                                        {t.sync.localBackup}
                                                    </h3>
                                                    <div className={styles.dataActionRow}>
                                                        <button
                                                            type="button"
                                                            className={`${styles.dataBtn} ${styles.dataBtnFull}`}
                                                            onClick={handleExportBackup}
                                                            disabled={isBackupBusy}
                                                        >
                                                            {isBackupBusy ? '...' : t.settings.exportBackup}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={`${styles.dataBtn} ${styles.dataBtnFull}`}
                                                            onClick={() => backupInputRef.current?.click()}
                                                            disabled={isBackupBusy}
                                                        >
                                                            {t.settings.importBackup}
                                                        </button>
                                                    </div>
                                                    <input ref={backupInputRef} type="file" accept=".zip,application/zip" onChange={handleImportBackup} style={{ display: 'none' }} />
                                                </div>
                                            </section>
                                        </div>
                                    </>
                                )}

                                {activeSection === 'widgets' && (
                                    <>
                                        <div className={styles.sectionHeading}>
                                            <h2>{t.settings.widgets}</h2>
                                            <p>{t.settings.widgetsDescription}</p>
                                        </div>
                                        <div className={styles.widgetList}>
                                            <WidgetPreview size={WIDGET_SIZE} addLabel={t.settings.addDateClockWidget}
                                                onAdd={() => handleAddProductivityWidget('dateClock')}>
                                                {scale => <DateClockWidget preview scale={scale} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={WIDGET_SIZE} addLabel={t.settings.addCalendarWidget}
                                                onAdd={() => handleAddProductivityWidget('calendar')}>
                                                {scale => <CalendarWidget preview scale={scale} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={WIDGET_SIZE} addLabel={t.settings.addFocusWidget}
                                                onAdd={() => handleAddProductivityWidget('focus')}>
                                                {scale => <FocusWidget preview scale={scale} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={WIDGET_SIZE} addLabel={t.settings.addCountdownWidget}
                                                onAdd={() => handleAddProductivityWidget('countdown')}>
                                                {scale => <CountdownWidget preview scale={scale} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={CLOCK_WIDGET_SIZE} addLabel={t.settings.addClockWidget}
                                                onAdd={handleAddClockWidget}>
                                                {scale => <ClockWidget preview scale={scale} cornerRadius={CLOCK_WIDGET_CORNER_RADIUS} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={ANALOG_CLOCK_WIDGET_SIZE} addLabel={t.settings.addAnalogClockWidget}
                                                onAdd={handleAddAnalogClockWidget}>
                                                {scale => <AnalogClockWidget preview scale={scale} cornerRadius={ANALOG_CLOCK_WIDGET_CORNER_RADIUS} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={ANALOG_CLOCK_WIDGET_SIZE} addLabel={t.settings.addRoundedAnalogClockWidget}
                                                onAdd={handleAddRoundedAnalogClockWidget}>
                                                {scale => <AnalogClockWidget preview scale={scale} shape="roundedSquare" cornerRadius={ANALOG_CLOCK_WIDGET_CORNER_RADIUS} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={WIDGET_SIZE} addLabel={t.settings.addFlipClockWidget}
                                                onAdd={() => handleAddProductivityWidget('flipClock')}>
                                                {scale => <FlipClockWidget preview scale={scale} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={WIDGET_SIZE} addLabel={t.settings.addShakeClockWidget}
                                                onAdd={() => handleAddProductivityWidget('shakeClock')}>
                                                {scale => <ShakeClockWidget preview scale={scale} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={WIDGET_SIZE} addLabel={t.settings.addPosterClockWidget}
                                                onAdd={() => handleAddProductivityWidget('posterClock')}>
                                                {scale => <PosterClockWidget preview scale={scale} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={WIDGET_SIZE} addLabel={t.settings.addNumeralClockWidget}
                                                onAdd={() => handleAddProductivityWidget('numeralClock')}>
                                                {scale => <NumeralClockWidget preview scale={scale} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={WIDGET_SIZE} addLabel={t.settings.addCoinWidget}
                                                onAdd={() => handleAddProductivityWidget('coin')}>
                                                {scale => <CoinWidget preview scale={scale} />}
                                            </WidgetPreview>
                                            <WidgetPreview size={WIDGET_SIZE} addLabel={t.settings.addDiceWidget}
                                                onAdd={() => handleAddProductivityWidget('dice')}>
                                                {scale => <DiceWidget preview scale={scale} />}
                                            </WidgetPreview>
                                        </div>
                                    </>
                                )}
                            </main>
                        </div>

                    </div>
                </div>
            </div>
        </>
    );
};
