import React, { useState, useRef, useEffect } from 'react';
import { SearchEngine } from '@/shared/types';
import { storage } from '@/shared/utils/storage';
import { openSafeUrl } from '@/shared/utils/url';
import styles from './Searcher.module.css';
import { useSearchSuggestions } from '@/features/search/hooks/useSearchSuggestions';
import { useLanguage } from '@/shared/context/LanguageContext';
import { SuggestionsList } from './SuggestionsList';

interface SearcherProps {
  searchEngine: SearchEngine;
  onSearch: (query: string) => void;
  onSearchEngineClick: (anchorRect: DOMRect) => void;
  onCycleSearchEngine?: (direction: 1 | -1) => void;
  openInNewTab?: boolean;
  containerStyle?: React.CSSProperties;
}

export const Searcher: React.FC<SearcherProps> = ({
  searchEngine,
  onSearch,
  onSearchEngineClick,
  onCycleSearchEngine,
  openInNewTab = true,
  containerStyle,
}) => {
  const [query, setQuery] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [showTabHint, setShowTabHint] = useState(() => !storage.getSearchTabHintDismissed());
  const inputRef = useRef<HTMLInputElement>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    };
  }, []);

  const { suggestions } = useSearchSuggestions(query);

  // 动画状态管理
  const showSuggestions = isFocused && suggestions.length > 0;
  const [shouldRender, setShouldRender] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    if (showSuggestions) {
      setShouldRender(true);
      setIsExiting(false);
    } else if (shouldRender) {
      setIsExiting(true);
      const timer = setTimeout(() => {
        setShouldRender(false);
        setIsExiting(false);
      }, 300); // 匹配 CSS 动画时长 (duration-normal)
      return () => clearTimeout(timer);
    }
  }, [showSuggestions, shouldRender]);

  useEffect(() => {
    // 自动聚焦搜索框
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleSpaceFocus = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;

      e.preventDefault();
      inputRef.current?.focus();
    };

    window.addEventListener('keydown', handleSpaceFocus);
    return () => window.removeEventListener('keydown', handleSpaceFocus);
  }, []);

  // 当建议列表变化时重置激活索引
  useEffect(() => {
    setActiveIndex(-1);
  }, [suggestions]);

  const handleQueryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setQuery(value);
    if (showTabHint && value.trim()) {
      setShowTabHint(false);
      storage.dismissSearchTabHint();
    }
  };

  const handleSearch = (searchQuery: string) => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;

    // 检查是否是带显式 http/https 协议的 URL（拦截 javascript:/data: 等危险协议）
    let isExplicitHttpUrl = false;
    try {
      const parsed = new URL(trimmed);
      isExplicitHttpUrl = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      isExplicitHttpUrl = false;
    }

    if (isExplicitHttpUrl) {
      openSafeUrl(trimmed, openInNewTab);
    } else {
      onSearch(trimmed);
    }
    setQuery(''); // 可选：搜索后清空查询内容
    // 强制关闭建议列表
    setIsFocused(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSearch(query);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // 输入法组合输入中（如中文、日文），不处理键盘事件
    if (e.nativeEvent.isComposing) return;

    if (shouldRender && suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
        return;
      }
    }

    if (e.key === 'Tab' && onCycleSearchEngine && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      onCycleSearchEngine(e.shiftKey ? -1 : 1);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && suggestions[activeIndex] && shouldRender) {
        handleSearch(suggestions[activeIndex]);
      } else {
        handleSearch(query);
      }
    }
  };

  const containerRef = useRef<HTMLElement>(null);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (shouldRender && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setAnchorRect(rect);
    }
  }, [shouldRender, suggestions]);

  const { t } = useLanguage();

  return (
    <header ref={containerRef} className={styles.searcher} style={containerStyle}>
      {/* 建议列表 */}
      {shouldRender && suggestions.length > 0 && (
        <SuggestionsList
          suggestions={suggestions}
          activeIndex={activeIndex}
          onSelect={(suggestion) => handleSearch(suggestion)}
          onHover={(index) => setActiveIndex(index)}
          isExiting={isExiting}
          anchorRect={anchorRect}
        />
      )}

      <div className={styles.innerContainer}>
        <div className={styles.divider}></div>
        <div className={styles.searchInfo}>
          <p className={styles.label}>{t.search.searchBy}</p>
          <div className={styles.searchTool}>
            <p
              className={styles.searchEngine}
              onClick={(e) => {
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                onSearchEngineClick(rect);
              }}
            >
              {/* 对于默认搜索引擎使用本地化的名称 */}
              {searchEngine.name}
              {t.search.searchBySuffix}
            </p>
          </div>
        </div>
        <div className={styles.textInputContainer}>
          <input
            ref={inputRef}
            type="text"
            className={styles.searchInput}
            placeholder={showTabHint ? t.search.searchHint : ''}
            value={query}
            onChange={handleQueryChange}
            onKeyDown={handleKeyDown}
            onFocus={() => {
              if (blurTimerRef.current) {
                clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
              }
              setIsFocused(true);
            }}
            onBlur={() => {
              // 延迟隐藏建议列表以允许点击事件触发
              if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
              blurTimerRef.current = setTimeout(() => {
                blurTimerRef.current = null;
                setIsFocused(false);
              }, 200);
            }}
          />
        </div>
        <div className={styles.iconContainer} onClick={handleSubmit}>
          <div className={styles.asteriskIcon}>
            {/* search.svg */}
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M8.25 3.00002C7.05653 3.00002 5.91193 3.47412 5.06802 4.31803C4.22411 5.16194 3.75 6.30654 3.75 7.50001C3.75 8.69349 4.22411 9.83808 5.06802 10.682C5.91193 11.5259 7.05653 12 8.25 12C9.44347 12 10.5881 11.5259 11.432 10.682C12.2759 9.83808 12.75 8.69349 12.75 7.50001C12.75 6.30654 12.2759 5.16194 11.432 4.31803C10.5881 3.47412 9.44347 3.00002 8.25 3.00002ZM2.25 7.50001C2.25014 6.54516 2.47816 5.60412 2.91513 4.75512C3.3521 3.90611 3.98538 3.17366 4.76235 2.61862C5.53933 2.06359 6.43755 1.70201 7.38237 1.56393C8.32719 1.42586 9.29132 1.51527 10.1946 1.82474C11.0979 2.13422 11.9144 2.65481 12.576 3.34326C13.2377 4.03171 13.7254 4.86814 13.9988 5.78302C14.2722 6.6979 14.3233 7.66482 14.1478 8.60342C13.9724 9.54201 13.5754 10.4252 12.99 11.1795L17.0303 15.2198C17.1669 15.3612 17.2425 15.5507 17.2408 15.7473C17.239 15.944 17.1602 16.1321 17.0211 16.2711C16.8821 16.4102 16.6939 16.4891 16.4973 16.4908C16.3007 16.4925 16.1112 16.4169 15.9698 16.2803L11.9295 12.24C11.0426 12.9286 9.98027 13.3545 8.86332 13.4692C7.74638 13.584 6.61964 13.3831 5.61124 12.8893C4.60283 12.3955 3.75322 11.6286 3.15902 10.6759C2.56482 9.72317 2.24988 8.62284 2.25 7.50001Z" fill="currentColor" />
              <path d="M2.25 7.50001C2.25014 6.54516 2.47816 5.60412 2.91513 4.75512C3.3521 3.90611 3.98538 3.17366 4.76235 2.61862C5.53933 2.06359 6.43755 1.70201 7.38237 1.56393C8.32719 1.42586 9.29132 1.51527 10.1946 1.82474C11.0979 2.13422 11.9144 2.65481 12.576 3.34326C13.2377 4.03171 13.7254 4.86814 13.9988 5.78302C14.2722 6.6979 14.3233 7.66482 14.1478 8.60342C13.9724 9.54201 13.5754 10.4252 12.99 11.1795L17.0303 15.2198C17.1669 15.3612 17.2425 15.5507 17.2408 15.7473C17.239 15.944 17.1602 16.1321 17.0211 16.2711C16.8821 16.4102 16.6939 16.4891 16.4973 16.4908C16.3007 16.4925 16.1112 16.4169 15.9698 16.2803L11.9295 12.24C11.0426 12.9286 9.98027 13.3545 8.86332 13.4692C7.74638 13.584 6.61964 13.3831 5.61124 12.8893C4.60283 12.3955 3.75322 11.6286 3.15902 10.6759C2.56482 9.72317 2.24988 8.62284 2.25 7.50001ZM8.25 3.00002C7.65905 3.00002 7.07389 3.11641 6.52792 3.34255C5.98196 3.5687 5.48588 3.90017 5.06802 4.31803C4.65016 4.73589 4.31869 5.23197 4.09254 5.77794C3.8664 6.3239 3.75 6.90906 3.75 7.50001C3.75 8.09096 3.8664 8.67612 4.09254 9.22209C4.31869 9.76805 4.65016 10.2641 5.06802 10.682C5.48588 10.9999 5.98196 11.4313 6.52792 11.6575C7.07389 11.8836 7.65905 12 8.25 12C9.44347 12 10.5881 11.5259 11.432 10.682C12.2759 9.83808 12.75 8.69349 12.75 7.50001C12.75 6.30654 12.2759 5.16194 11.432 4.31803C10.5881 3.47412 9.44347 3.00002 8.25 3.00002Z" fill="currentColor" />
            </svg>
          </div>
          <p className={styles.searchButtonLabel}>{t.search.searchButton}</p>
          <div className={styles.searchButtonIcon}>
            {/* corner-down-left.svg */}
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M15 2.25C15.1989 2.25 15.3897 2.32902 15.5303 2.46967C15.671 2.61032 15.75 2.80109 15.75 3V4.083C15.75 5.31525 15.75 6.28575 15.6863 7.0665C15.6211 7.86375 15.4861 8.529 15.1778 9.1335C14.7043 10.1214 13.9009 10.9246 12.9128 11.4278C12.3083 11.7353 11.6431 11.871 10.8458 11.9363C10.0651 12 9.09461 12 7.86236 12H4.83986L7.30961 14.4697C7.4463 14.6112 7.52189 14.8007 7.52019 14.9973C7.51848 15.1939 7.43959 15.3821 7.30054 15.5211C7.16148 15.6602 6.97338 15.739 6.77672 15.7408C6.58007 15.7425 6.39062 15.6669 6.24911 15.5302L2.49911 11.7802C2.35851 11.6396 2.27952 11.4488 2.27952 11.25C2.27952 11.0511 2.35851 10.8604 2.49911 10.7197L6.24911 6.96975C6.39062 6.83313 6.58007 6.75754 6.77672 6.75924C6.97338 6.76095 7.16148 6.83983 7.30054 6.97889C7.43959 7.11794 7.51848 7.30605 7.52019 7.5027C7.52189 7.69935 7.4463 7.8888 7.30961 8.03025L4.83986 10.5H7.82936C9.10211 10.5 10.0111 10.5 10.7243 10.4415C11.4278 10.3837 11.8741 10.2735 12.2318 10.0913C12.9373 9.73173 13.5109 9.15808 13.8705 8.4525C14.0528 8.09475 14.1631 7.6485 14.2208 6.945C14.2786 6.23175 14.2793 5.32275 14.2793 4.05V3C14.2793 2.80109 14.3583 2.61032 14.499 2.46967C14.6396 2.32902 14.8304 2.25 15.0293 2.25H15Z" fill="currentColor" />
            </svg>
          </div>
        </div>
      </div>
    </header>
  );
};
