import { DockItem, SearchEngine, SpacesState, createDefaultSpacesState, Sticker } from '@/shared/types';

const STORAGE_KEYS = {
  DOCK_ITEMS: 'EclipseTab_dockItems',
  SEARCH_ENGINE: 'EclipseTab_searchEngine',
  SEARCH_ENGINES: 'EclipseTab_searchEngines',
  CUSTOM_SEARCH_ENGINES: 'EclipseTab_customSearchEngines',
  // 搜索框 Tab 切换引擎提示是否已关闭
  SEARCH_TAB_HINT_DISMISSED: 'EclipseTab_searchTabHintDismissed',
  // Config (Unified settings)
  CONFIG: 'EclipseTab_config',

  // Legacy Keys (kept for reference, strictly used for migration)
  // THEME: 'EclipseTab_theme',
  // FOLLOW_SYSTEM: 'EclipseTab_followSystem',
  // DOCK_POSITION: 'EclipseTab_dockPosition',
  // ICON_SIZE: 'EclipseTab_iconSize',
  // GRADIENT: 'EclipseTab_gradient',
  // TEXTURE: 'EclipseTab_texture',

  WALLPAPER_ID: 'EclipseTab_wallpaperId',

  // Focus Spaces
  SPACES: 'EclipseTab_spaces',
  // Zen Shelf Stickers
  STICKERS: 'EclipseTab_stickers',
  // Deleted Stickers (Recycle Bin)
  DELETED_STICKERS: 'EclipseTab_deletedStickers',
  // 贴纸图片迁移标记
  STICKER_IMAGES_MIGRATED: 'EclipseTab_stickerImagesMigrated',
} as const;

// Unified Configuration Interface
interface AppConfig {
  theme: string;
  followSystem: boolean;
  dockPosition: 'center' | 'bottom';
  iconSize: 'large' | 'small';
  texture: string;
  glassEffect: string;
  gradient: string | null;
  solidGradient: string | null;
  skyTimeMode: string;
  openInNewTab: boolean;
  compressPastedImages: boolean;
}

const DEFAULT_CONFIG: AppConfig = {
  theme: 'light',
  followSystem: true,
  dockPosition: 'bottom',
  iconSize: 'large',
  texture: 'point',
  glassEffect: 'none',
  gradient: null,
  solidGradient: null,
  skyTimeMode: 'auto',
  openInNewTab: true,
  compressPastedImages: true,
};

// ============================================================================
// 性能优化: 内存缓存层（由本地写入与跨标签页 storage 事件精确失效，避免每次读取触发同步 localStorage IPC）
// ============================================================================
interface CacheEntry<T> {
  data: T;
  raw: string;
}

const memoryCache = {
  spaces: null as CacheEntry<SpacesState> | null,
  stickers: null as CacheEntry<Sticker[]> | null,
  deletedStickers: null as CacheEntry<Sticker[]> | null,
  config: null as CacheEntry<AppConfig> | null,
};

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key === null) {
      memoryCache.spaces = null;
      memoryCache.stickers = null;
      memoryCache.deletedStickers = null;
      memoryCache.config = null;
      return;
    }
    if (event.key === STORAGE_KEYS.CONFIG) memoryCache.config = null;
    else if (event.key === STORAGE_KEYS.SPACES) memoryCache.spaces = null;
    else if (event.key === STORAGE_KEYS.STICKERS) memoryCache.stickers = null;
    else if (event.key === STORAGE_KEYS.DELETED_STICKERS) memoryCache.deletedStickers = null;
  });
}

export const storage = {
  // ==========================================================================
  // Configuration Management (New Structured Storage)
  // ==========================================================================

  getConfig(): AppConfig {
    try {
      if (memoryCache.config) return memoryCache.config.data;

      const json = localStorage.getItem(STORAGE_KEYS.CONFIG);
      if (json) {
        const parsed = JSON.parse(json);
        const config = parsed && typeof parsed === 'object'
          ? { ...DEFAULT_CONFIG, ...parsed }
          : { ...DEFAULT_CONFIG };
        memoryCache.config = { data: config, raw: json };
        return config;
      }

      // Migration: Try to read legacy keys
      const config = { ...DEFAULT_CONFIG };

      const legacyTheme = localStorage.getItem('EclipseTab_theme');
      if (legacyTheme) config.theme = legacyTheme;

      const legacyFollow = localStorage.getItem('EclipseTab_followSystem');
      if (legacyFollow !== null) config.followSystem = legacyFollow === 'true';

      const legacyDockPos = localStorage.getItem('EclipseTab_dockPosition');
      if (legacyDockPos === 'center' || legacyDockPos === 'bottom') config.dockPosition = legacyDockPos;

      const legacyIconSize = localStorage.getItem('EclipseTab_iconSize');
      if (legacyIconSize === 'small' || legacyIconSize === 'large') config.iconSize = legacyIconSize;

      const legacyTexture = localStorage.getItem('EclipseTab_texture');
      if (legacyTexture) config.texture = legacyTexture;

      const legacyGradient = localStorage.getItem('EclipseTab_gradient');
      if (legacyGradient) config.gradient = legacyGradient;

      const legacyOpenInNewTab = localStorage.getItem('EclipseTab_openInNewTab');
      if (legacyOpenInNewTab !== null) config.openInNewTab = legacyOpenInNewTab === 'true';

      // Save migrated config
      const newJson = JSON.stringify(config);
      localStorage.setItem(STORAGE_KEYS.CONFIG, newJson);
      memoryCache.config = { data: config, raw: newJson };

      return config;
    } catch {
      return DEFAULT_CONFIG;
    }
  },

  saveConfig(config: AppConfig): void {
    try {
      const json = JSON.stringify(config);
      if (memoryCache.config?.raw === json) return;
      localStorage.setItem(STORAGE_KEYS.CONFIG, json);
      memoryCache.config = { data: config, raw: json };
    } catch (error) {
      console.error('Failed to save config:', error);
    }
  },

  updateConfig(patch: Partial<AppConfig>): void {
    const current = this.getConfig();
    const next = { ...current, ...patch };
    this.saveConfig(next);
  },

  getSolidGradient(): string | null {
    return this.getConfig().solidGradient;
  },

  saveSolidGradient(solidGradient: string | null): void {
    this.updateConfig({ solidGradient });
  },

  // ==========================================================================
  // Specific Settings Accessors (Adapters using getConfig/saveConfig)
  // ==========================================================================

  getTheme(): string {
    return this.getConfig().theme;
  },

  saveTheme(theme: string): void {
    this.updateConfig({ theme });
  },

  getFollowSystem(): boolean {
    return this.getConfig().followSystem;
  },

  saveFollowSystem(followSystem: boolean): void {
    this.updateConfig({ followSystem });
  },

  getDockPosition(): 'center' | 'bottom' {
    return this.getConfig().dockPosition;
  },

  saveDockPosition(dockPosition: 'center' | 'bottom'): void {
    this.updateConfig({ dockPosition });
  },

  getIconSize(): 'large' | 'small' {
    return this.getConfig().iconSize;
  },

  saveIconSize(iconSize: 'large' | 'small'): void {
    this.updateConfig({ iconSize });
  },

  getTexture(): string {
    return this.getConfig().texture;
  },

  saveTexture(texture: string): void {
    this.updateConfig({ texture });
  },

  getGlassEffect(): string {
    return this.getConfig().glassEffect || 'none';
  },

  saveGlassEffect(glassEffect: string): void {
    this.updateConfig({ glassEffect });
  },

  getGradient(): string | null {
    return this.getConfig().gradient;
  },

  saveGradient(gradient: string | null): void {
    this.updateConfig({ gradient });
  },

  getSkyTimeMode(): string {
    return this.getConfig().skyTimeMode || 'auto';
  },

  saveSkyTimeMode(skyTimeMode: string): void {
    this.updateConfig({ skyTimeMode });
  },

  getOpenInNewTab(): boolean {
    return this.getConfig().openInNewTab;
  },

  saveOpenInNewTab(openInNewTab: boolean): void {
    this.updateConfig({ openInNewTab });
  },

  getCompressPastedImages(): boolean {
    return this.getConfig().compressPastedImages;
  },

  saveCompressPastedImages(compressPastedImages: boolean): void {
    this.updateConfig({ compressPastedImages });
  },

  // ==========================================================================
  // Large Data / Independent Storage
  // ==========================================================================

  getDockItems(): DockItem[] {
    try {
      const items = localStorage.getItem(STORAGE_KEYS.DOCK_ITEMS);
      return items ? JSON.parse(items) : [];
    } catch {
      return [];
    }
  },

  saveDockItems(items: DockItem[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.DOCK_ITEMS, JSON.stringify(items));
    } catch (error) {
      console.error('Failed to save dock items:', error);
    }
  },

  getSearchEngine(): SearchEngine | null {
    try {
      const engine = localStorage.getItem(STORAGE_KEYS.SEARCH_ENGINE);
      return engine ? JSON.parse(engine) : null;
    } catch {
      return null;
    }
  },

  saveSearchEngine(engine: SearchEngine): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SEARCH_ENGINE, JSON.stringify(engine));
    } catch (error) {
      console.error('Failed to save search engine:', error);
    }
  },

  getSearchEngines(): SearchEngine[] | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SEARCH_ENGINES);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return null;
      const valid = parsed
        .filter((item): item is SearchEngine => Boolean(
          item &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.url === 'string' &&
          item.id.trim() &&
          item.name.trim() &&
          item.url.trim()
        ))
        .map(item => ({
          id: item.id,
          name: item.name,
          url: item.url,
          ...(item.isCustom ? { isCustom: true } : {}),
        }));
      return valid.length > 0 ? valid : null;
    } catch {
      return null;
    }
  },

  saveSearchEngines(engines: SearchEngine[]): void {
    try {
      const normalized = engines.map(engine => ({
        id: engine.id,
        name: engine.name,
        url: engine.url,
        ...(engine.isCustom ? { isCustom: true } : {}),
      }));
      localStorage.setItem(STORAGE_KEYS.SEARCH_ENGINES, JSON.stringify(normalized));
    } catch (error) {
      console.error('Failed to save search engines:', error);
    }
  },

  getCustomSearchEngines(): SearchEngine[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CUSTOM_SEARCH_ENGINES);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item): item is SearchEngine => Boolean(
          item &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.url === 'string' &&
          item.id.trim() &&
          item.name.trim() &&
          item.url.trim()
        ))
        .map(item => ({
          id: item.id,
          name: item.name,
          url: item.url,
          isCustom: true,
        }));
    } catch {
      return [];
    }
  },

  saveCustomSearchEngines(engines: SearchEngine[]): void {
    try {
      const normalized = engines.map(engine => ({
        id: engine.id,
        name: engine.name,
        url: engine.url,
        isCustom: true,
      }));
      localStorage.setItem(STORAGE_KEYS.CUSTOM_SEARCH_ENGINES, JSON.stringify(normalized));
    } catch (error) {
      console.error('Failed to save custom search engines:', error);
    }
  },

  getSearchTabHintDismissed(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEYS.SEARCH_TAB_HINT_DISMISSED) === 'true';
    } catch {
      return false;
    }
  },

  dismissSearchTabHint(): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SEARCH_TAB_HINT_DISMISSED, 'true');
    } catch (error) {
      console.error('Failed to save search hint state:', error);
    }
  },

  getWallpaperId(): string | null {
    try {
      return localStorage.getItem(STORAGE_KEYS.WALLPAPER_ID);
    } catch {
      return null;
    }
  },

  saveWallpaperId(id: string | null): void {
    try {
      if (id) {
        localStorage.setItem(STORAGE_KEYS.WALLPAPER_ID, id);
      } else {
        localStorage.removeItem(STORAGE_KEYS.WALLPAPER_ID);
      }
    } catch (error) {
      console.error('Failed to save wallpaper ID:', error);
    }
  },

  // ==========================================================================
  // Focus Spaces
  // ==========================================================================

  getSpaces(): SpacesState {
    try {
      if (memoryCache.spaces) return memoryCache.spaces.data;

      const spacesJson = localStorage.getItem(STORAGE_KEYS.SPACES);
      if (spacesJson) {
        const parsed = JSON.parse(spacesJson);
        if (parsed && Array.isArray(parsed.spaces) && parsed.spaces.length > 0) {
          const hasActive = parsed.spaces.some((s: { id?: string }) => s?.id === parsed.activeSpaceId);
          const normalized: SpacesState = hasActive
            ? parsed
            : { ...parsed, activeSpaceId: parsed.spaces[0].id };
          memoryCache.spaces = { data: normalized, raw: spacesJson };
          return normalized;
        }
      }

      // Migration from legacy dock items
      const legacyItems = this.getDockItems();
      if (legacyItems.length > 0) {
        const migratedState = createDefaultSpacesState(legacyItems);
        this.saveSpaces(migratedState);
        return migratedState;
      }

      const defaultState = createDefaultSpacesState();
      this.saveSpaces(defaultState);
      return defaultState;
    } catch (error) {
      console.error('Failed to get spaces:', error);
      // 读取或解析异常时不覆盖 localStorage，防止破坏可能可恢复的用户数据
      return createDefaultSpacesState();
    }
  },

  saveSpaces(state: SpacesState): void {
    try {
      const json = JSON.stringify(state);
      if (memoryCache.spaces?.raw === json) return;
      localStorage.setItem(STORAGE_KEYS.SPACES, json);
      memoryCache.spaces = { data: state, raw: json };
    } catch (error) {
      console.error('Failed to save spaces:', error);
    }
  },

  clearSpaces(): void {
    try {
      localStorage.removeItem(STORAGE_KEYS.SPACES);
      memoryCache.spaces = null;
    } catch (error) {
      console.error('Failed to clear spaces:', error);
    }
  },

  // ==========================================================================
  // Zen Shelf Stickers
  // ==========================================================================

  getStickers(): Sticker[] {
    try {
      if (memoryCache.stickers) return memoryCache.stickers.data;

      const stickersJson = localStorage.getItem(STORAGE_KEYS.STICKERS);
      if (stickersJson) {
        const parsed = JSON.parse(stickersJson);
        if (Array.isArray(parsed)) {
          memoryCache.stickers = { data: parsed, raw: stickersJson };
          return parsed;
        }
      }
      return [];
    } catch (error) {
      console.error('Failed to get stickers:', error);
      return [];
    }
  },

  saveStickers(stickers: Sticker[]): void {
    try {
      const json = JSON.stringify(stickers);
      if (memoryCache.stickers?.raw === json) return;
      localStorage.setItem(STORAGE_KEYS.STICKERS, json);
      memoryCache.stickers = { data: stickers, raw: json };
    } catch (error) {
      console.error('Failed to save stickers:', error);
    }
  },

  getDeletedStickers(): Sticker[] {
    try {
      if (memoryCache.deletedStickers) return memoryCache.deletedStickers.data;

      const deletedStickersJson = localStorage.getItem(STORAGE_KEYS.DELETED_STICKERS);
      if (deletedStickersJson) {
        const parsed = JSON.parse(deletedStickersJson);
        if (Array.isArray(parsed)) {
          memoryCache.deletedStickers = { data: parsed, raw: deletedStickersJson };
          return parsed;
        }
      }
      return [];
    } catch (error) {
      console.error('Failed to get deleted stickers:', error);
      return [];
    }
  },

  saveDeletedStickers(stickers: Sticker[]): void {
    try {
      const json = JSON.stringify(stickers);
      if (memoryCache.deletedStickers?.raw === json) return;
      localStorage.setItem(STORAGE_KEYS.DELETED_STICKERS, json);
      memoryCache.deletedStickers = { data: stickers, raw: json };
    } catch (error) {
      console.error('Failed to save deleted stickers:', error);
    }
  },

  // ==========================================================================
  // 贴纸图片迁移
  // ==========================================================================

  isStickerImagesMigrated(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEYS.STICKER_IMAGES_MIGRATED) === 'true';
    } catch {
      return false;
    }
  },

  markStickerImagesMigrated(): void {
    try {
      localStorage.setItem(STORAGE_KEYS.STICKER_IMAGES_MIGRATED, 'true');
    } catch (error) {
      console.error('Failed to mark sticker images migrated:', error);
    }
  },

  /**
   * 清理旧版壁纸 localStorage 数据
   */
  cleanupLegacyWallpaper(): void {
    try {
      localStorage.removeItem('EclipseTab_wallpaper');
      localStorage.removeItem('EclipseTab_lastWallpaper');
    } catch {
      // ignore
    }
  },
};
