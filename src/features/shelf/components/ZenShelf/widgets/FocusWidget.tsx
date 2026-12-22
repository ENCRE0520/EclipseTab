import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import chevronLeftIcon from '@/assets/icons/chevron-left.svg';
import chevronRightIcon from '@/assets/icons/chevron-right.svg';
import pauseIcon from '@/assets/icons/pause.svg';
import playIcon from '@/assets/icons/play.svg';
import stopIcon from '@/assets/icons/stop.svg';
import { Sticker } from '@/features/shelf/types/sticker';
import { useLanguage } from '@/shared/context/LanguageContext';
import { WidgetFrame, WidgetIcon, useWidgetNow } from './WidgetFrame';
import { FOCUS_DURATION_OPTIONS, focusRemaining } from './widgetTime';
import styles from './Widgets.module.css';

const DEFAULT_FOCUS: NonNullable<Sticker['focus']> = { mode: 'focus', duration: 1800, remaining: 1800, endsAt: null };
const DIGIT_EXIT_DURATION = 180;
const DIGIT_ENTER_DURATION = 240;
const DIGIT_ENTER_DELAY = 150;

const formatRemaining = (total: number): string => {
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const clock = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    return hours > 0 ? `${hours}:${clock}` : clock;
};

interface CharSlotState {
    char: string;
    prevChar: string;
    isAnimating: boolean;
}

interface LengthTransitionState {
    from: string;
    to: string;
}

function AnimatedTimerDigits({ value, className }: {
    value: string;
    className?: string;
}) {
    const prevValueRef = useRef<string>(value);
    const animCycleRef = useRef(0);
    const [animCycle, setAnimCycle] = useState(0);
    const [slots, setSlots] = useState<CharSlotState[]>(() =>
        value.split('').map(char => ({
            char,
            prevChar: char,
            isAnimating: false,
        }))
    );
    const [lengthTransition, setLengthTransition] = useState<LengthTransitionState | null>(null);
    const clearTimerRef = useRef<number>();

    useLayoutEffect(() => {
        const prevValue = prevValueRef.current;
        if (value === prevValue) return;
        prevValueRef.current = value;

        animCycleRef.current += 1;
        setAnimCycle(animCycleRef.current);

        window.clearTimeout(clearTimerRef.current);

        const currChars = value.split('');
        const prevChars = prevValue.split('');
        const lengthChanged = currChars.length !== prevChars.length;

        if (lengthChanged) {
            setLengthTransition({ from: prevValue, to: value });
            setSlots(currChars.map(char => ({
                char,
                prevChar: char,
                isAnimating: false,
            })));

            clearTimerRef.current = window.setTimeout(() => {
                setLengthTransition(null);
            }, DIGIT_ENTER_DELAY + DIGIT_ENTER_DURATION + 40);

            return () => window.clearTimeout(clearTimerRef.current);
        }

        setLengthTransition(null);
        const nextSlots: CharSlotState[] = currChars.map((char, index) => {
            const prevChar = prevChars[index] ?? '';
            const isChanged = char !== prevChar;

            // 未发生变化的数字位与冒号 : 严格保持静止，避免视觉眩晕
            if (!isChanged) {
                return {
                    char,
                    prevChar: char,
                    isAnimating: false,
                };
            }

            return {
                char,
                prevChar: prevChar || char,
                isAnimating: true,
            };
        });

        setSlots(nextSlots);

        // 动画结束后清理动画状态，逐位容器保持不变以避免整行基线跳动
        clearTimerRef.current = window.setTimeout(() => {
            setSlots(value.split('').map(char => ({
                char,
                prevChar: char,
                isAnimating: false,
            })));
        }, DIGIT_ENTER_DELAY + DIGIT_ENTER_DURATION + 40);

        return () => window.clearTimeout(clearTimerRef.current);
    }, [value]);

    if (lengthTransition) {
        const sizingValue = lengthTransition.from.length > lengthTransition.to.length
            ? lengthTransition.from
            : lengthTransition.to;

        return (
            <span className={className} role="timer" aria-label={value}>
                <span className={styles.digitStringSizer} aria-hidden="true">{sizingValue}</span>
                <span
                    key={`sequence-exit-${animCycle}`}
                    className={`${styles.digitAnim} ${styles.digitExit}`}
                    style={{ animationDuration: `${DIGIT_EXIT_DURATION}ms` }}
                    aria-hidden="true"
                >
                    <span
                        className={styles.digitScaleExit}
                        style={{ animationDuration: `${DIGIT_EXIT_DURATION}ms` }}
                    >
                        {lengthTransition.from}
                    </span>
                </span>
                <span
                    key={`sequence-enter-${animCycle}`}
                    className={`${styles.digitAnim} ${styles.digitEnter}`}
                    style={{
                        animationDuration: `${DIGIT_ENTER_DURATION}ms`,
                        animationDelay: `${DIGIT_ENTER_DELAY}ms`,
                    }}
                    aria-hidden="true"
                >
                    <span
                        className={styles.digitHopEnter}
                        style={{
                            animationDuration: `${DIGIT_ENTER_DURATION}ms`,
                            animationDelay: `${DIGIT_ENTER_DELAY}ms`,
                        }}
                    >
                        <span
                            className={styles.digitScaleEnter}
                            style={{
                                animationDuration: `${DIGIT_ENTER_DURATION}ms`,
                                animationDelay: `${DIGIT_ENTER_DELAY}ms`,
                            }}
                        >
                            {lengthTransition.to}
                        </span>
                    </span>
                </span>
            </span>
        );
    }

    return (
        <span className={className} role="timer" aria-label={value}>
            {slots.map((slot, index) => (
                <span key={index} className={styles.digitSlot}>
                    {slot.isAnimating ? (
                        <>
                            <span className={styles.digitGhost} aria-hidden="true">{slot.char}</span>
                            <span className={styles.digitWindow} aria-hidden="true">
                                <span
                                    key={`exit-${animCycle}-${index}`}
                                    className={`${styles.digitAnim} ${styles.digitExit}`}
                                    style={{ animationDuration: `${DIGIT_EXIT_DURATION}ms` }}
                                >
                                    <span
                                        className={styles.digitScaleExit}
                                        style={{ animationDuration: `${DIGIT_EXIT_DURATION}ms` }}
                                    >
                                        {slot.prevChar}
                                    </span>
                                </span>
                                <span
                                    key={`enter-${animCycle}-${index}`}
                                    className={`${styles.digitAnim} ${styles.digitEnter}`}
                                    style={{
                                        animationDuration: `${DIGIT_ENTER_DURATION}ms`,
                                        animationDelay: `${DIGIT_ENTER_DELAY}ms`,
                                    }}
                                >
                                    <span
                                        className={styles.digitHopEnter}
                                        style={{
                                            animationDuration: `${DIGIT_ENTER_DURATION}ms`,
                                            animationDelay: `${DIGIT_ENTER_DELAY}ms`,
                                        }}
                                    >
                                        <span
                                            className={styles.digitScaleEnter}
                                            style={{
                                                animationDuration: `${DIGIT_ENTER_DURATION}ms`,
                                                animationDelay: `${DIGIT_ENTER_DELAY}ms`,
                                            }}
                                        >
                                            {slot.char}
                                        </span>
                                    </span>
                                </span>
                            </span>
                        </>
                    ) : (
                        <span className={styles.digitStatic}>{slot.char}</span>
                    )}
                </span>
            ))}
        </span>
    );
}

export function FocusWidget({ value = DEFAULT_FOCUS, onChange, scale = 1, preview = false }: {
    value?: Sticker['focus']; onChange?: (value: NonNullable<Sticker['focus']>) => void; scale?: number; preview?: boolean;
}) {
    const { language } = useLanguage();
    const zh = language === 'zh';
    const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
    const gooFilterId = `focus-goo-${uid}`;
    const gooMaskId = `focus-mask-${uid}`;
    const splitGradientId = `focus-split-grad-${uid}`;
    const now = useWidgetNow(250, preview, value.endsAt !== null);
    const wheelRef = useRef<HTMLDivElement>(null);
    const settleTimer = useRef<number>();
    const mountedRef = useRef(false);
    const wheelDragRef = useRef<{ startX: number; startScrollLeft: number; targetScrollLeft: number; moved: boolean } | null>(null);
    const suppressWheelClickRef = useRef(false);
    const snappingRef = useRef(false);
    const snapTimer = useRef<number>();
    const motionFrameRef = useRef<number>();
    const dragAnimationRef = useRef<number>();
    const windowDragCleanupRef = useRef<(() => void) | null>(null);
    const [isWheelDragging, setIsWheelDragging] = useState(false);
    const [isActionPressed, setIsActionPressed] = useState(false);

    const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const rawRemaining = focusRemaining(value.endsAt, value.remaining, now.getTime());
    const remaining = value.duration > 0 ? Math.min(value.duration, rawRemaining) : rawRemaining;
    const running = value.endsAt !== null && remaining > 0;
    const complete = remaining === 0;
    const isPaused = value.endsAt === null && remaining > 0 && (value.paused === true || remaining < value.duration);
    const isActive = running || isPaused;

    const minutes = Math.max(1, Math.round(value.duration / 60));
    const index = FOCUS_DURATION_OPTIONS.reduce((best, option, position) => (
        Math.abs(option - minutes) < Math.abs(FOCUS_DURATION_OPTIONS[best] - minutes) ? position : best
    ), 0);
    const [centerIndex, setCenterIndex] = useState(index);

    const updateWheelMotion = () => {
        const wheel = wheelRef.current;
        if (!wheel) return;
        const wheelRect = wheel.getBoundingClientRect();
        const center = wheelRect.left + wheelRect.width / 2;
        let closestIndex = 0;
        let closestDist = Number.POSITIVE_INFINITY;
        wheel.querySelectorAll<HTMLElement>('[data-index]').forEach((node, pos) => {
            const nodeRect = node.getBoundingClientRect();
            const nodeCenter = nodeRect.left + nodeRect.width / 2;
            const dist = Math.abs(nodeCenter - center);
            if (dist < closestDist) {
                closestDist = dist;
                closestIndex = pos;
            }
        });
        setCenterIndex(prev => (prev === closestIndex ? prev : closestIndex));
    };

    const scheduleWheelMotion = () => {
        if (motionFrameRef.current !== undefined) return;
        motionFrameRef.current = window.requestAnimationFrame(() => {
            motionFrameRef.current = undefined;
            updateWheelMotion();
        });
    };

    const animateWheelDrag = () => {
        const wheel = wheelRef.current;
        const drag = wheelDragRef.current;
        if (!wheel || !drag) {
            dragAnimationRef.current = undefined;
            return;
        }
        const distance = drag.targetScrollLeft - wheel.scrollLeft;
        if (Math.abs(distance) < 0.5) {
            wheel.scrollLeft = drag.targetScrollLeft;
            dragAnimationRef.current = undefined;
            return;
        }
        wheel.scrollLeft += distance * 0.42;
        scheduleWheelMotion();
        dragAnimationRef.current = window.requestAnimationFrame(animateWheelDrag);
    };

    const scheduleWheelDrag = () => {
        if (dragAnimationRef.current === undefined) {
            dragAnimationRef.current = window.requestAnimationFrame(animateWheelDrag);
        }
    };

    const toggle = () => {
        const current = focusRemaining(value.endsAt, value.remaining, Date.now());
        if (running && value.endsAt !== null && current > 0) {
            onChange?.({ ...value, remaining: current, endsAt: null, paused: true });
        } else {
            const duration = value.duration || DEFAULT_FOCUS.duration;
            onChange?.({ ...value, remaining: duration, endsAt: Date.now() + duration * 1000, paused: false });
        }
    };

    const stopPausedTimer = () => {
        if (!isPaused) return;
        onChange?.({ ...value, remaining: value.duration, endsAt: null, paused: false });
    };

    const resumePausedTimer = () => {
        if (!isPaused || remaining <= 0) return;
        onChange?.({
            ...value,
            remaining,
            endsAt: Date.now() + remaining * 1000,
            paused: false,
        });
    };

    const select = (next: number) => {
        const bounded = Math.max(0, Math.min(FOCUS_DURATION_OPTIONS.length - 1, next));
        const seconds = FOCUS_DURATION_OPTIONS[bounded] * 60;
        if (seconds === value.duration && !value.paused) return;
        onChange?.({ mode: value.mode, duration: seconds, remaining: seconds, endsAt: null, paused: false });
    };

    // 初次加载时瞬间定位到 30 分钟，绝不播放滚动动画
    useLayoutEffect(() => {
        const wheel = wheelRef.current;
        const node = wheel?.querySelector<HTMLElement>(`[data-index="${index}"]`);
        if (!wheel || !node) return;
        const target = node.offsetLeft - (wheel.clientWidth - node.offsetWidth) / 2;
        wheel.scrollLeft = target;
        updateWheelMotion();
    }, []);

    // 选中项变更时滚动到滚轮中心
    useEffect(() => {
        if (!mountedRef.current) {
            mountedRef.current = true;
            return;
        }
        const wheel = wheelRef.current;
        const node = wheel?.querySelector<HTMLElement>(`[data-index="${index}"]`);
        if (!wheel || !node) return;
        const target = node.offsetLeft - (wheel.clientWidth - node.offsetWidth) / 2;
        if (Math.abs(wheel.scrollLeft - target) < 2) return;
        window.clearTimeout(settleTimer.current);
        snappingRef.current = true;
        wheel.scrollTo({ left: target, behavior: 'smooth' });
        window.clearTimeout(snapTimer.current);
        snapTimer.current = window.setTimeout(() => { snappingRef.current = false; }, 320);
    }, [index]);

    useEffect(() => () => {
        windowDragCleanupRef.current?.();
        windowDragCleanupRef.current = null;
        window.clearTimeout(settleTimer.current);
        window.clearTimeout(snapTimer.current);
        if (motionFrameRef.current !== undefined) window.cancelAnimationFrame(motionFrameRef.current);
        if (dragAnimationRef.current !== undefined) window.cancelAnimationFrame(dragAnimationRef.current);
    }, []);

    useEffect(() => {
        scheduleWheelMotion();
    }, [index]);

    const centerOption = () => {
        const wheel = wheelRef.current;
        if (!wheel) return index;
        const wheelRect = wheel.getBoundingClientRect();
        const center = wheelRect.left + wheelRect.width / 2;
        let best = index;
        let bestDistance = Number.POSITIVE_INFINITY;
        wheel.querySelectorAll<HTMLElement>('[data-index]').forEach(node => {
            const rect = node.getBoundingClientRect();
            const distance = Math.abs(rect.left + rect.width / 2 - center);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = Number(node.dataset.index);
            }
        });
        return best;
    };

    const centerOptionInWheel = (position: number) => {
        const wheel = wheelRef.current;
        const node = wheel?.querySelector<HTMLElement>(`[data-index="${position}"]`);
        if (!wheel || !node) return;
        const target = node.offsetLeft - (wheel.clientWidth - node.offsetWidth) / 2;
        window.clearTimeout(settleTimer.current);
        snappingRef.current = true;
        wheel.scrollTo({ left: target, behavior: 'smooth' });
        window.clearTimeout(snapTimer.current);
        snapTimer.current = window.setTimeout(() => { snappingRef.current = false; }, 320);
    };

    // 手动滑动结束后，把最接近中心的选项写回时长并平滑吸附到正中间
    const commitFromScroll = () => {
        const best = centerOption();
        select(best);
        centerOptionInWheel(best);
    };

    const handleScroll = () => {
        scheduleWheelMotion();
        if (snappingRef.current || wheelDragRef.current) return;
        window.clearTimeout(settleTimer.current);
        settleTimer.current = window.setTimeout(commitFromScroll, 120);
    };

    const endWheelDrag = (event?: PointerEvent | React.PointerEvent) => {
        const drag = wheelDragRef.current;
        if (!drag) return;
        wheelDragRef.current = null;
        windowDragCleanupRef.current?.();
        windowDragCleanupRef.current = null;
        const wheel = wheelRef.current;

        if (dragAnimationRef.current !== undefined) {
            window.cancelAnimationFrame(dragAnimationRef.current);
            dragAnimationRef.current = undefined;
        }

        if (wheel && event && 'pointerId' in event) {
            try {
                if (wheel.hasPointerCapture(event.pointerId)) {
                    wheel.releasePointerCapture(event.pointerId);
                }
            } catch {
                // ignore
            }
        }

        if (wheel && drag.moved) {
            wheel.scrollLeft = drag.targetScrollLeft;
            const best = centerOption();
            suppressWheelClickRef.current = true;
            window.setTimeout(() => { suppressWheelClickRef.current = false; }, 50);
            select(best);
            centerOptionInWheel(best);
        }

        setIsWheelDragging(false);
    };

    const handleWheelPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        const wheel = wheelRef.current;
        if (!wheel || isActive) return;
        event.stopPropagation();

        windowDragCleanupRef.current?.();
        try {
            wheel.setPointerCapture(event.pointerId);
        } catch {
            // ignore
        }

        wheelDragRef.current = {
            startX: event.clientX,
            startScrollLeft: wheel.scrollLeft,
            targetScrollLeft: wheel.scrollLeft,
            moved: false,
        };
        setIsWheelDragging(true);

        const onGlobalPointerUp = (e: PointerEvent) => {
            endWheelDrag(e);
        };
        window.addEventListener('pointerup', onGlobalPointerUp);
        window.addEventListener('pointercancel', onGlobalPointerUp);
        windowDragCleanupRef.current = () => {
            window.removeEventListener('pointerup', onGlobalPointerUp);
            window.removeEventListener('pointercancel', onGlobalPointerUp);
        };
    };

    const handleWheelPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
        const drag = wheelDragRef.current;
        const wheel = wheelRef.current;
        if (!drag || !wheel) return;
        const delta = (event.clientX - drag.startX) / safeScale;
        if (Math.abs(delta) > 4) drag.moved = true;
        if (!drag.moved) return;
        event.preventDefault();
        event.stopPropagation();
        const maxScrollLeft = Math.max(0, wheel.scrollWidth - wheel.clientWidth);
        drag.targetScrollLeft = Math.max(0, Math.min(maxScrollLeft, drag.startScrollLeft - delta));
        scheduleWheelDrag();
        scheduleWheelMotion();
    };

    const handleActionPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        setIsActionPressed(true);
    };

    const handleActionPointerUp = () => {
        setIsActionPressed(false);
    };

    const formattedRemaining = formatRemaining(remaining);
    const isLongDuration = formattedRemaining.length > 5;
    const action = running
        ? (zh ? '暂停' : 'Pause')
        : complete
            ? (zh ? '再来一次' : 'Again')
            : (zh ? '开始' : 'Start');
    const actionIcon = running ? pauseIcon : playIcon;
    const stopLabel = zh ? '停止' : 'Stop';
    const resumeLabel = zh ? '继续' : 'Continue';

    return (
        <WidgetFrame scale={scale} preview={preview} tone="focus" label={zh ? '专注计时器' : 'Focus timer'}>
            <div className={`${styles.timerBody} ${running ? styles.timerRunning : ''} ${isActive ? styles.timerActive : ''}`}>
                <div className={styles.timerDisplay}>
                    <AnimatedTimerDigits
                        value={formattedRemaining}
                        className={`${styles.timerDigits} ${isLongDuration ? styles.timerDigitsLong : ''}`}
                    />
                </div>
                <div className={`${styles.timerActionGroup} ${isPaused ? styles.timerActionGroupSplit : ''} ${isActionPressed ? styles.timerActionGroupPressed : ''}`}>
                    <svg className={styles.timerActionBlobs} viewBox="-16 -14 232 64" preserveAspectRatio="none" aria-hidden="true">
                        <defs>
                            <filter id={gooFilterId} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB" x="-16" y="-14" width="232" height="64">
                                <feGaussianBlur in="SourceGraphic" stdDeviation="6.5" result="blur" />
                                <feColorMatrix
                                    in="blur"
                                    mode="matrix"
                                    values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -11"
                                    result="goo"
                                />
                            </filter>
                            <linearGradient id={splitGradientId} gradientUnits="userSpaceOnUse" x1="36" y1="0" x2="48" y2="0">
                                <stop offset="0%" className={styles.timerActionStopColor} />
                                <stop offset="100%" className={styles.timerActionResumeColor} />
                            </linearGradient>
                            <mask id={gooMaskId} maskUnits="userSpaceOnUse" x="-16" y="-14" width="232" height="64">
                                <g filter={`url(#${gooFilterId})`}>
                                    <rect x="0" y="0" width="36" height="36" rx="18" ry="18" fill="#fff" />
                                    <rect className={`${styles.timerActionBlob} ${styles.timerActionBlobSlide}`} x="48" y="0" width="152" height="36" rx="18" ry="18" fill="#fff" />
                                    <rect x="100" y="0" width="100" height="36" rx="18" ry="18" fill="#fff" />
                                </g>
                            </mask>
                        </defs>
                        <g mask={`url(#${gooMaskId})`}>
                            <rect className={`${styles.timerActionFill} ${styles.timerActionFillMain}`} x="-16" y="-14" width="232" height="64" />
                            <rect className={`${styles.timerActionFill} ${styles.timerActionFillSplit}`} x="-16" y="-14" width="232" height="64" fill={`url(#${splitGradientId})`} />
                        </g>
                    </svg>
                    <button
                        className={`${styles.timerAction} ${styles.timerActionMain} ${isActionPressed ? styles.timerActionPressed : ''}`}
                        onMouseDown={event => event.stopPropagation()}
                        onClick={toggle} onPointerDown={handleActionPointerDown} onPointerUp={handleActionPointerUp}
                        onPointerCancel={() => { setIsActionPressed(false); }} onBlur={() => setIsActionPressed(false)}
                        aria-label={action} aria-hidden={isPaused} tabIndex={isPaused ? -1 : 0} disabled={isPaused}
                    >
                        <WidgetIcon src={actionIcon} size={14} />
                        {action}
                    </button>
                    <button
                        className={`${styles.timerAction} ${styles.timerActionStop} ${styles.timerActionStopControl} ${isActionPressed ? styles.timerActionPressed : ''}`}
                        onMouseDown={event => event.stopPropagation()}
                        onClick={stopPausedTimer} onPointerDown={handleActionPointerDown} onPointerUp={handleActionPointerUp}
                        onPointerCancel={() => { setIsActionPressed(false); }} onBlur={() => setIsActionPressed(false)}
                        aria-label={stopLabel} title={stopLabel} aria-hidden={!isPaused} tabIndex={isPaused ? 0 : -1} disabled={!isPaused}
                    >
                        <WidgetIcon src={stopIcon} size={14} />
                    </button>
                    <button
                        className={`${styles.timerAction} ${styles.timerActionResumeControl} ${isActionPressed ? styles.timerActionPressed : ''}`}
                        onMouseDown={event => event.stopPropagation()}
                        onClick={resumePausedTimer} onPointerDown={handleActionPointerDown} onPointerUp={handleActionPointerUp}
                        onPointerCancel={() => { setIsActionPressed(false); }} onBlur={() => setIsActionPressed(false)}
                        aria-label={resumeLabel} aria-hidden={!isPaused} tabIndex={isPaused ? 0 : -1} disabled={!isPaused}
                    >
                        <WidgetIcon src={playIcon} size={14} />
                        {resumeLabel}
                    </button>
                </div>
                <div className={styles.picker} onMouseDown={event => event.stopPropagation()}>
                    <button className={styles.pickerArrow} disabled={isActive || index === 0}
                        onMouseDown={event => event.stopPropagation()}
                        onPointerDown={event => event.stopPropagation()}
                        onPointerUp={event => event.stopPropagation()}
                        aria-label={zh ? '减少时长' : 'Shorter'} onClick={() => select(index - 1)}>
                        <WidgetIcon src={chevronLeftIcon} size={14} />
                    </button>
                    <div
                        ref={wheelRef}
                        className={`${styles.wheel} ${isActive ? styles.wheelLocked : ''} ${isWheelDragging ? styles.wheelDragging : ''}`}
                        onMouseDown={event => event.stopPropagation()}
                        onPointerDown={handleWheelPointerDown}
                        onPointerMove={handleWheelPointerMove}
                        onPointerUp={endWheelDrag}
                        onPointerCancel={endWheelDrag}
                        onLostPointerCapture={() => endWheelDrag()}
                        onScroll={handleScroll}
                    >
                        <div className={styles.wheelTrack}>
                            {FOCUS_DURATION_OPTIONS.map((option, position) => {
                                const isCenter = position === centerIndex;
                                return (
                                    <button
                                        key={option}
                                        data-index={position}
                                        className={`${styles.wheelItem} ${isCenter ? styles.wheelItemCenter : ''}`}
                                        aria-selected={isCenter}
                                        aria-label={zh ? `${option} 分钟` : `${option} minutes`}
                                        onClick={event => {
                                            if (suppressWheelClickRef.current) {
                                                event.preventDefault();
                                                event.stopPropagation();
                                                suppressWheelClickRef.current = false;
                                                return;
                                            }
                                            select(position);
                                        }}
                                    >
                                        {option}
                                        <span className={styles.wheelUnit}>{zh ? '分' : 'm'}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <button className={styles.pickerArrow} disabled={isActive || index === FOCUS_DURATION_OPTIONS.length - 1}
                        onMouseDown={event => event.stopPropagation()}
                        onPointerDown={event => event.stopPropagation()}
                        onPointerUp={event => event.stopPropagation()}
                        aria-label={zh ? '增加时长' : 'Longer'} onClick={() => select(index + 1)}>
                        <WidgetIcon src={chevronRightIcon} size={14} />
                    </button>
                </div>
            </div>
        </WidgetFrame>
    );
}
