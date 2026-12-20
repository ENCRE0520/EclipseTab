import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLanguage } from '@/shared/context/LanguageContext';
import { WIDGET_CORNER_RADIUS, WIDGET_SIZE, useWidgetMinute } from './widgets/WidgetFrame';
import styles from './ZenShelf.module.css';

export const CLOCK_WIDGET_SIZE = 212;
export const CLOCK_WIDGET_CORNER_RADIUS = WIDGET_CORNER_RADIUS * CLOCK_WIDGET_SIZE / WIDGET_SIZE;
const CLOCK_HORIZONTAL_SCALE = 1;
const CLOCK_HORIZONTAL_INSET = 5;

const formatTime = (date: Date): string => (
    `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`
);

export const ClockWidget: React.FC<{ scale?: number; cornerRadius?: number; preview?: boolean }> = ({
    scale = 1,
    cornerRadius = CLOCK_WIDGET_CORNER_RADIUS,
    preview = false,
}) => {
    const { language } = useLanguage();
    const now = useWidgetMinute(preview);
    const time = formatTime(now);
    const [horizontalScale, setHorizontalScale] = useState(CLOCK_HORIZONTAL_SCALE);
    const clockFaceRef = useRef<HTMLDivElement>(null);
    const clockTimeRef = useRef<HTMLSpanElement>(null);
    const scaleRef = useRef(scale);
    scaleRef.current = scale;

    const fitClockTime = useCallback(() => {
        if (!clockFaceRef.current || !clockTimeRef.current) return;

        const availableWidth = clockFaceRef.current.clientWidth - CLOCK_HORIZONTAL_INSET * 2 * scaleRef.current;
        const intrinsicWidth = clockTimeRef.current.offsetWidth;
        if (intrinsicWidth <= 0) return;

        const fittedScale = Math.min(CLOCK_HORIZONTAL_SCALE, availableWidth / intrinsicWidth);
        setHorizontalScale(Math.max(0, fittedScale));
    }, []);

    useLayoutEffect(() => {
        fitClockTime();
    }, [scale, time, fitClockTime]);

    useEffect(() => {
        let cancelled = false;
        const handleFit = () => {
            if (!cancelled) fitClockTime();
        };

        const fontsReady = document.fonts?.ready;
        if (fontsReady) {
            fontsReady.then(handleFit);
        }

        const resizeObserver = typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(handleFit)
            : null;
        if (resizeObserver && clockFaceRef.current) {
            resizeObserver.observe(clockFaceRef.current);
        }

        return () => {
            cancelled = true;
            resizeObserver?.disconnect();
        };
    }, [fitClockTime]);

    const size = Math.round(CLOCK_WIDGET_SIZE * scale);
    const renderedScale = size / CLOCK_WIDGET_SIZE;

    return (
        <div
            className={styles.clockWidget}
            style={{
                width: size,
                height: size,
                '--clock-scale': renderedScale,
                '--clock-horizontal-scale': horizontalScale,
                '--widget-corner-radius': `${cornerRadius}px`,
            } as React.CSSProperties}
            role="timer"
            aria-label={language === 'zh' ? `当前时间 ${time}` : `Current time ${time}`}
        >
            <div ref={clockFaceRef} className={styles.clockFace}>
                <span ref={clockTimeRef} className={styles.clockTime}>{time}</span>
            </div>
        </div>
    );
};
