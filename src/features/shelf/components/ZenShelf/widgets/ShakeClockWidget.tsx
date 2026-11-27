import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { useLanguage } from '@/shared/context/LanguageContext';
import { animateClock, CLOCK_FLOOR, stackClockGroups, stepClockGroups, stepClockPieces, type ClockPiece } from './shakeClockPhysics';
import { WIDGET_SIZE, WidgetFrame } from './WidgetFrame';
import styles from './Widgets.module.css';

const MINUTE = 60_000;
const TIME_SIZE = 104;
const REASSEMBLE_MS = 380;
const englishWeekday = new Intl.DateTimeFormat('en-US', { weekday: 'long' });
const englishMonth = new Intl.DateTimeFormat('en-US', { month: 'long' });
const randomBetween = (min: number, max: number) => min + Math.random() * (max - min);

export interface ShakeClockHandle {
    shake(vx: number, vy: number): void;
}

function useCurrentMinute(preview: boolean) {
    const [minute, setMinute] = useState(() => Math.floor(Date.now() / MINUTE));

    useEffect(() => {
        if (preview) return;
        let timer: number;
        const update = () => {
            window.clearTimeout(timer);
            const now = Date.now();
            setMinute(Math.floor(now / MINUTE));
            timer = window.setTimeout(update, MINUTE - now % MINUTE);
        };

        update();
        document.addEventListener('visibilitychange', update);
        window.addEventListener('focus', update);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', update);
            window.removeEventListener('focus', update);
        };
    }, [preview]);

    return minute;
}

function arrangeClockGroups(elements: HTMLElement[], weekdayLength: number, monthLength: number) {
    const weekdayEnd = 2 + weekdayLength;
    const dateSpacing: number[] = [];
    dateSpacing[monthLength] = 5;
    dateSpacing[monthLength + 1] = -2;
    const blocks = [
        { pieces: elements.slice(0, 1), spacing: [], disc: true },
        { pieces: elements.slice(1, 2), spacing: [], disc: true },
        { pieces: elements.slice(2, weekdayEnd), spacing: [], disc: false },
        { pieces: elements.slice(weekdayEnd), spacing: dateSpacing, disc: false },
    ];

    const groups = blocks.map(({ pieces, spacing, disc }, index) => {
        const widths = pieces.map(element => element.offsetWidth);
        const width = widths.reduce((sum, value, i) => sum + value + (spacing[i] ?? 0), 0);
        const midpoint = WIDGET_SIZE / 2;
        // Keep the two discs in separate halves so the time still reads from left to right.
        const minLeft = index === 1 ? midpoint + 2 : disc ? 8 : 16;
        const maxLeft = (index === 0 ? midpoint - 2 : WIDGET_SIZE - (disc ? 8 : 16)) - width;
        const left = randomBetween(minLeft, Math.max(minLeft, maxLeft));
        const lean = randomBetween(-2, 2);
        let x = left;
        const glyphs = pieces.map((element, i) => {
            x += spacing[i] ?? 0;
            const centerX = x + widths[i] / 2;
            x += widths[i];
            const position = (centerX - left) / width * 2 - 1;
            const offsetY = disc ? 0 : 1 - 3 * position ** 2 + lean * position;
            const angle = disc ? randomBetween(5, 10) * (index === 0 ? -1 : 1) : lean - 6 * position;
            return { element, centerX, offsetY, angle };
        });

        return {
            glyphs, left, right: x, top: 0,
            height: disc ? TIME_SIZE : pieces[0].offsetHeight + 4,
            floor: CLOCK_FLOOR, velocity: 0,
        };
    });

    // A long caption can bridge both discs and make a proposed stack too tall.
    for (let attempt = 0; attempt < 12; attempt++) {
        groups.forEach((group, index) => {
            group.top = attempt === 11 ? groups.length - index : Math.random();
            group.floor = CLOCK_FLOOR;
        });
        stackClockGroups(groups);
        if (groups.every(group => group.floor - group.height >= 24)) break;
    }

    const highestLanding = Math.min(...groups.map(group => group.floor - group.height));
    const drop = Math.min(randomBetween(28, 52), highestLanding - 6);
    for (const group of groups) group.top = group.floor - group.height - drop;
    return groups;
}

export const ShakeClockWidget = forwardRef<ShakeClockHandle, { scale?: number; preview?: boolean }>(
    function ShakeClockWidget({ scale = 1, preview = false }, ref) {
        const { t } = useLanguage();
        const minute = useCurrentMinute(preview);
        const now = new Date(minute * MINUTE);
        const weekday = englishWeekday.format(now);
        const month = englishMonth.format(now);
        const day = String(now.getDate());
        const hourDigits = String(now.getHours()).padStart(2, '0');
        const minuteDigits = String(now.getMinutes()).padStart(2, '0');
        const stageRef = useRef<HTMLDivElement>(null);
        const previousMinuteRef = useRef(minute);
        const stopMotionRef = useRef(() => {});

        useLayoutEffect(() => {
            const stage = stageRef.current;
            if (!stage) return;
            const reassemble = previousMinuteRef.current !== minute && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            previousMinuteRef.current = minute;
            const elements = Array.from(stage.children) as HTMLElement[];
            let cancelled = false;
            const arrange = () => {
                if (cancelled) return;
                delete stage.dataset.fontPending;
                const groups = arrangeClockGroups(elements, weekday.length, month.length);
                const paint = () => {
                    for (const group of groups) {
                        const y = group.top + group.height / 2;
                        for (const { element, centerX, offsetY, angle } of group.glyphs) {
                            element.style.transform = `translate3d(${centerX}px, ${y + offsetY}px, 0) rotate(${angle}deg)`;
                        }
                    }
                };
                const drop = () => {
                    delete stage.dataset.reassembling;
                    stopMotionRef.current = animateClock(dt => stepClockGroups(groups, dt), paint);
                };

                if (reassemble) {
                    stage.dataset.reassembling = '';
                    paint();
                    const timer = window.setTimeout(drop, REASSEMBLE_MS);
                    stopMotionRef.current = () => window.clearTimeout(timer);
                } else {
                    paint();
                    drop();
                }
            };
            // Letter widths determine the initial positions, so read them after the font loads.
            const { fontWeight, fontSize, fontFamily } = getComputedStyle(elements[2]);
            const font = `${fontWeight} ${fontSize} ${fontFamily}`;
            const text = weekday + month + day;
            if (document.fonts && !document.fonts.check(font, text)) {
                stage.dataset.fontPending = '';
                void document.fonts.load(font, text).then(arrange, arrange);
            } else {
                arrange();
            }
            return () => {
                cancelled = true;
                stopMotionRef.current();
            };
        }, [minute, weekday, month, day]);

        useImperativeHandle(ref, () => ({
            shake(vx, vy) {
                const stage = stageRef.current;
                if (!stage || preview || stage.dataset.fontPending !== undefined) return;
                stopMotionRef.current();
                const elements = Array.from(stage.children) as HTMLElement[];
                // Read the visible positions so a flick mid-transition starts from the current poses.
                const pieces: ClockPiece[] = elements.map((element, i) => {
                    const pose = new DOMMatrixReadOnly(getComputedStyle(element).transform);
                    return {
                        x: pose.e,
                        y: pose.f,
                        angle: Math.atan2(pose.b, pose.a) * 180 / Math.PI,
                        radius: i < 2 ? TIME_SIZE / 2 : Math.hypot(element.offsetWidth, element.offsetHeight * 0.65) * 0.48,
                        vx: Math.max(-245, Math.min(245, -vx * 125)) + randomBetween(-84, 84),
                        vy: Math.max(-140, Math.min(125, -vy * 105)) + randomBetween(-240, 15),
                        spin: randomBetween(-165, 165),
                    };
                });

                delete stage.dataset.reassembling;
                const paint = () => pieces.forEach((piece, i) => {
                    elements[i].style.transform = `translate3d(${piece.x}px, ${piece.y}px, 0) rotate(${piece.angle}deg)`;
                });

                stopMotionRef.current = animateClock(dt => {
                    stepClockPieces(pieces, dt);
                    return true;
                }, paint);
            },
        }), [preview]);

        return (
            <WidgetFrame scale={scale} preview={preview} tone="shakeClock" label={t.settings.shakeClockWidget}>
                <div className={styles.shakeClockStage} ref={stageRef} role="img"
                    aria-label={`${hourDigits}:${minuteDigits}, ${weekday} ${month} ${day}`} lang="en">
                    <span className={`${styles.shakeClockDisc} ${styles.shakeClockHour}`}>{hourDigits}</span>
                    <span className={`${styles.shakeClockDisc} ${styles.shakeClockMinute}`}>{minuteDigits}</span>
                    {Array.from(weekday).map((character, i) => (
                        <span className={styles.shakeClockWeekday} key={`weekday-${i}`}>{character}</span>
                    ))}
                    {Array.from(month + day).map((character, i) => (
                        <span className={styles.shakeClockDate} key={`date-${i}`}>{character}</span>
                    ))}
                </div>
            </WidgetFrame>
        );
    },
);
