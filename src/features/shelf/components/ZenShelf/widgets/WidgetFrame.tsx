import React, { useEffect, useState } from 'react';
import { localDateKey } from './widgetTime';
import styles from './Widgets.module.css';

/** 小组件统一尺寸（1:1 正方形，8px 网格） */
export const WIDGET_SIZE = 240;
export const WIDGET_CORNER_RADIUS = 32;
const MINUTE_MS = 60_000;
const MAX_DAY_CHECK_MS = 60 * 60_000;

export function useWidgetNow(interval: number, preview = false, enabled = true) {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        if (preview || !enabled) return;
        let timer: number | undefined;

        const stop = () => {
            if (timer !== undefined) {
                window.clearInterval(timer);
                timer = undefined;
            }
        };

        const update = () => setNow(new Date());

        const sync = () => {
            if (document.hidden) {
                stop();
                return;
            }
            update();
            if (timer === undefined) {
                timer = window.setInterval(update, interval);
            }
        };

        sync();
        document.addEventListener('visibilitychange', sync);
        window.addEventListener('focus', sync);
        return () => {
            stop();
            document.removeEventListener('visibilitychange', sync);
            window.removeEventListener('focus', sync);
        };
    }, [interval, preview, enabled]);
    return now;
}

/** 按分钟边界对齐更新，避免仅展示到分钟的小组件每秒重渲染 */
export function useWidgetMinute(preview = false) {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        if (preview) return;
        let timer: number;
        const sync = () => {
            window.clearTimeout(timer);
            const current = new Date();
            const currentMinute = Math.floor(current.getTime() / MINUTE_MS);
            setNow(prev => (Math.floor(prev.getTime() / MINUTE_MS) === currentMinute ? prev : current));
            if (document.hidden) return;
            const delay = MINUTE_MS - (current.getTime() % MINUTE_MS) + 20;
            timer = window.setTimeout(sync, delay);
        };
        sync();
        document.addEventListener('visibilitychange', sync);
        window.addEventListener('focus', sync);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', sync);
            window.removeEventListener('focus', sync);
        };
    }, [preview]);
    return now;
}

/** 按本地自然日边界更新，避免月历/倒数日每秒重渲染 */
export function useWidgetDay(preview = false) {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        if (preview) return;
        let timer: number;
        const sync = () => {
            window.clearTimeout(timer);
            const current = new Date();
            const currentKey = localDateKey(current);
            setNow(prev => (localDateKey(prev) === currentKey ? prev : current));
            if (document.hidden) return;
            const nextMidnight = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
            const delay = Math.min(MAX_DAY_CHECK_MS, Math.max(1000, nextMidnight.getTime() - current.getTime() + 100));
            timer = window.setTimeout(sync, delay);
        };
        sync();
        document.addEventListener('visibilitychange', sync);
        window.addEventListener('focus', sync);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', sync);
            window.removeEventListener('focus', sync);
        };
    }, [preview]);
    return now;
}

/**
 * 贴纸外框：
 * - 白边由不会被 transform 缩放的 .frame::before 承载，scale 变化时描边宽度恒定
 * - frame 与 surface 同尺寸，避免缩放时右侧 / 下侧出现透明空隙
 * - 圆角 / 投影 / 内容缩放都跟随 scale
 */
export function WidgetFrame({ children, scale = 1, preview = false, label, tone }: {
    children: React.ReactNode; scale?: number; preview?: boolean;
    label: string; tone: 'calendar' | 'dateClock' | 'flipClock' | 'shakeClock' | 'posterClock' | 'numeralClock' | 'focus' | 'countdown' | 'coin' | 'dice';
}) {
    const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const outer = Math.round(WIDGET_SIZE * safeScale);
    const renderedScale = outer / WIDGET_SIZE;
    return (
        <div
            style={{
                width: outer,
                height: outer,
                '--widget-scale': renderedScale,
            } as React.CSSProperties}
            className={styles.frame}
            data-widget-frame
        >
            <fieldset
                disabled={preview}
                aria-label={label}
                className={`${styles.surface} ${styles[tone]}`}
                style={{
                    width: WIDGET_SIZE,
                    height: WIDGET_SIZE,
                    ...(outer !== WIDGET_SIZE ? { transform: `scale(${renderedScale})` } : {}),
                }}
                onMouseDown={event => {
                    if ((event.target as HTMLElement).closest('button, input, select, label, form')) event.stopPropagation();
                }}
                onDoubleClick={event => event.stopPropagation()}
                onKeyDown={event => event.stopPropagation()}
            >
                {children}
            </fieldset>
        </div>
    );
}

/** 与标签页其他图标一致：SVG 遮罩 + currentColor */
export function WidgetIcon({ src, size = 16 }: { src: string; size?: number }) {
    return (
        <span
            className={styles.icon}
            aria-hidden="true"
            style={{
                width: size,
                height: size,
                WebkitMaskImage: `url(${src})`,
                maskImage: `url(${src})`,
            }}
        />
    );
}
