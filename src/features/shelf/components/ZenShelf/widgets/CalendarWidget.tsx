import { useMemo } from 'react';
import { useLanguage } from '@/shared/context/LanguageContext';
import { WidgetFrame, useWidgetDay } from './WidgetFrame';
import { localDateKey } from './widgetTime';
import styles from './Widgets.module.css';

export function CalendarWidget({ scale = 1, preview = false }: { scale?: number; preview?: boolean }) {
    const { language } = useLanguage();
    const now = useWidgetDay(preview);
    return (
        <WidgetFrame scale={scale} preview={preview} tone="calendar" label={language === 'zh' ? '日期与日历' : 'Calendar'}>
            <div className={styles.calendarContent}>
                <span className={styles.calendarDate} aria-hidden="true">{now.getDate()}</span>
                <CalendarGrid now={now} />
            </div>
        </WidgetFrame>
    );
}

export function CalendarGrid({ now }: { now: Date }) {
    const { language } = useLanguage();
    const zh = language === 'zh';
    const locale = zh ? 'zh-CN' : 'en-US';
    const todayKey = localDateKey(now);
    const year = now.getFullYear();
    const monthIndex = now.getMonth();

    const { monthLabel, cells } = useMemo(() => {
        const month = new Date(year, monthIndex, 1);
        const first = (month.getDay() + 6) % 7;
        const length = new Date(year, monthIndex + 1, 0).getDate();
        const fullDateFormatter = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
        const monthFormatter = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
        const nextCells = Array.from({ length: first + length }, (_, index) => {
            const day = index - first + 1;
            if (day < 1) return null;
            const date = new Date(year, monthIndex, day);
            return {
                day,
                isToday: localDateKey(date) === todayKey,
                ariaLabel: fullDateFormatter.format(date),
            };
        });
        return {
            monthLabel: monthFormatter.format(month),
            cells: nextCells,
        };
    }, [year, monthIndex, todayKey, locale]);

    return (
        <>
            <div className={styles.weekdays} aria-hidden="true">
                {(zh ? ['一', '二', '三', '四', '五', '六', '日'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S']).map((day, index) => <span key={index}>{day}</span>)}
            </div>
            <div className={styles.days} aria-label={monthLabel}>
                {cells.map((cell, index) => {
                    if (!cell) return <span key={index} />;
                    return (
                        <span
                            key={index}
                            className={`${styles.day} ${cell.isToday ? styles.currentDay : ''}`}
                            aria-label={cell.ariaLabel}
                            aria-current={cell.isToday ? 'date' : undefined}
                        >
                            {cell.day}
                        </span>
                    );
                })}
            </div>
        </>
    );
}
