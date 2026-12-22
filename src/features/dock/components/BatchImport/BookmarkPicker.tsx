import { useEffect, useState } from 'react';
import { BookmarkNode, getBookmarkTree } from '@/features/dock/utils/bookmarks';
import { useLanguage } from '@/shared/context/LanguageContext';
import styles from './BatchImport.module.css';

interface BookmarkPickerProps {
    permission: Promise<boolean> | null;
    onImport: (bookmarks: BookmarkNode[]) => void;
}

function formatBookmarkUrl(rawUrl: string): string {
    return rawUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
}

export function BookmarkPicker({ permission, onImport }: BookmarkPickerProps) {
    const { t } = useLanguage();
    const texts = t.batchImport;
    const [tree, setTree] = useState<BookmarkNode[]>([]);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
    const [loading, setLoading] = useState(!!permission);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!permission) return;
        let cancelled = false;

        const loadBookmarks = async () => {
            try {
                if (!await permission) {
                    if (!cancelled) setError(texts.bookmarkPermissionDenied);
                    return;
                }
                const nodes = await getBookmarkTree();
                if (cancelled) return;
                setTree(nodes);
                setExpandedIds(new Set(nodes.flatMap(node => [node.id, ...(node.children || []).map(child => child.id)])));
            } catch (error) {
                if (!cancelled) setError(String(error));
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        loadBookmarks();
        return () => { cancelled = true; };
    }, [permission, texts.bookmarkPermissionDenied]);

    const bookmarks = tree.flatMap(getBookmarks);
    const selected = bookmarks.filter(bookmark => selectedIds.has(bookmark.id));

    const toggleSelect = (node: BookmarkNode) => {
        const children = getBookmarks(node);
        setSelectedIds(prev => {
            const next = new Set(prev);
            const allSelected = children.every(child => prev.has(child.id));
            for (const child of children) {
                if (allSelected) next.delete(child.id);
                else next.add(child.id);
            }
            return next;
        });
    };

    const toggleExpand = (id: string) => {
        setExpandedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const message = !permission ? texts.bookmarkApiUnavailable
        : loading ? texts.loading
        : error || (bookmarks.length === 0 ? texts.noBookmarks : '');

    return (
        <>
            <div className={styles.bookmarkTree} aria-busy={loading}>
                {message ? (
                    <div className={styles.bookmarkEmpty} role="status">
                        {loading && <span className={styles.spinner} aria-hidden="true" />}
                        <span>{message}</span>
                    </div>
                ) : (
                    tree.map(node => (
                        <BookmarkTreeNode
                            key={node.id}
                            node={node}
                            selectedIds={selectedIds}
                            expandedIds={expandedIds}
                            onToggleSelect={toggleSelect}
                            onToggleExpand={toggleExpand}
                        />
                    ))
                )}
            </div>
            <footer className={styles.bookmarkFooter}>
                <span className={styles.bookmarkSelectedStat} role="status">
                    <span>{texts.selected}</span>
                    <strong className={styles.bookmarkSelectedCount}>{selected.length}</strong>
                </span>
                <button type="button" className={`${styles.bottomButton} ${styles.confirmBtn}`} onClick={() => onImport(selected)} disabled={!selected.length}>
                    {texts.importSelected}
                </button>
            </footer>
        </>
    );
}

interface BookmarkTreeNodeProps {
    node: BookmarkNode;
    selectedIds: Set<string>;
    expandedIds: Set<string>;
    onToggleSelect: (node: BookmarkNode) => void;
    onToggleExpand: (id: string) => void;
}

function BookmarkTreeNode({ node, ...options }: BookmarkTreeNodeProps) {
    const children = node.children;
    if (children && !node.title && !node.url) {
        return <>{children.map(child => <BookmarkTreeNode key={child.id} node={child} {...options} />)}</>;
    }

    const bookmarks = getBookmarks(node);
    const selectedCount = bookmarks.filter(bookmark => options.selectedIds.has(bookmark.id)).length;
    const expanded = options.expandedIds.has(node.id);
    const label = node.title || node.url;
    const isFolder = Boolean(children);

    return (
        <div className={styles.bookmarkNode}>
            <div className={styles.bookmarkItem} data-folder={isFolder || undefined}>
                {children ? (
                    <button
                        type="button"
                        className={styles.bookmarkToggle}
                        aria-label={label}
                        aria-expanded={expanded}
                        onClick={() => options.onToggleExpand(node.id)}
                    >
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                            <path d="M4.25 2.5L7.75 6L4.25 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>
                ) : (
                    <span className={styles.bookmarkIndent} aria-hidden="true" />
                )}
                <label className={styles.bookmarkLabel}>
                    <input
                        type="checkbox"
                        className={styles.bookmarkCheckbox}
                        checked={bookmarks.length > 0 && selectedCount === bookmarks.length}
                        ref={element => {
                            if (element) element.indeterminate = selectedCount > 0 && selectedCount < bookmarks.length;
                        }}
                        disabled={!bookmarks.length}
                        onChange={() => options.onToggleSelect(node)}
                    />
                    <span className={styles.bookmarkNodeIcon} aria-hidden="true">
                        {isFolder ? (
                            <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                                <path d="M2.25 4.25C2.25 3.42 2.92 2.75 3.75 2.75H6.15C6.57 2.75 6.97 2.93 7.25 3.24L8.05 4.13C8.24 4.34 8.51 4.46 8.79 4.46H12.25C13.08 4.46 13.75 5.13 13.75 5.96V11.75C13.75 12.58 13.08 13.25 12.25 13.25H3.75C2.92 13.25 2.25 12.58 2.25 11.75V4.25Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
                            </svg>
                        ) : (
                            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                                <circle cx="8" cy="8" r="5.75" stroke="currentColor" strokeWidth="1.3" />
                                <path d="M2.5 8H13.5M8 2.25C9.55 3.85 10.4 5.85 10.4 8C10.4 10.15 9.55 12.15 8 13.75C6.45 12.15 5.6 10.15 5.6 8C5.6 5.85 6.45 3.85 8 2.25Z" stroke="currentColor" strokeWidth="1.2" />
                            </svg>
                        )}
                    </span>
                    <span className={styles.bookmarkName} title={label}>{label}</span>
                    {node.url && <span className={styles.bookmarkUrl} title={node.url}>{formatBookmarkUrl(node.url)}</span>}
                </label>
            </div>
            {children && expanded && (
                <div className={styles.bookmarkChildren}>
                    {children.map(child => <BookmarkTreeNode key={child.id} node={child} {...options} />)}
                </div>
            )}
        </div>
    );
}

function getBookmarks(node: BookmarkNode): BookmarkNode[] {
    return node.url ? [node] : (node.children || []).flatMap(getBookmarks);
}
