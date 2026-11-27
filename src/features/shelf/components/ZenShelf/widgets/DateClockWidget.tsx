import { useId, useState } from 'react';
import { useLanguage } from '@/shared/context/LanguageContext';
import { CalendarGrid } from './CalendarWidget';
import { WidgetFrame, useWidgetNow } from './WidgetFrame';
import styles from './Widgets.module.css';

export function DateClockWidget({ scale = 1, preview = false }: { scale?: number; preview?: boolean }) {
    const { language, t } = useLanguage();
    const zh = language === 'zh';
    const locale = zh ? 'zh-CN' : 'en-US';
    const now = useWidgetNow(1000, preview);
    const [calendarOpen, setCalendarOpen] = useState(false);
    const calendarId = useId();
    const time = [now.getHours(), now.getMinutes()].map(part => String(part).padStart(2, '0')).join(':');
    const weekday = now.toLocaleDateString(locale, { weekday: 'short' });
    const fullDate = now.toLocaleDateString(locale, { dateStyle: 'full' });

    return (
        <WidgetFrame scale={scale} preview={preview} tone="dateClock" label={t.settings.dateClockWidget}>
            <div
                className={calendarOpen ? styles.dateClockCalendar : styles.dateClockFace}
                onKeyDown={event => {
                    if (calendarOpen && event.key === 'Escape') {
                        event.stopPropagation();
                        setCalendarOpen(false);
                    }
                }}
            >
                {!calendarOpen && (
                    <>
                        <time className={styles.dateClockTime} dateTime={time}>{time}</time>
                        <span className={styles.dateClockWeekday} lang={locale}>
                            <span>{zh ? weekday : weekday.slice(0, 2)}</span>
                        </span>
                    </>
                )}
                <button
                    type="button"
                    className={calendarOpen ? styles.dateClockMonth : styles.dateClockDay}
                    aria-controls={calendarId}
                    aria-expanded={calendarOpen}
                    aria-label={calendarOpen ? (zh ? '返回时钟' : 'Back to clock') : (zh ? `${fullDate}，打开月历` : `${fullDate}, open calendar`)}
                    onClick={() => setCalendarOpen(open => !open)}
                >
                    {calendarOpen ? (
                        <>
                            <span className={styles.dateClockBack} aria-hidden="true" />
                            {now.toLocaleDateString(locale, { year: 'numeric', month: 'long' })}
                        </>
                    ) : now.getDate()}
                </button>
                <div id={calendarId} className={styles.dateClockCalendarGrid} hidden={!calendarOpen}>
                    {calendarOpen && <CalendarGrid now={now} />}
                </div>
            </div>
        </WidgetFrame>
    );
}
