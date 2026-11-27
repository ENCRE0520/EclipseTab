import { useEffect, useState } from 'react';
import { BookmarkNode, getBookmarkTree } from '@/features/dock/utils/bookmarks';
import { useLanguage } from '@/shared/context/LanguageContext';
import styles from './BatchImport.module.css';

interface BookmarkPickerProps {
    permission: Promise<boolean> | null;
    onImport: (bookmarks: BookmarkNode[]) => void;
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
                    <div className={styles.bookmarkEmpty} role="status">{message}</div>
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
                <span role="status">{texts.selected} ({selected.length})</span>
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

    return (
        <div>
            <div className={styles.bookmarkItem}>
                {children && (
                    <button
                        type="button"
                        className={styles.bookmarkToggle}
                        aria-label={label}
                        aria-expanded={expanded}
                        onClick={() => options.onToggleExpand(node.id)}
                    >
                        <svg width="14" height="14" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                            <path d="M4.5 2.5L8 6L4.5 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>
                )}
                <label className={styles.bookmarkLabel}>
                    <input
                        type="checkbox"
                        checked={bookmarks.length > 0 && selectedCount === bookmarks.length}
                        ref={element => {
                            if (element) element.indeterminate = selectedCount > 0 && selectedCount < bookmarks.length;
                        }}
                        disabled={!bookmarks.length}
                        onChange={() => options.onToggleSelect(node)}
                    />
                    <span className={styles.bookmarkName} title={label}>{label}</span>
                    {node.url && <span className={styles.bookmarkUrl} title={node.url}>{node.url}</span>}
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
