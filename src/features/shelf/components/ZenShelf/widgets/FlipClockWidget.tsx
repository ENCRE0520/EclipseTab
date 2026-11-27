import { useEffect, useState } from 'react';
import { useLanguage } from '@/shared/context/LanguageContext';
import { WidgetFrame } from './WidgetFrame';
import styles from './Widgets.module.css';

const MINUTE_MS = 60_000;
const twoDigits = (value: number) => String(value).padStart(2, '0');

function FlipPlate({ value, previous }: { value: string; previous?: string }) {
    return (
        <span className={styles.flipPlate}>
            <span className={`${styles.flipHalf} ${styles.flipUpper}`}><span>{value}</span></span>
            <span className={`${styles.flipHalf} ${styles.flipLower}`}><span>{value}</span></span>
            {previous !== undefined && previous !== value && (
                <span className={styles.flipMotion} key={value}>
                    <span className={`${styles.flipHalf} ${styles.flipLower} ${styles.flipPrevious}`}><span>{previous}</span></span>
                    <span className={`${styles.flipHalf} ${styles.flipUpper} ${styles.flipOutgoing}`}><span>{previous}</span></span>
                    <span className={`${styles.flipHalf} ${styles.flipLower} ${styles.flipIncoming}`}><span>{value}</span></span>
                </span>
            )}
            <span className={styles.flipHinge} />
        </span>
    );
}

export function FlipClockWidget({ scale = 1, preview = false }: { scale?: number; preview?: boolean }) {
    const { t } = useLanguage();
    const [{ minute, previousMinute }, setClock] = useState(() => ({
        minute: Math.floor(Date.now() / MINUTE_MS),
        previousMinute: null as number | null,
    }));

    useEffect(() => {
        if (preview) return;
        let timeout: number;

        const sync = () => {
            window.clearTimeout(timeout);
            if (document.hidden) return;

            const timestamp = Date.now();
            const minute = Math.floor(timestamp / MINUTE_MS);
            const elapsed = timestamp % MINUTE_MS;
            setClock(previous => {
                if (minute === previous.minute) return previous;
                // Resume at the current time after sleep or a background tab.
                const shouldFlip = minute === previous.minute + 1 && elapsed < 1000;
                return { minute, previousMinute: shouldFlip ? previous.minute : null };
            });
            timeout = window.setTimeout(sync, MINUTE_MS - elapsed);
        };

        sync();
        document.addEventListener('visibilitychange', sync);
        window.addEventListener('focus', sync);
        return () => {
            window.clearTimeout(timeout);
            document.removeEventListener('visibilitychange', sync);
            window.removeEventListener('focus', sync);
        };
    }, [preview]);

    const now = new Date(minute * MINUTE_MS);
    const previous = previousMinute === null ? null : new Date(previousMinute * MINUTE_MS);
    const hours = twoDigits(now.getHours());
    const minutes = twoDigits(now.getMinutes());
    const time = `${hours}:${minutes}`;
    return (
        <WidgetFrame scale={scale} preview={preview} tone="flipClock" label={t.settings.flipClockWidget}>
            <time dateTime={time}>
                <span className={styles.flipAccessibleTime}>{time}</span>
                <span className={styles.flipDisplay} aria-hidden="true">
                    <FlipPlate value={hours} previous={previous ? twoDigits(previous.getHours()) : undefined} />
                    <span className={styles.flipColon} />
                    <FlipPlate value={minutes} previous={previous ? twoDigits(previous.getMinutes()) : undefined} />
                </span>
            </time>
        </WidgetFrame>
    );
}
