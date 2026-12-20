import React, { useLayoutEffect, useRef, useState } from 'react';
import { Sticker } from '@/features/shelf/types/sticker';
import { useLanguage } from '@/shared/context/LanguageContext';
import { WidgetFrame, useWidgetDay } from './WidgetFrame';
import { daysUntil, localDateKey, parseLocalDate } from './widgetTime';
import styles from './Widgets.module.css';

const COUNT_MAX_SIZE = 56;
const COUNT_MIN_SIZE = 32;
const TODAY_MAX_SIZE = 32;
const TODAY_MIN_SIZE = 22;
const TEXT_MAX_SIZE = 17;
const TEXT_MIN_SIZE = 12;

function formatCompactDate(date: Date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}.${m}.${d}`;
}

export function CountdownWidget({ value, onChange, scale = 1, preview = false }: {
    value?: Sticker['countdown']; onChange?: (value: NonNullable<Sticker['countdown']>) => void; scale?: number; preview?: boolean;
}) {
    const { language } = useLanguage();
    const zh = language === 'zh';
    const now = useWidgetDay(preview);
    const displayValue = value ?? (preview ? {
        title: zh ? '旅行' : 'Trip',
        date: localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30)),
    } : undefined);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState({ title: '', date: '' });
    const [error, setError] = useState('');
    const bodyRef = useRef<HTMLDivElement>(null);
    const editRef = useRef<HTMLButtonElement>(null);
    const titleRef = useRef<HTMLSpanElement>(null);
    const dateRef = useRef<HTMLSpanElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const badgeRef = useRef<HTMLSpanElement>(null);
    const countRowRef = useRef<HTMLDivElement>(null);
    const countRef = useRef<HTMLSpanElement>(null);
    const unitRef = useRef<HTMLSpanElement>(null);
    const todayRef = useRef<HTMLSpanElement>(null);
    const target = displayValue ? parseLocalDate(displayValue.date) : null;
    const days = target ? daysUntil(target, now) : null;

    const open = () => {
        setDraft(value || { title: '', date: localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30)) });
        setError('');
        setEditing(true);
    };
    const close = () => { setEditing(false); requestAnimationFrame(() => editRef.current?.focus()); };
    const save = (event: React.FormEvent) => {
        event.preventDefault();
        if (!draft.title.trim() || !parseLocalDate(draft.date)) {
            setError(zh ? '填写名称和有效日期后即可保存。' : 'Enter a name and a valid date.');
            return;
        }
        onChange?.({ title: draft.title.trim(), date: draft.date });
        close();
    };

    const isToday = days === 0;
    const isPast = days !== null && days < 0;
    const absDays = days !== null ? Math.abs(days) : 0;
    const unit = zh ? '天' : (absDays === 1 ? 'day' : 'days');
    const title = displayValue?.title || '';
    const targetDate = target ? formatCompactDate(target) : '';
    const statusLabel = days === null
        ? ''
        : isToday
            ? (zh ? '已到达' : 'D-Day')
            : days > 0
                ? (zh ? '还有' : 'Left')
                : (zh ? '已过去' : 'Passed');
    const titlePrefix = days === null || isToday
        ? ''
        : zh
            ? '距离 '
            : days > 0
                ? 'Until '
                : 'Since ';
    const todayHeadline = zh ? '就是今天' : 'Today';
    const sentence = days === null
        ? ''
        : isToday
            ? (zh ? `今天就是 ${title}` : `Today is ${title}`)
            : days > 0
                ? (zh ? `距离 ${title} 还有 ${absDays} 天` : `${absDays} ${unit} until ${title}`)
                : (zh ? `距离 ${title} 已过去 ${absDays} 天` : `${absDays} ${unit} since ${title}`);

    useLayoutEffect(() => {
        if (editing || !target) return;
        const body = bodyRef.current;
        const meta = editRef.current;
        const titleEl = titleRef.current;
        const dateEl = dateRef.current;
        const stage = stageRef.current;
        const badge = badgeRef.current;
        const countRow = countRowRef.current;
        if (!body || !meta || !titleEl || !dateEl || !stage || !badge || !countRow) return;

        let cancelled = false;
        const fit = () => {
            if (cancelled) return;
            const maxHeight = body.clientHeight;
            const stageStyle = getComputedStyle(stage);
            const stageInnerWidth = stage.clientWidth - (parseFloat(stageStyle.paddingLeft) || 0) - (parseFloat(stageStyle.paddingRight) || 0);
            const stagePadV = (parseFloat(stageStyle.paddingTop) || 0) + (parseFloat(stageStyle.paddingBottom) || 0);
            const stageGap = parseFloat(stageStyle.rowGap) || 0;
            const bodyGap = parseFloat(getComputedStyle(body).rowGap) || 0;
            if (stageInnerWidth <= 0 || maxHeight <= 0) return;

            const countEl = countRef.current;
            const unitEl = unitRef.current;
            const todayEl = todayRef.current;

            let textSize = TEXT_MAX_SIZE;
            const applyTextSize = (size: number) => {
                const value = `${size}px`;
                titleEl.style.fontSize = value;
                dateEl.style.fontSize = value;
                badge.style.fontSize = value;
                if (unitEl) unitEl.style.fontSize = value;
            };
            applyTextSize(textSize);

            while (textSize > TEXT_MIN_SIZE && dateEl.scrollWidth > dateEl.clientWidth) {
                textSize -= 1;
                applyTextSize(textSize);
            }

            let countSize = 0;
            let todaySize = TODAY_MAX_SIZE;

            if (isToday && todayEl) {
                todayEl.style.fontSize = `${todaySize}px`;
                while (todaySize > TODAY_MIN_SIZE && countRow.scrollWidth > stageInnerWidth) {
                    todaySize -= 2;
                    todayEl.style.fontSize = `${todaySize}px`;
                }
            } else if (countEl) {
                const digits = String(absDays).length;
                countSize = digits <= 2 ? COUNT_MAX_SIZE : digits === 3 ? 50 : digits === 4 ? 42 : 36;
                countEl.style.fontSize = `${countSize}px`;
                while (countSize > COUNT_MIN_SIZE && countRow.scrollWidth > stageInnerWidth) {
                    countSize -= 2;
                    countEl.style.fontSize = `${countSize}px`;
                }
            }

            const requiredHeight = () =>
                meta.offsetHeight + bodyGap + stagePadV + badge.offsetHeight + stageGap + countRow.offsetHeight;

            while (requiredHeight() > maxHeight || titleEl.scrollWidth > titleEl.clientWidth || countRow.scrollWidth > stageInnerWidth) {
                let shrunk = false;
                if (requiredHeight() > maxHeight || countRow.scrollWidth > stageInnerWidth) {
                    if (isToday && todayEl && todaySize > TODAY_MIN_SIZE) {
                        todaySize = Math.max(TODAY_MIN_SIZE, todaySize - 2);
                        todayEl.style.fontSize = `${todaySize}px`;
                        shrunk = true;
                    } else if (!isToday && countEl && countSize > COUNT_MIN_SIZE) {
                        countSize = Math.max(COUNT_MIN_SIZE, countSize - 2);
                        countEl.style.fontSize = `${countSize}px`;
                        shrunk = true;
                    }
                }
                if ((requiredHeight() > maxHeight || titleEl.scrollWidth > titleEl.clientWidth) && textSize > TEXT_MIN_SIZE) {
                    textSize -= 1;
                    applyTextSize(textSize);
                    shrunk = true;
                }
                if (!shrunk) break;
            }
        };

        fit();
        document.fonts?.ready.then(fit, () => {});
        return () => { cancelled = true; };
    }, [absDays, displayValue?.date, editing, isToday, statusLabel, targetDate, title, titlePrefix, todayHeadline, unit]);

    return (
        <WidgetFrame scale={scale} preview={preview} tone="countdown" label={zh ? '倒数日' : 'Countdown'}>
            {editing ? (
                <form className={styles.countdownForm} onSubmit={save} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}>
                    <label className={styles.field}>
                        <span className={styles.fieldLabel}>{zh ? '名称' : 'Name'}</span>
                        <input autoFocus={!('ontouchstart' in window)} maxLength={40} required value={draft.title}
                            placeholder={zh ? '下一次旅行' : 'My next adventure'} onChange={event => setDraft({ ...draft, title: event.target.value })} />
                    </label>
                    <label className={styles.field}>
                        <span className={styles.fieldLabel}>{zh ? '日期' : 'Date'}</span>
                        <input type="date" min="1000-01-01" max="9999-12-31" required value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} />
                    </label>
                    <span className={styles.formError} role="alert">{error}</span>
                    <div className={styles.formActions}>
                        <button type="button" onClick={close}>{zh ? '取消' : 'Cancel'}</button>
                        <button type="submit">{zh ? '保存' : 'Save'}</button>
                    </div>
                </form>
            ) : target ? (
                <div ref={bodyRef} className={styles.countdownBody}>
                    <button
                        ref={editRef}
                        type="button"
                        className={styles.countdownMeta}
                        onMouseDown={event => event.stopPropagation()}
                        onPointerDown={event => event.stopPropagation()}
                        onClick={open}
                        title={zh ? '点击修改信息' : 'Edit details'}
                    >
                        <span ref={titleRef} className={styles.countdownSentence}>
                            {titlePrefix && <span className={styles.countdownPrefix}>{titlePrefix}</span>}
                            {title}
                        </span>
                        <span ref={dateRef} className={styles.countdownTargetDate}>{targetDate}</span>
                    </button>
                    <div ref={stageRef} className={styles.countdownStage}>
                        <span
                            ref={badgeRef}
                            className={`${styles.countdownBadge} ${isToday ? styles.countdownBadgeToday : ''} ${isPast ? styles.countdownBadgePast : ''}`}
                        >
                            <span className={styles.countdownBadgeDot} aria-hidden="true" />
                            <span>{statusLabel}</span>
                        </span>
                        <div ref={countRowRef} className={styles.countdownCountRow} aria-label={sentence}>
                            {isToday ? (
                                <span ref={todayRef} className={styles.countdownTodayText}>{todayHeadline}</span>
                            ) : (
                                <>
                                    <span ref={countRef} className={styles.countdownCount}>{absDays}</span>
                                    <span ref={unitRef} className={styles.countdownUnit}>{unit}</span>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            ) : (
                <div className={styles.countdownEmpty}>
                    <button
                        type="button"
                        className={styles.countdownEmptyButton}
                        onPointerDown={event => event.stopPropagation()}
                        onClick={open}
                    >
                        <span className={styles.countdownEmptyPlus} aria-hidden="true">
                            <svg
                                className={styles.countdownEmptyPlusIcon}
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                            >
                                <path d="M12 5v14M5 12h14" />
                            </svg>
                        </span>
                        <span>{zh ? '设置日期' : 'Set a date'}</span>
                    </button>
                </div>
            )}
        </WidgetFrame>
    );
}
