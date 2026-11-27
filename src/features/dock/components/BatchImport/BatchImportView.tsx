import React, { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { DockItem } from '@/shared/types';
import { normalizeUrl } from '@/shared/utils/url';
import { useLanguage } from '@/shared/context/LanguageContext';
import { useDockData } from '@/features/dock/context/DockContext';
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

const methods = [
    { id: 'bookmarks', title: 'fromBookmarks', description: 'fromBookmarksDesc', icon: bookmarkIcon },
    { id: 'ai', title: 'aiGenerate', description: 'aiDescription', icon: sparklesIcon },
    { id: 'manual', title: 'manual', description: 'manualDescription', icon: writeIcon },
] as const;

export const BatchImportView: React.FC<BatchImportViewProps> = ({ isOpen, onClose }) =>
    isOpen ? <BatchImportDialog onClose={onClose} /> : null;

function BatchImportDialog({ onClose }: Pick<BatchImportViewProps, 'onClose'>) {
    const { t, language } = useLanguage();
    const texts = t.batchImport;
    const { setDockItems } = useDockData();
    const { currentSpace, importSpace, importMultipleSpaces } = useSpaces();
    const [mode, setMode] = useState<ImportMode | null>(null);
    const [flip, setFlip] = useState<'open' | 'back' | null>(null);
    const [reviewingBookmarks, setReviewingBookmarks] = useState(false);
    const [cards, setCards] = useState<CardData[]>(() => [createEmptyCard()]);
    const [copyResult, setCopyResult] = useState<'copied' | 'failed'>();
    const [isImporting, setIsImporting] = useState(false);
    const [importError, setImportError] = useState('');
    const dialogRef = useRef<HTMLDialogElement>(null);
    const sheetRef = useRef<HTMLDivElement>(null);
    const frontContentRef = useRef<HTMLDivElement>(null);
    const backFaceRef = useRef<HTMLElement>(null);
    const choiceRefs = useRef<Partial<Record<ImportMode, HTMLButtonElement | null>>>({});
    const previousModeRef = useRef<ImportMode>();
    const bookmarkPermissionRef = useRef<Promise<boolean> | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const cardsAreaRef = useRef<HTMLDivElement>(null);
    const shouldScrollCards = useRef(false);

    const panelMode = reviewingBookmarks ? 'manual' : mode;
    const selectedMethod = methods.find(method => method.id === mode);
    const selectedCount = cards.filter(card => card.name.trim()).length;

    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, []);

    useLayoutEffect(() => {
        if (!mode || !flip) return;
        const finish = () => {
            if (flip === 'back') {
                setMode(null);
                setReviewingBookmarks(false);
            }
            setFlip(null);
        };
        const choice = choiceRefs.current[mode];
        const sheet = sheetRef.current;
        const front = frontContentRef.current;
        if (!choice || !sheet || !front || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            finish();
            return;
        }

        const origin = choice.getBoundingClientRect();
        const destination = sheet.getBoundingClientRect();
        const x = origin.left + origin.width / 2 - destination.left - destination.width / 2;
        const y = origin.top + origin.height / 2 - destination.top - destination.height / 2;
        const scaleX = origin.width / destination.width;
        const scaleY = origin.height / destination.height;

        // 让正面的内容在翻转起点与原入口卡片的尺寸一致。
        front.style.width = `${origin.width}px`;
        front.style.height = `${origin.height}px`;
        front.style.transform = `translate(-50%, -50%) scale(${1 / scaleX}, ${1 / scaleY})`;

        const animation = sheet.animate([
            { transform: `translate(${x}px, ${y}px) scale(${scaleX}, ${scaleY}) perspective(1200px) rotateY(0deg)` },
            { transform: 'translate(0px, 0px) scale(1, 1) perspective(1200px) rotateY(180deg)' },
        ], {
            duration: flip === 'open' ? 400 : 300,
            direction: flip === 'open' ? 'normal' : 'reverse',
            easing: 'cubic-bezier(0.22, 0.68, 0.22, 1)',
            fill: 'both',
        });
        sheet.inert = true;
        animation.onfinish = finish;
        return () => {
            animation.onfinish = null;
            animation.cancel();
            sheet.inert = false;
        };
    }, [mode, flip]);

    useLayoutEffect(() => {
        if (flip) return;
        if (mode) {
            backFaceRef.current?.focus({ preventScroll: true });
        } else if (previousModeRef.current) {
            choiceRefs.current[previousModeRef.current]?.focus({ preventScroll: true });
        }
    }, [flip, mode, panelMode]);

    useEffect(() => {
        if (!shouldScrollCards.current || !cardsAreaRef.current || panelMode !== 'manual') return;
        shouldScrollCards.current = false;
        const area = cardsAreaRef.current;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        area.scrollTo({ left: area.scrollWidth, behavior: reducedMotion ? 'auto' : 'smooth' });
    }, [cards.length, panelMode]);

    useEffect(() => {
        if (copyResult !== 'copied') return;
        const timer = window.setTimeout(() => setCopyResult(undefined), 2000);
        return () => window.clearTimeout(timer);
    }, [copyResult]);

    const openMethod = (next: ImportMode) => {
        if (mode || flip) return;
        previousModeRef.current = next;
        if (next === 'bookmarks') {
            bookmarkPermissionRef.current = isBookmarkApiAvailable() ? requestBookmarkPermission() : null;
        }
        setMode(next);
        setFlip('open');
    };

    const goBack = () => {
        if (flip || isImporting) return;
        setCopyResult(undefined);
        setImportError('');
        setFlip('back');
    };

    const handleCardChange = useCallback((id: string, data: Partial<CardData>) => {
        setCards(prev => prev.map(card => card.id === id ? { ...card, ...data } : card));
    }, []);

    const handleCardRemove = useCallback((id: string) => {
        setCards(prev => prev.length > 1 ? prev.filter(card => card.id !== id) : prev);
    }, []);

    const handleAddCard = () => {
        shouldScrollCards.current = true;
        setCards(prev => [...prev, createEmptyCard()]);
    };

    const handleConfirm = () => {
        const validCards = cards.filter(card => card.name.trim());
        if (validCards.length === 0 || flip) return;
        const newItems: DockItem[] = validCards.map(card => ({
            id: crypto.randomUUID(),
            name: card.name.trim(),
            url: normalizeUrl(card.url),
            icon: card.icon || undefined,
            iconSmall: card.iconSmall || undefined,
            type: 'app',
        }));
        setDockItems(prev => [...prev, ...newItems]);
        for (const item of newItems) {
            if (item.icon || !item.url) continue;
            fetchIcon(item.url).then(result => {
                setDockItems(prev => prev.map(current =>
                    current.id === item.id && current.url === item.url && !current.icon
                        ? { ...current, icon: result.url, iconSmall: result.iconSmall }
                        : current
                ));
            }).catch(() => {});
        }
        onClose();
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
            onClose();
        } catch (error) {
            setImportError(t.space.importFailed + String(error));
        } finally {
            setIsImporting(false);
        }
    };

    const panelTitle = panelMode === 'manual' ? texts.manual : selectedMethod && texts[selectedMethod.title];

    return ReactDOM.createPortal(
        <dialog
            ref={dialogRef}
            className={styles.overlay}
            aria-labelledby="batch-import-title"
            onCancel={event => {
                event.preventDefault();
                if (isImporting) return;
                if (mode) goBack();
                else onClose();
            }}
        >
            <header className={styles.viewHeader}>
                {mode && (
                    <button type="button" className={styles.headerButton} onClick={goBack} disabled={!!flip || isImporting} aria-label={texts.back}>
                        <span className={styles.glyph} style={{ maskImage: `url(${backIcon})` }} aria-hidden="true" />
                    </button>
                )}
                <h1 id="batch-import-title">{texts.title}</h1>
                <button type="button" className={styles.headerButton} onClick={onClose} disabled={isImporting} aria-label={texts.close}>
                    <span className={styles.glyph} style={{ maskImage: `url(${closeIcon})` }} aria-hidden="true" />
                </button>
            </header>

            <div className={styles.stage}>
                <div className={styles.chooser} data-hidden={!!mode && flip !== 'back'} aria-hidden={!!mode}>
                    {methods.map(method => (
                        <button
                            key={method.id}
                            ref={element => { choiceRefs.current[method.id] = element; }}
                            type="button"
                            className={styles.choice}
                            data-selected={mode === method.id}
                            disabled={!!mode}
                            onClick={() => openMethod(method.id)}
                        >
                            <span className={styles.choiceBody}>
                                <span className={styles.choiceIcon} aria-hidden="true">
                                    <span className={styles.glyph} style={{ maskImage: `url(${method.icon})` }} />
                                </span>
                                <strong>{texts[method.title]}</strong>
                                <span>{texts[method.description]}</span>
                            </span>
                        </button>
                    ))}
                </div>

                {selectedMethod && (
                    <div className={styles.center}>
                        <div ref={sheetRef} className={styles.sheet} data-flipping={!!flip} data-manual={panelMode === 'manual'}>
                            {flip && (
                                <div className={styles.frontFace} aria-hidden="true">
                                    <div ref={frontContentRef} className={styles.choiceBody}>
                                        <span className={styles.choiceIcon}>
                                            <span className={styles.glyph} style={{ maskImage: `url(${selectedMethod.icon})` }} />
                                        </span>
                                        <strong>{texts[selectedMethod.title]}</strong>
                                        <span>{texts[selectedMethod.description]}</span>
                                    </div>
                                </div>
                            )}

                            <section ref={backFaceRef} className={styles.backFace} tabIndex={-1} aria-labelledby="batch-panel-title">
                                <h2 id="batch-panel-title" className={styles.panelTitle}>{panelTitle}</h2>

                                {panelMode === 'bookmarks' && (
                                    <BookmarkPicker permission={bookmarkPermissionRef.current} onImport={handleBookmarkImport} />
                                )}

                                {panelMode === 'ai' && (
                                    <div className={styles.aiCardContent}>
                                        <p>{texts.aiDescription}</p>
                                        <ol className={styles.aiSteps}>
                                            <li>{texts.aiStep1}</li>
                                            <li>{texts.aiStep2}</li>
                                            <li>{texts.aiStep3}</li>
                                        </ol>
                                        <div className={styles.aiButtons}>
                                            <button type="button" className={styles.aiBtn} onClick={handleCopyPrompt} disabled={isImporting}>
                                                {copyResult === 'copied' ? texts.copied : texts.copyPrompt}
                                            </button>
                                            <button type="button" className={`${styles.aiBtn} ${styles.confirmBtn}`} onClick={() => fileInputRef.current?.click()} disabled={isImporting}>
                                                {isImporting ? texts.loading : texts.importJson}
                                            </button>
                                        </div>
                                        <input ref={fileInputRef} type="file" accept=".json,application/json" onChange={handleImportJsonFile} hidden />
                                        {copyResult === 'failed' && <p role="alert">{texts.copyFailed}</p>}
                                        {importError && <p role="alert">{importError}</p>}
                                    </div>
                                )}

                                {panelMode === 'manual' && (
                                    <>
                                        <div className={styles.manualRow}>
                                            <div ref={cardsAreaRef} className={styles.cardsArea}>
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
                                            <button type="button" className={styles.addCardButton} onClick={handleAddCard} aria-label={texts.addCard} title={texts.addCard}>
                                                <span className={styles.glyph} style={{ maskImage: `url(${plusIcon})` }} aria-hidden="true" />
                                            </button>
                                        </div>
                                        <footer className={styles.bottomBar}>
                                            <span className={styles.destination}>{texts.addTo} <strong>{currentSpace.name}</strong></span>
                                            <button type="button" className={`${styles.bottomButton} ${styles.confirmBtn}`} onClick={handleConfirm} disabled={!selectedCount}>
                                                {texts.addAll} ({selectedCount})
                                            </button>
                                        </footer>
                                    </>
                                )}
                            </section>
                        </div>
                    </div>
                )}
            </div>
        </dialog>,
        document.body
    );
}
