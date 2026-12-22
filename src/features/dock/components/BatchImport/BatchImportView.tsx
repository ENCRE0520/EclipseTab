import React, { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { DockItem } from '@/shared/types';
import { normalizeUrl } from '@/shared/utils/url';
import { useLanguage } from '@/shared/context/LanguageContext';
import { useSpaces } from '@/features/spaces/context/SpacesContext';
import { parseAndValidateImportFile } from '@/features/spaces/utils/spaceExportImport';
import { BookmarkNode, isBookmarkApiAvailable, requestBookmarkPermission } from '@/features/dock/utils/bookmarks';
import { fetchIcon } from '@/features/dock/utils/iconFetcher';
import { BatchImportCard, CardData } from './BatchImportCard';
import { BookmarkPicker } from './BookmarkPicker';
import bookmarkIcon from '@/assets/icons/import.svg';
import backIcon from '@/assets/icons/chevron-left.svg';
import closeIcon from '@/assets/icons/close.svg';
import plusIcon from '@/assets/icons/plus.svg';
import sparklesIcon from '@/assets/icons/star3.svg';
import writeIcon from '@/assets/icons/write.svg';
import styles from './BatchImport.module.css';

interface BatchImportViewProps {
    isOpen: boolean;
    onClose: () => void;
}

interface CardsScrollState {
    canLeft: boolean;
    canRight: boolean;
    isOverflowing: boolean;
    activeIndex: number;
    progress: number;
}

const INITIAL_SCROLL_STATE: CardsScrollState = {
    canLeft: false,
    canRight: false,
    isOverflowing: false,
    activeIndex: 0,
    progress: 0,
};

const AI_PROMPT_EN = `I need you to generate a browser new-tab extension space configuration file. Please strictly follow this JSON format:

{
  "version": "1.0",
  "type": "eclipse-space-export",
  "data": {
    "name": "Space Name",
    "iconType": "text",
    "apps": [
      { "title": "Website Name", "url": "https://full-url", "type": "app" }
    ]
  }
}

Based on the website names I provide, automatically fill in the correct URLs. If I only mention a category (e.g., "design tools"), recommend the most popular websites in that field.

The websites I want to add:
`;

const AI_PROMPT_ZH = `我需要你帮我生成一个浏览器新标签页扩展的空间配置文件。请严格按照以下 JSON 格式输出：

{
  "version": "1.0",
  "type": "eclipse-space-export",
  "data": {
    "name": "空间名称",
    "iconType": "text",
    "apps": [
      { "title": "网站名称", "url": "https://完整网址", "type": "app" }
    ]
  }
}

请根据我提供的网站名称，自动填写正确的网址。如果我只说类别（如"设计工具"），请推荐该领域最常用的网站。

我想要添加的网站：
`;

function createEmptyCard(): CardData {
    return {
        id: crypto.randomUUID(),
        name: '',
        url: '',
        icon: '',
        iconSmall: false,
    };
}

type ImportMode = 'bookmarks' | 'ai' | 'manual';
type ViewPhase = 'chooser' | 'leaving-chooser' | 'panel' | 'leaving-panel';

const methods = [
    { id: 'bookmarks', title: 'fromBookmarks', description: 'fromBookmarksDesc', icon: bookmarkIcon },
    { id: 'ai', title: 'aiGenerate', description: 'aiDescription', icon: sparklesIcon },
    { id: 'manual', title: 'manual', description: 'manualDescription', icon: writeIcon },
] as const;

const prefersReducedMotion = () =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const BatchImportView: React.FC<BatchImportViewProps> = ({ isOpen, onClose }) =>
    isOpen ? <BatchImportDialog onClose={onClose} /> : null;

function BatchImportDialog({ onClose }: Pick<BatchImportViewProps, 'onClose'>) {
    const { t, language } = useLanguage();
    const texts = t.batchImport;
    const { spaces, currentSpace, updateSpaceApps, importSpace, importMultipleSpaces } = useSpaces();
    const [mode, setMode] = useState<ImportMode | null>(null);
    const [phase, setPhase] = useState<ViewPhase>('chooser');
    const [isClosing, setIsClosing] = useState(false);
    const [reviewingBookmarks, setReviewingBookmarks] = useState(false);
    const [cards, setCards] = useState<CardData[]>(() => [createEmptyCard()]);
    const [targetSpaceId, setTargetSpaceId] = useState<string>(() => currentSpace.id);
    const [isSpaceMenuOpen, setIsSpaceMenuOpen] = useState(false);
    const [scrollState, setScrollState] = useState<CardsScrollState>(INITIAL_SCROLL_STATE);
    const [copyResult, setCopyResult] = useState<'copied' | 'failed'>();
    const [isImporting, setIsImporting] = useState(false);
    const [importError, setImportError] = useState('');

    const dialogRef = useRef<HTMLDialogElement>(null);
    const backFaceRef = useRef<HTMLElement>(null);
    const choiceRefs = useRef<Partial<Record<ImportMode, HTMLButtonElement | null>>>({});
    const previousModeRef = useRef<ImportMode>();
    const bookmarkPermissionRef = useRef<Promise<boolean> | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const cardsAreaRef = useRef<HTMLDivElement>(null);
    const spacePickerRef = useRef<HTMLDivElement>(null);
    const prevCardRectsRef = useRef<Map<string, number>>(new Map());
    const flipTimersRef = useRef<Map<HTMLElement, number>>(new Map());
    const shouldScrollCards = useRef(false);
    const transitionTimerRef = useRef<number | null>(null);
    const closeTimerRef = useRef<number | null>(null);

    const isTransitioning = phase === 'leaving-chooser' || phase === 'leaving-panel';
    const panelMode = reviewingBookmarks ? 'manual' : mode;
    const selectedMethod = methods.find(method => method.id === mode);
    const activePanelMethod = methods.find(method => method.id === panelMode);
    const targetSpace = spaces.find(space => space.id === targetSpaceId) || currentSpace;
    const selectedCount = cards.filter(card => card.name.trim()).length;

    // 同步多卡片滚动状态（左右可滚动方向、当前居中卡片索引、进度比例）
    const updateScrollState = useCallback(() => {
        const area = cardsAreaRef.current;
        if (!area) {
            setScrollState(INITIAL_SCROLL_STATE);
            return;
        }
        const maxScroll = Math.max(0, area.scrollWidth - area.clientWidth);
        const isOverflowing = maxScroll > 2;
        const canLeft = area.scrollLeft > 4;
        const canRight = area.scrollLeft < maxScroll - 4;
        const progress = isOverflowing ? Math.min(1, Math.max(0, area.scrollLeft / maxScroll)) : 0;

        let activeIndex = 0;
        const areaRect = area.getBoundingClientRect();
        const centerX = areaRect.left + areaRect.width / 2;
        const cardEls = area.querySelectorAll<HTMLElement>('[data-card-id]');
        let minDistance = Infinity;
        cardEls.forEach((el, idx) => {
            const rect = el.getBoundingClientRect();
            const dist = Math.abs(rect.left + rect.width / 2 - centerX);
            if (dist < minDistance) {
                minDistance = dist;
                activeIndex = idx;
            }
        });

        setScrollState(prev =>
            prev.canLeft === canLeft &&
            prev.canRight === canRight &&
            prev.isOverflowing === isOverflowing &&
            prev.activeIndex === activeIndex &&
            Math.abs(prev.progress - progress) < 0.005
                ? prev
                : { canLeft, canRight, isOverflowing, activeIndex, progress }
        );
    }, []);

    // 在卡片列表变更前记录所有卡片当前的水平位置，供变更后执行 FLIP 平移动效
    const captureCardPositions = useCallback(() => {
        const area = cardsAreaRef.current;
        if (!area || prefersReducedMotion()) return;
        const rects = new Map<string, number>();
        area.querySelectorAll<HTMLElement>('[data-card-id]').forEach(el => {
            const id = el.dataset.cardId;
            if (id) rects.set(id, el.getBoundingClientRect().left);
        });
        prevCardRectsRef.current = rects;
    }, []);

    const clearTransitionTimer = useCallback(() => {
        if (transitionTimerRef.current !== null) {
            window.clearTimeout(transitionTimerRef.current);
            transitionTimerRef.current = null;
        }
    }, []);

    const requestClose = useCallback(() => {
        if (isImporting || isClosing) return;
        setIsSpaceMenuOpen(false);
        clearTransitionTimer();
        if (prefersReducedMotion()) {
            onClose();
            return;
        }
        setIsClosing(true);
        closeTimerRef.current = window.setTimeout(() => {
            closeTimerRef.current = null;
            onClose();
        }, 160);
    }, [isImporting, isClosing, clearTransitionTimer, onClose]);

    useEffect(() => {
        const flipTimers = flipTimersRef.current;
        return () => {
            clearTransitionTimer();
            if (closeTimerRef.current !== null) {
                window.clearTimeout(closeTimerRef.current);
            }
            flipTimers.forEach(timer => window.clearTimeout(timer));
            flipTimers.clear();
        };
    }, [clearTransitionTimer]);

    // 点击空间选择菜单外部时收起菜单
    useEffect(() => {
        if (!isSpaceMenuOpen) return;
        const handlePointerDown = (event: MouseEvent) => {
            if (!spacePickerRef.current?.contains(event.target as Node)) {
                setIsSpaceMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handlePointerDown);
        return () => document.removeEventListener('mousedown', handlePointerDown);
    }, [isSpaceMenuOpen]);

    // 监听多卡片容器滚动、滚轮横向滚动与尺寸变化
    useEffect(() => {
        const area = cardsAreaRef.current;
        if (!area || panelMode !== 'manual') return;

        updateScrollState();

        const handleWheel = (event: WheelEvent) => {
            if (area.scrollWidth <= area.clientWidth) return;
            if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
                event.preventDefault();
                area.scrollLeft += event.deltaY;
            }
        };

        area.addEventListener('scroll', updateScrollState, { passive: true });
        area.addEventListener('wheel', handleWheel, { passive: false });

        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollState) : null;
        observer?.observe(area);

        return () => {
            area.removeEventListener('scroll', updateScrollState);
            area.removeEventListener('wheel', handleWheel);
            observer?.disconnect();
        };
    }, [panelMode, cards.length, updateScrollState]);

    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, []);

    useLayoutEffect(() => {
        if (isTransitioning) return;
        if (phase === 'panel' && mode) {
            backFaceRef.current?.focus({ preventScroll: true });
        } else if (phase === 'chooser' && previousModeRef.current) {
            choiceRefs.current[previousModeRef.current]?.focus({ preventScroll: true });
        }
    }, [phase, isTransitioning, mode, panelMode]);

    // 新增或删除卡片后，为其余发生位移的卡片执行 FLIP GPU 平移动效
    useLayoutEffect(() => {
        const area = cardsAreaRef.current;
        const prevRects = prevCardRectsRef.current;
        if (!area || panelMode !== 'manual' || prevRects.size === 0 || prefersReducedMotion()) {
            prevCardRectsRef.current = new Map();
            return;
        }

        const moving: { el: HTMLElement; deltaX: number }[] = [];
        area.querySelectorAll<HTMLElement>('[data-card-id]').forEach(el => {
            const id = el.dataset.cardId;
            if (!id || !prevRects.has(id)) return;
            const prevLeft = prevRects.get(id)!;
            const nextLeft = el.getBoundingClientRect().left;
            const deltaX = prevLeft - nextLeft;
            if (Math.abs(deltaX) > 0.5) {
                moving.push({ el, deltaX });
            }
        });
        prevCardRectsRef.current = new Map();

        if (moving.length === 0) return;

        // First -> Invert: 先瞬移回旧位置
        for (const { el, deltaX } of moving) {
            const existingTimer = flipTimersRef.current.get(el);
            if (existingTimer !== undefined) {
                window.clearTimeout(existingTimer);
                flipTimersRef.current.delete(el);
            }
            el.style.transition = 'none';
            el.style.transform = `translate3d(${deltaX}px, 0, 0)`;
        }

        // 强制触发一次回流，使浏览器确认初始偏移状态
        void area.offsetWidth;

        // Play: 平滑过渡到目标位置（与设置弹窗同款缓出曲线）
        requestAnimationFrame(() => {
            for (const { el } of moving) {
                el.style.transition = 'transform 300ms cubic-bezier(0.23, 1, 0.32, 1)';
                el.style.transform = 'translate3d(0, 0, 0)';
                const timer = window.setTimeout(() => {
                    el.style.transition = '';
                    el.style.transform = '';
                    flipTimersRef.current.delete(el);
                }, 320);
                flipTimersRef.current.set(el, timer);
            }
        });
    }, [cards, panelMode]);

    useEffect(() => {
        if (!shouldScrollCards.current || !cardsAreaRef.current || panelMode !== 'manual') return;
        shouldScrollCards.current = false;
        const area = cardsAreaRef.current;
        if (area.scrollWidth > area.clientWidth) {
            area.scrollTo({ left: area.scrollWidth, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        }
        updateScrollState();
    }, [cards.length, panelMode, updateScrollState]);

    useEffect(() => {
        if (copyResult !== 'copied') return;
        const timer = window.setTimeout(() => setCopyResult(undefined), 2000);
        return () => window.clearTimeout(timer);
    }, [copyResult]);

    const scrollCardsBy = (direction: -1 | 1) => {
        const area = cardsAreaRef.current;
        if (!area) return;
        area.scrollBy({
            left: direction * 312,
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        });
    };

    const scrollToCard = (index: number) => {
        const area = cardsAreaRef.current;
        if (!area) return;
        const target = area.querySelectorAll<HTMLElement>('[data-card-id]')[index];
        target?.scrollIntoView({
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
            inline: 'center',
            block: 'nearest',
        });
    };

    const openMethod = (next: ImportMode) => {
        if (mode || isTransitioning || isClosing) return;
        previousModeRef.current = next;
        if (next === 'bookmarks') {
            bookmarkPermissionRef.current = isBookmarkApiAvailable() ? requestBookmarkPermission() : null;
        }
        if (prefersReducedMotion()) {
            setMode(next);
            setPhase('panel');
            return;
        }
        setPhase('leaving-chooser');
        clearTransitionTimer();
        transitionTimerRef.current = window.setTimeout(() => {
            transitionTimerRef.current = null;
            setMode(next);
            setPhase('panel');
        }, 130);
    };

    const goBack = () => {
        if (!mode || isTransitioning || isImporting || isClosing) return;
        setIsSpaceMenuOpen(false);
        setCopyResult(undefined);
        setImportError('');
        if (prefersReducedMotion()) {
            setMode(null);
            setReviewingBookmarks(false);
            setPhase('chooser');
            return;
        }
        setPhase('leaving-panel');
        clearTransitionTimer();
        transitionTimerRef.current = window.setTimeout(() => {
            transitionTimerRef.current = null;
            setMode(null);
            setReviewingBookmarks(false);
            setPhase('chooser');
        }, 150);
    };

    const handleCardChange = useCallback((id: string, data: Partial<CardData>) => {
        setCards(prev => prev.map(card => card.id === id ? { ...card, ...data } : card));
    }, []);

    const handleCardRemove = useCallback((id: string) => {
        captureCardPositions();
        setCards(prev => prev.length > 1 ? prev.filter(card => card.id !== id) : prev);
    }, [captureCardPositions]);

    const handleAddCard = () => {
        captureCardPositions();
        shouldScrollCards.current = true;
        setCards(prev => [...prev, createEmptyCard()]);
    };

    const handleConfirm = () => {
        const validCards = cards.filter(card => card.name.trim());
        if (validCards.length === 0 || isTransitioning || isClosing) return;
        const destinationSpaceId = targetSpace.id;
        const newItems: DockItem[] = validCards.map(card => ({
            id: crypto.randomUUID(),
            name: card.name.trim(),
            url: normalizeUrl(card.url),
            icon: card.icon || undefined,
            iconSmall: card.iconSmall || undefined,
            type: 'app',
        }));
        updateSpaceApps(destinationSpaceId, prev => [...prev, ...newItems]);
        for (const item of newItems) {
            if (item.icon || !item.url) continue;
            fetchIcon(item.url).then(result => {
                updateSpaceApps(destinationSpaceId, prev => prev.map(current =>
                    current.id === item.id && current.url === item.url && !current.icon
                        ? { ...current, icon: result.url, iconSmall: result.iconSmall }
                        : current
                ));
            }).catch(() => {});
        }
        requestClose();
    };

    const handleBookmarkImport = (bookmarks: BookmarkNode[]) => {
        const newCards = bookmarks.flatMap(bookmark => {
            if (!bookmark.url) return [];
            const url = bookmark.url;
            let name = bookmark.title;
            if (!name.trim()) {
                try {
                    name = new URL(url).hostname || url;
                } catch {
                    name = url;
                }
            }
            return [{ ...createEmptyCard(), name, url }];
        });
        if (newCards.length === 0) return;
        setCards(prev => {
            const first = prev[0];
            return prev.length === 1 && !first.name && !first.url && !first.icon
                ? newCards
                : [...prev, ...newCards];
        });
        setReviewingBookmarks(true);

        for (const card of newCards) {
            fetchIcon(normalizeUrl(card.url)).then(result => {
                setCards(prev => prev.map(current =>
                    current.id === card.id && current.url === card.url && !current.icon
                        ? { ...current, icon: result.url, iconSmall: !!result.iconSmall }
                        : current
                ));
            }).catch(() => {});
        }
    };

    const handleCopyPrompt = async () => {
        const prompt = language === 'zh' ? AI_PROMPT_ZH : AI_PROMPT_EN;
        try {
            await navigator.clipboard.writeText(prompt);
            setCopyResult('copied');
        } catch {
            // 兼容模式的输入框需放在当前模态区域内，才能获得焦点。
            const area = document.createElement('textarea');
            area.value = prompt;
            area.className = styles.copyFallback;
            const active = document.activeElement;
            backFaceRef.current?.appendChild(area);
            area.select();
            try {
                setCopyResult(document.execCommand('copy') ? 'copied' : 'failed');
            } catch {
                setCopyResult('failed');
            } finally {
                area.remove();
                if (active instanceof HTMLElement) active.focus({ preventScroll: true });
            }
        }
    };

    const handleImportJsonFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file || isImporting) return;
        setIsImporting(true);
        setImportError('');
        try {
            const result = await parseAndValidateImportFile(file);
            if (cards.some(card => card.name || card.url || card.icon) && !window.confirm(texts.discardDrafts)) return;
            if (result.type === 'single') {
                await importSpace(result.data);
            } else {
                await importMultipleSpaces(result.data);
            }
            requestClose();
        } catch (error) {
            setImportError(t.space.importFailed + String(error));
        } finally {
            setIsImporting(false);
        }
    };

    const handleStageBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
        if (event.target !== event.currentTarget || isTransitioning || isImporting || isClosing) return;
        if (isSpaceMenuOpen) {
            setIsSpaceMenuOpen(false);
            return;
        }
        if (mode) goBack();
        else requestClose();
    };

    const panelTitle = panelMode === 'manual' ? texts.manual : selectedMethod && texts[selectedMethod.title];

    return ReactDOM.createPortal(
        <dialog
            ref={dialogRef}
            className={styles.overlay}
            data-closing={isClosing || undefined}
            aria-label={texts.title}
            onCancel={event => {
                event.preventDefault();
                if (isImporting || isClosing) return;
                if (isSpaceMenuOpen) {
                    setIsSpaceMenuOpen(false);
                    return;
                }
                if (mode) goBack();
                else requestClose();
            }}
        >
            <div className={styles.stage} onClick={handleStageBackdropClick}>
                {!mode && (
                    <div
                        className={styles.chooser}
                        data-leaving={phase === 'leaving-chooser' || undefined}
                    >
                        {methods.map(method => (
                            <button
                                key={method.id}
                                ref={element => { choiceRefs.current[method.id] = element; }}
                                type="button"
                                className={styles.choice}
                                disabled={isTransitioning || isClosing}
                                onClick={() => openMethod(method.id)}
                            >
                                <span className={styles.choiceBody}>
                                    <span className={styles.choiceIcon} aria-hidden="true">
                                        <span className={styles.glyph} style={{ maskImage: `url(${method.icon})` }} />
                                    </span>
                                    <strong className={styles.choiceTitle}>{texts[method.title]}</strong>
                                    <span className={styles.choiceDesc}>{texts[method.description]}</span>
                                </span>
                            </button>
                        ))}
                    </div>
                )}

                {selectedMethod && (
                    <div
                        className={styles.center}
                        data-manual={panelMode === 'manual' || undefined}
                        onClick={handleStageBackdropClick}
                    >
                        <section
                            key={panelMode ?? 'panel'}
                            ref={backFaceRef}
                            className={styles.panel}
                            data-mode={panelMode ?? undefined}
                            data-manual={panelMode === 'manual' || undefined}
                            data-leaving={phase === 'leaving-panel' || undefined}
                            tabIndex={-1}
                            aria-labelledby={panelMode === 'manual' ? undefined : 'batch-panel-title'}
                            aria-label={panelMode === 'manual' ? panelTitle : undefined}
                        >
                            {panelMode === 'manual' ? (
                                <>
                                    <div className={styles.cardsViewport}>
                                        <button
                                            type="button"
                                            className={`${styles.scrollNavBtn} ${styles.scrollNavLeft}`}
                                            data-visible={scrollState.canLeft}
                                            tabIndex={scrollState.canLeft ? 0 : -1}
                                            aria-hidden={!scrollState.canLeft}
                                            onClick={() => scrollCardsBy(-1)}
                                            aria-label={texts.back}
                                        >
                                            <span className={styles.scrollNavBtnInner}>
                                                <span className={styles.glyph} style={{ maskImage: `url(${backIcon})` }} aria-hidden="true" />
                                            </span>
                                        </button>

                                        <div
                                            ref={cardsAreaRef}
                                            className={styles.cardsArea}
                                            data-fade-left={scrollState.canLeft || undefined}
                                            data-fade-right={scrollState.canRight || undefined}
                                        >
                                            {cards.map((card, index) => (
                                                <BatchImportCard
                                                    key={card.id}
                                                    data={card}
                                                    index={index}
                                                    canRemove={cards.length > 1}
                                                    onChange={handleCardChange}
                                                    onRemove={handleCardRemove}
                                                />
                                            ))}
                                        </div>

                                        <button
                                            type="button"
                                            className={`${styles.scrollNavBtn} ${styles.scrollNavRight}`}
                                            data-visible={scrollState.canRight}
                                            tabIndex={scrollState.canRight ? 0 : -1}
                                            aria-hidden={!scrollState.canRight}
                                            onClick={() => scrollCardsBy(1)}
                                            aria-label="Next"
                                        >
                                            <span className={styles.scrollNavBtnInner}>
                                                <span className={`${styles.glyph} ${styles.glyphFlip}`} style={{ maskImage: `url(${backIcon})` }} aria-hidden="true" />
                                            </span>
                                        </button>
                                    </div>

                                    {scrollState.isOverflowing && (
                                        <div className={styles.cardIndicatorBar}>
                                            {cards.length <= 12 ? (
                                                <div className={styles.cardDots} role="tablist" aria-label="Cards">
                                                    {cards.map((card, index) => (
                                                        <button
                                                            key={card.id}
                                                            type="button"
                                                            className={styles.cardDot}
                                                            data-active={index === scrollState.activeIndex || undefined}
                                                            onClick={() => scrollToCard(index)}
                                                            aria-label={`#${index + 1}`}
                                                        />
                                                    ))}
                                                </div>
                                            ) : (
                                                <div className={styles.cardMiniProgress}>
                                                    <div className={styles.cardMiniTrack}>
                                                        <span
                                                            className={styles.cardMiniThumb}
                                                            style={{ transform: `translateX(${scrollState.progress * 200}%)` }}
                                                        />
                                                    </div>
                                                    <span className={styles.cardMiniCount}>
                                                        {scrollState.activeIndex + 1} / {cards.length}
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    <footer className={styles.bottomBar}>
                                        <button
                                            type="button"
                                            className={styles.barIconBtn}
                                            onClick={goBack}
                                            disabled={isTransitioning || isImporting || isClosing}
                                            aria-label={texts.back}
                                            title={texts.back}
                                        >
                                            <span className={styles.glyph} style={{ maskImage: `url(${backIcon})` }} aria-hidden="true" />
                                        </button>

                                        <span className={styles.bottomBarDivider} aria-hidden="true" />

                                        <button
                                            type="button"
                                            className={styles.barIconBtn}
                                            onClick={handleAddCard}
                                            aria-label={texts.addCard}
                                            title={texts.addCard}
                                        >
                                            <span className={styles.glyph} style={{ maskImage: `url(${plusIcon})` }} aria-hidden="true" />
                                        </button>

                                        <div ref={spacePickerRef} className={styles.spacePicker}>
                                            <button
                                                type="button"
                                                className={styles.spacePickerBtn}
                                                data-open={isSpaceMenuOpen || undefined}
                                                aria-haspopup="listbox"
                                                aria-expanded={isSpaceMenuOpen}
                                                onClick={() => setIsSpaceMenuOpen(prev => !prev)}
                                            >
                                                <span className={styles.destinationLabel}>{texts.addTo}</span>
                                                <strong className={styles.destinationName}>{targetSpace.name}</strong>
                                                <svg className={styles.spaceChevron} width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                                                    <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                                </svg>
                                            </button>

                                            {isSpaceMenuOpen && (
                                                <div className={styles.spaceMenu} role="listbox" aria-label={texts.addTo}>
                                                    <div className={styles.spaceMenuInner}>
                                                        {spaces.map(space => {
                                                            const isSelected = space.id === targetSpace.id;
                                                            return (
                                                                <button
                                                                    key={space.id}
                                                                    type="button"
                                                                    role="option"
                                                                    aria-selected={isSelected}
                                                                    className={styles.spaceOption}
                                                                    data-selected={isSelected || undefined}
                                                                    onClick={() => {
                                                                        setTargetSpaceId(space.id);
                                                                        setIsSpaceMenuOpen(false);
                                                                    }}
                                                                >
                                                                    <span className={styles.spaceOptionName}>{space.name}</span>
                                                                    {isSelected && (
                                                                        <svg className={styles.spaceOptionCheck} width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                                                            <path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                                                                        </svg>
                                                                    )}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        <button
                                            type="button"
                                            className={`${styles.bottomButton} ${styles.confirmBtn}`}
                                            onClick={handleConfirm}
                                            disabled={!selectedCount}
                                        >
                                            <span>{texts.addAll}</span>
                                            <span className={styles.countText}>({selectedCount})</span>
                                        </button>

                                        <span className={styles.bottomBarDivider} aria-hidden="true" />

                                        <button
                                            type="button"
                                            className={styles.barIconBtn}
                                            onClick={requestClose}
                                            disabled={isImporting || isClosing}
                                            aria-label={texts.close}
                                            title={texts.close}
                                        >
                                            <span className={styles.glyph} style={{ maskImage: `url(${closeIcon})` }} aria-hidden="true" />
                                        </button>
                                    </footer>
                                </>
                            ) : (
                                <div className={styles.panelSurface}>
                                    <div className={styles.panelHeader}>
                                        <button
                                            type="button"
                                            className={styles.panelActionBtn}
                                            onClick={goBack}
                                            disabled={isTransitioning || isImporting || isClosing}
                                            aria-label={texts.back}
                                            title={texts.back}
                                        >
                                            <span className={styles.glyph} style={{ maskImage: `url(${backIcon})` }} aria-hidden="true" />
                                        </button>
                                        <div className={styles.panelHeaderTitle}>
                                            {activePanelMethod && (
                                                <span className={styles.panelIcon} aria-hidden="true">
                                                    <span className={styles.glyph} style={{ maskImage: `url(${activePanelMethod.icon})` }} />
                                                </span>
                                            )}
                                            <h2 id="batch-panel-title" className={styles.panelTitle}>{panelTitle}</h2>
                                        </div>
                                        <button
                                            type="button"
                                            className={styles.panelActionBtn}
                                            onClick={requestClose}
                                            disabled={isImporting || isClosing}
                                            aria-label={texts.close}
                                            title={texts.close}
                                        >
                                            <span className={styles.glyph} style={{ maskImage: `url(${closeIcon})` }} aria-hidden="true" />
                                        </button>
                                    </div>

                                    {panelMode === 'bookmarks' && (
                                        <BookmarkPicker permission={bookmarkPermissionRef.current} onImport={handleBookmarkImport} />
                                    )}

                                    {panelMode === 'ai' && (
                                        <div className={styles.aiCardContent}>
                                            <p className={styles.aiLead}>{texts.aiDescription}</p>
                                            <ol className={styles.aiSteps}>
                                                <li className={styles.aiStepItem}>
                                                    <span className={styles.aiStepNum} aria-hidden="true">1</span>
                                                    <span>{texts.aiStep1}</span>
                                                </li>
                                                <li className={styles.aiStepItem}>
                                                    <span className={styles.aiStepNum} aria-hidden="true">2</span>
                                                    <span>{texts.aiStep2}</span>
                                                </li>
                                                <li className={styles.aiStepItem}>
                                                    <span className={styles.aiStepNum} aria-hidden="true">3</span>
                                                    <span>{texts.aiStep3}</span>
                                                </li>
                                            </ol>
                                            <div className={styles.aiButtons}>
                                                <button
                                                    type="button"
                                                    className={`${styles.aiBtn} ${copyResult === 'copied' ? styles.aiBtnSuccess : ''}`}
                                                    onClick={handleCopyPrompt}
                                                    disabled={isImporting}
                                                >
                                                    {copyResult === 'copied' ? (
                                                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                                            <path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                                                        </svg>
                                                    ) : (
                                                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                                            <rect x="5.5" y="5.5" width="8" height="8" rx="1.75" stroke="currentColor" strokeWidth="1.4" />
                                                            <path d="M10.5 5.5V4.25C10.5 3.28 9.72 2.5 8.75 2.5H4.25C3.28 2.5 2.5 3.28 2.5 4.25V8.75C2.5 9.72 3.28 10.5 4.25 10.5H5.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                                                        </svg>
                                                    )}
                                                    <span>{copyResult === 'copied' ? texts.copied : texts.copyPrompt}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`${styles.aiBtn} ${styles.confirmBtn}`}
                                                    onClick={() => fileInputRef.current?.click()}
                                                    disabled={isImporting}
                                                >
                                                    {isImporting ? (
                                                        <span className={styles.spinner} aria-hidden="true" />
                                                    ) : (
                                                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                                            <path d="M8 10.5V3M8 3L5 6M8 3L11 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                                                            <path d="M3 10.5V11.75C3 12.44 3.56 13 4.25 13H11.75C12.44 13 13 12.44 13 11.75V10.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                                                        </svg>
                                                    )}
                                                    <span>{isImporting ? texts.loading : texts.importJson}</span>
                                                </button>
                                            </div>
                                            <input ref={fileInputRef} type="file" accept=".json,application/json" onChange={handleImportJsonFile} hidden />
                                            {copyResult === 'failed' && <p className={styles.alertBanner} role="alert">{texts.copyFailed}</p>}
                                            {importError && <p className={styles.alertBanner} role="alert">{importError}</p>}
                                        </div>
                                    )}
                                </div>
                            )}
                        </section>
                    </div>
                )}
            </div>
        </dialog>,
        document.body
    );
}
