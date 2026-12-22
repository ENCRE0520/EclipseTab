import { useState, useMemo, useCallback, lazy, Suspense, useEffect, useRef } from 'react';
import { DockItem } from './shared/types';
import { SEARCH_ENGINES } from './features/search/constants/searchEngines';
import { useDockData, useDockUI, useDockDrag } from './features/dock/context/DockContext';
import { useThemeData } from './features/theme/context/ThemeContext';
import { openSafeUrl } from './shared/utils/url';
import { DockLayoutContainer } from './features/dock/components/DockLayoutContainer';
import { Editor } from './features/editor/components/Editor/Editor';
import { Settings } from './features/settings/components/Settings/Settings';
import { Background } from './features/theme/components/Background/Background';
import { ZenShelf } from './features/shelf/components/ZenShelf';
import { useAutoSync } from './features/sync/hooks/useAutoSync';
import styles from './App.module.css';

// ============================================================================
// 性能优化: 懒加载非核心组件，减少初始包大小
// ============================================================================
const FolderView = lazy(() => import('./features/dock/components/FolderView/FolderView').then(m => ({ default: m.FolderView })));
const AddEditModal = lazy(() => import('./features/dock/components/Modal/AddEditModal').then(m => ({ default: m.AddEditModal })));
const SearchEngineModal = lazy(() => import('./features/search/components/Modal/SearchEngineModal').then(m => ({ default: m.SearchEngineModal })));
const SettingsModal = lazy(() => import('./features/settings/components/Modal/SettingsModal').then(m => ({ default: m.SettingsModal })));
const BatchImportView = lazy(() => import('./features/dock/components/BatchImport/BatchImportView').then(m => ({ default: m.BatchImportView })));


function App() {
  // ============================================================================
  // 性能优化: 使用细粒度 Context Hooks 减少不必要的重渲染
  // ============================================================================

  // 数据层 (低频变化) - 仅在 dockItems/searchEngine 变化时重渲染
  const {
    dockItems,
    selectedSearchEngine,
    setSelectedSearchEngine,
    handleItemSave,
    handleFolderItemsReorder,
    handleFolderItemDelete,
    handleDragFromFolder,
  } = useDockData();

  // UI 层 (中频变化) - 仅在 editMode/openFolder 变化时重渲染
  const {
    isEditMode,
    openFolderId,
    folderAnchor,
    setIsEditMode,
    setOpenFolderId,
    setFolderAnchor,
  } = useDockUI();

  // 拖拽层 (高频变化) - 仅在拖拽状态变化时重渲染
  const { draggingItem, setDraggingItem } = useDockDrag();
  const { openInNewTab } = useThemeData();

  // 计算派生状态
  const openFolder = useMemo(
    () => dockItems.find((item) => item.id === openFolderId),
    [dockItems, openFolderId]
  );

  // 本地 UI 状态 (Modal 相关)
  const [isAddEditModalOpen, setIsAddEditModalOpen] = useState(false);
  const [isSearchEngineModalOpen, setIsSearchEngineModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'appearance' | 'behavior' | 'data'>('appearance');
  const [searchEngineAnchor, setSearchEngineAnchor] = useState<DOMRect | null>(null);
  const [addIconAnchor, setAddIconAnchor] = useState<DOMRect | null>(null);
  const [editingItem, setEditingItem] = useState<DockItem | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [isTouchUI, setIsTouchUI] = useState(false);
  const [isBatchImportOpen, setIsBatchImportOpen] = useState(false);

  // 跟踪拖拽来源，用于区分内部拖拽和外部拖拽
  const [draggingFromFolder, setDraggingFromFolder] = useState(false);

  // 用于检测悬停区域的 Refs
  const settingsAreaRef = useRef<HTMLDivElement>(null);
  const editorAreaRef = useRef<HTMLDivElement>(null);

  // 跟踪哪些 Modal 已经被打开过，以便保持挂载从而播放退出动画
  const mountedModals = useRef({
    addEdit: false,
    searchEngine: false,
    settings: false,
    batchImport: false,
  });

  useEffect(() => {
    if (isAddEditModalOpen) mountedModals.current.addEdit = true;
    if (isSearchEngineModalOpen) mountedModals.current.searchEngine = true;
    if (isSettingsModalOpen) mountedModals.current.settings = true;
    if (isBatchImportOpen) mountedModals.current.batchImport = true;
  }, [isAddEditModalOpen, isSearchEngineModalOpen, isSettingsModalOpen, isBatchImportOpen]);

  // 自动同步：每次新标签页打开时检测云端更新
  useAutoSync();

  // ============================================================================
  // 性能优化: 使用 RAF 节流 + 状态变化检测，减少 mousemove 期间的重渲染
  // ============================================================================
  const lastSettingsState = useRef(false);
  const lastEditorState = useRef(false);
  const rafId = useRef<number>(0);

  useEffect(() => {
    const media = window.matchMedia('(hover: none), (pointer: coarse)');
    const updateTouchUI = () => {
      setIsTouchUI(media.matches);
      if (media.matches) {
        setShowSettings(true);
        setShowEditor(true);
      }
    };

    updateTouchUI();
    media.addEventListener('change', updateTouchUI);
    return () => media.removeEventListener('change', updateTouchUI);
  }, []);

  useEffect(() => {
    let settingsRect: DOMRect | null = null;
    let editorRect: DOMRect | null = null;

    const updateZoneRects = () => {
      settingsRect = settingsAreaRef.current?.getBoundingClientRect() ?? null;
      editorRect = editorAreaRef.current?.getBoundingClientRect() ?? null;
    };

    updateZoneRects();

    const handleMouseMove = (e: MouseEvent) => {
      // 取消上一帧的待处理更新
      if (rafId.current) {
        cancelAnimationFrame(rafId.current);
      }

      rafId.current = requestAnimationFrame(() => {
        // 检查设置区域 (左上角) - 使用缓存矩形避免每帧强制重排
        if (settingsRect) {
          const inSettingsZone = e.clientX >= settingsRect.left && e.clientX <= settingsRect.right &&
            e.clientY >= settingsRect.top && e.clientY <= settingsRect.bottom;
          if (inSettingsZone !== lastSettingsState.current) {
            lastSettingsState.current = inSettingsZone;
            setShowSettings(inSettingsZone);
          }
        }
        // 检查编辑器区域 (右上角)
        if (editorRect) {
          const inEditorZone = e.clientX >= editorRect.left && e.clientX <= editorRect.right &&
            e.clientY >= editorRect.top && e.clientY <= editorRect.bottom;
          if (inEditorZone !== lastEditorState.current) {
            lastEditorState.current = inEditorZone;
            setShowEditor(inEditorZone);
          }
        }
      });
    };

    document.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('resize', updateZoneRects, { passive: true });
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('resize', updateZoneRects);
      if (rafId.current) {
        cancelAnimationFrame(rafId.current);
      }
    };
  }, []);

  const handleItemEdit = useCallback((item: DockItem, rect?: DOMRect) => {
    setEditingItem(item);
    setAddIconAnchor(rect ?? null);
    setIsAddEditModalOpen(true);
  }, []);

  const handleItemAdd = useCallback((rect?: DOMRect | null) => {
    setAddIconAnchor(rect ?? null);
    setEditingItem(null);
    setIsAddEditModalOpen(true);
  }, []);

  const handleOpenSettings = useCallback(() => {
    setSettingsInitialSection('appearance');
    setIsSettingsModalOpen(true);
  }, []);

  const handleSearchEngineClick = useCallback((rect: DOMRect) => {
    setSearchEngineAnchor(rect);
    setIsSearchEngineModalOpen(true);
  }, []);

  const handleModalSave = useCallback((data: Partial<DockItem>) => {
    handleItemSave(data, editingItem);
    setIsAddEditModalOpen(false);
  }, [handleItemSave, editingItem]);

  const handleFolderItemClick = useCallback((item: DockItem) => {
    if (item.url) {
      openSafeUrl(item.url, openInNewTab);
    }
  }, [openInNewTab]);

  const handleFolderItemEdit = useCallback((item: DockItem, rect?: DOMRect) => {
    handleItemEdit(item, rect);
  }, []);

  // 根据 CSS 变量更新 SVG 滤镜的描边颜色
  useEffect(() => {
    const updateStrokeColor = () => {
      const strokeColor = getComputedStyle(document.documentElement)
        .getPropertyValue('--color-sticker-stroke').trim();

      const floodElement = document.querySelector('#text-sticker-stroke feFlood');
      if (floodElement && strokeColor) {
        floodElement.setAttribute('flood-color', strokeColor);
      }
    };

    // 组件挂载时更新
    updateStrokeColor();

    // 当主题变化时更新 (观察 data-theme 属性变化)
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'attributes' && mutation.attributeName === 'data-theme') {
          updateStrokeColor();
        }
      });
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    });

    return () => observer.disconnect();
  }, []);

  return (
    <div className={styles.app}>
      {/* SVG 滤镜定义 - 用于文字贴纸的平滑描边效果 */}
      <svg width="0" height="0" style={{ position: 'absolute', visibility: 'hidden' }}>
        <defs>
          {/* 圆角描边滤镜：使用 feMorphology dilate + 模糊 + 锐化实现圆角效果 */}
          <filter id="text-sticker-stroke" x="-25%" y="-25%" width="150%" height="150%">
            {/* 步骤1: 扩展原始图形轮廓 */}
            <feMorphology in="SourceAlpha" operator="dilate" radius="4.5" result="dilated" />
            {/* 步骤2: 轻微模糊使边缘变圆滑 */}
            <feGaussianBlur in="dilated" stdDeviation="2" result="blurred" />
            {/* 步骤3: 使用 feComponentTransfer 锐化边缘, 将模糊重新变成实心硬边缘 */}
            <feComponentTransfer in="blurred" result="rounded">
              <feFuncA type="discrete" tableValues="0 1" />
            </feComponentTransfer>
            {/* 步骤4: 将圆角轮廓填充为 --color-sticker-stroke，并随主题同步平滑过渡 */}
            <feFlood
              floodColor="white"
              style={{
                floodColor: 'var(--color-sticker-stroke)',
                transition: 'flood-color var(--transition-theme)',
              }}
              result="white"
            />
            <feComposite in="white" in2="rounded" operator="in" result="stroke" />
            {/* 步骤5: 将描边放在原始图形下方 */}
            <feMerge>
              <feMergeNode in="stroke" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
      </svg>
      <Background />
      <ZenShelf onOpenSettings={handleOpenSettings} />
      <DockLayoutContainer
        onSearchEngineClick={handleSearchEngineClick}
        onItemEdit={handleItemEdit}
        onItemAdd={handleItemAdd}
      />
      {/* 左上角触发热点：悬停显示设置按钮 */}
      <div
        ref={settingsAreaRef}
        className={styles.settingsArea}
        data-ui-zone="top-left"
      >
        <Settings
          visible={showSettings || isTouchUI}
          onClick={(e: React.MouseEvent<HTMLElement>) => {
            e.stopPropagation();
            setSettingsInitialSection('appearance');
            setIsSettingsModalOpen(true);
          }}
        />
      </div>
      {/* 右上角触发热点：悬停显示编辑按钮 */}
      <div
        ref={editorAreaRef}
        className={styles.editorArea}
        data-ui-zone="top-right"
      >
        <Editor
          visible={showEditor || isEditMode || isTouchUI}
          isEditMode={isEditMode}
          onClick={() => setIsEditMode(!isEditMode)}
        />
      </div>
      {openFolder && openFolder.type === 'folder' && (
        <Suspense fallback={null}>
          <FolderView
            folder={openFolder}
            isEditMode={isEditMode}
            onItemClick={handleFolderItemClick}
            onItemEdit={handleFolderItemEdit}
            onItemDelete={(item) => handleFolderItemDelete(openFolder.id, item)}
            onClose={() => { setOpenFolderId(null); setFolderAnchor(null); }}
            onItemsReorder={(items) => handleFolderItemsReorder(openFolder.id, items)}
            onItemDragOut={handleDragFromFolder}
            anchorRect={folderAnchor}
            onDragStart={(item) => { setDraggingItem(item); setDraggingFromFolder(true); }}
            onDragEnd={() => { setDraggingItem(null); setDraggingFromFolder(false); }}
            externalDragItem={draggingFromFolder ? null : draggingItem}
            onToggleEditMode={() => setIsEditMode(!isEditMode)}
          />
        </Suspense>
      )}
      {(isAddEditModalOpen || mountedModals.current.addEdit) && (
        <Suspense fallback={null}>
          <AddEditModal
            isOpen={isAddEditModalOpen}
            item={editingItem}
            onClose={() => {
              setIsAddEditModalOpen(false);
            }}
            onSave={handleModalSave}
            anchorRect={addIconAnchor}
            hideHeader
            onBatchImport={() => setIsBatchImportOpen(true)}
          />
        </Suspense>
      )}
      {(isSearchEngineModalOpen || mountedModals.current.searchEngine) && (
        <Suspense fallback={null}>
          <SearchEngineModal
            isOpen={isSearchEngineModalOpen}
            selectedEngine={selectedSearchEngine}
            engines={SEARCH_ENGINES}
            onClose={() => setIsSearchEngineModalOpen(false)}
            onSelect={setSelectedSearchEngine}
            anchorRect={searchEngineAnchor}
          />
        </Suspense>
      )}
      {(isSettingsModalOpen || mountedModals.current.settings) && (
        <Suspense fallback={null}>
          <SettingsModal
            isOpen={isSettingsModalOpen}
            onClose={() => setIsSettingsModalOpen(false)}
            initialSection={settingsInitialSection}
          />
        </Suspense>
      )}

      {(isBatchImportOpen || mountedModals.current.batchImport) && (
        <Suspense fallback={null}>
          <BatchImportView
            isOpen={isBatchImportOpen}
            onClose={() => setIsBatchImportOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
