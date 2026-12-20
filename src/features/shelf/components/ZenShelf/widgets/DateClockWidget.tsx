import { useLanguage } from '@/shared/context/LanguageContext';
import { WidgetFrame, useWidgetMinute } from './WidgetFrame';
import styles from './Widgets.module.css';

const ZH_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function DateClockWidget({ scale = 1, preview = false }: { scale?: number; preview?: boolean }) {
    const { language, t } = useLanguage();
    const zh = language === 'zh';
    const locale = zh ? 'zh-CN' : 'en-US';
    const now = useWidgetMinute(preview);
    const time = [now.getHours(), now.getMinutes()].map(part => String(part).padStart(2, '0')).join(':');
    const weekday = zh
        ? ZH_WEEKDAYS[now.getDay()]
        : now.toLocaleDateString(locale, { weekday: 'short' }).slice(0, 2);
    const fullDate = now.toLocaleDateString(locale, { dateStyle: 'full' });

    return (
        <WidgetFrame scale={scale} preview={preview} tone="dateClock" label={t.settings.dateClockWidget}>
            <div className={styles.dateClockFace}>
                <time className={styles.dateClockTime} dateTime={time}>{time}</time>
                <span className={styles.dateClockWeekday} lang={locale}>{weekday}</span>
                <span className={styles.dateClockDay} aria-label={fullDate}>{now.getDate()}</span>
            </div>
        </WidgetFrame>
    );
}
