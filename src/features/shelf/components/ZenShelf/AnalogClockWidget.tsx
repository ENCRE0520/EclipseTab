import React, { useMemo } from 'react';
import { useLanguage } from '@/shared/context/LanguageContext';
import { WIDGET_CORNER_RADIUS, WIDGET_SIZE, useWidgetNow } from './widgets/WidgetFrame';
import styles from './ZenShelf.module.css';

export const ANALOG_CLOCK_WIDGET_SIZE = 212;
export const ANALOG_CLOCK_WIDGET_CORNER_RADIUS = WIDGET_CORNER_RADIUS * ANALOG_CLOCK_WIDGET_SIZE / WIDGET_SIZE;
const CLOCK_CENTER = ANALOG_CLOCK_WIDGET_SIZE / 2;
// CSS `corner-shape: superellipse(1.5)` uses 1.5 as half of the exponent (1 = circle),
// so the painted face is a 3rd-order superellipse. Fall back to a 2nd-order circular
// arc when the browser ignores `corner-shape` so corner ticks still hug the face edge.
const SUPPORTS_SUPERELLIPSE = typeof CSS !== 'undefined'
    && typeof CSS.supports === 'function'
    && CSS.supports('corner-shape', 'superellipse(1.5)');
const CORNER_EXPONENT = SUPPORTS_SUPERELLIPSE ? 3 : 2;
const CORNER_DIAGONAL_COMPONENT = 2 ** (-1 / CORNER_EXPONENT);
const TICK_OVERFLOW = 2;
const MAX_CORNER_TICK_EXTENSION = 4;

type ClockShape = 'circle' | 'roundedSquare';

interface Point {
    x: number;
    y: number;
}

interface TickDimensions {
    width: number;
    innerDepth: number;
}

interface ClockHands {
    hour: number;
    minute: number;
    second: number;
}

const getClockHands = (date: Date): ClockHands => ({
    hour: ((date.getHours() % 12) + date.getMinutes() / 60 + date.getSeconds() / 3600) * 30,
    minute: (date.getMinutes() + date.getSeconds() / 60) * 6,
    second: date.getSeconds() * 6,
});

const formatTime = (date: Date): string => (
    `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`
);

const getRoundedSquareBoundaryValue = (x: number, y: number, cornerRadius: number): number => {
    const straightEdge = CLOCK_CENTER - cornerRadius;
    const cornerX = Math.max(Math.abs(x) - straightEdge, 0) / cornerRadius;
    const cornerY = Math.max(Math.abs(y) - straightEdge, 0) / cornerRadius;

    return cornerX ** CORNER_EXPONENT + cornerY ** CORNER_EXPONENT;
};

const getBoundaryDistance = (
    radial: Point,
    tangent: Point,
    tangentOffset: number,
    shape: ClockShape,
    cornerRadius: number,
): number => {
    if (shape === 'circle') {
        return Math.sqrt(CLOCK_CENTER ** 2 - tangentOffset ** 2);
    }

    let lowerBound = 0;
    let upperBound = CLOCK_CENTER * 2;

    // Intersect each long side of the tick independently with the corner curve.
    // This compensates for the unequal X/Y reach of a rotated rectangle: both
    // sides cross the face boundary at the same visual depth.
    for (let iteration = 0; iteration < 40; iteration += 1) {
        const radialDistance = (lowerBound + upperBound) / 2;
        const x = radialDistance * radial.x + tangentOffset * tangent.x;
        const y = radialDistance * radial.y + tangentOffset * tangent.y;

        if (getRoundedSquareBoundaryValue(x, y, cornerRadius) < 1) {
            lowerBound = radialDistance;
        } else {
            upperBound = radialDistance;
        }
    }

    return (lowerBound + upperBound) / 2;
};

const getPoint = (radial: Point, tangent: Point, radialDistance: number, tangentOffset: number): Point => ({
    x: CLOCK_CENTER + radialDistance * radial.x + tangentOffset * tangent.x,
    y: CLOCK_CENTER + radialDistance * radial.y + tangentOffset * tangent.y,
});

const getCornerTickExtension = (index: number, shape: ClockShape, cornerRadius: number): number => {
    if (shape !== 'roundedSquare') return 0;

    const angle = index * 6 * Math.PI / 180;
    const radial = { x: Math.sin(angle), y: -Math.cos(angle) };
    const tangent = { x: Math.cos(angle), y: Math.sin(angle) };
    const boundaryDistance = getBoundaryDistance(radial, tangent, 0, shape, cornerRadius);
    const straightEdge = CLOCK_CENTER - cornerRadius;
    const cornerX = Math.max(Math.abs(boundaryDistance * radial.x) - straightEdge, 0)
        / cornerRadius;
    const cornerY = Math.max(Math.abs(boundaryDistance * radial.y) - straightEdge, 0)
        / cornerRadius;
    const cornerWeight = Math.min(cornerX, cornerY) / CORNER_DIAGONAL_COMPONENT;

    // Only the curved sections need optical compensation. The extension fades
    // in from each straight edge and peaks around the visual corner diagonal.
    return MAX_CORNER_TICK_EXTENSION * Math.min(cornerWeight, 1);
};

const formatPoint = ({ x, y }: Point): string => `${x.toFixed(3)},${y.toFixed(3)}`;

const moveTowards = (from: Point, to: Point, distance: number): Point => {
    const deltaX = to.x - from.x;
    const deltaY = to.y - from.y;
    const length = Math.hypot(deltaX, deltaY);
    const ratio = Math.min(distance / length, 0.5);

    return {
        x: from.x + deltaX * ratio,
        y: from.y + deltaY * ratio,
    };
};

const getRoundedPolygonPath = (points: Point[], radius: number): string => {
    const corners = points.map((point, index) => ({
        point,
        start: moveTowards(point, points[(index - 1 + points.length) % points.length], radius),
        end: moveTowards(point, points[(index + 1) % points.length], radius),
    }));

    return [
        `M ${formatPoint(corners[0].start)}`,
        ...corners.flatMap(({ point, end }, index) => [
            `Q ${formatPoint(point)} ${formatPoint(end)}`,
            `L ${formatPoint(corners[(index + 1) % corners.length].start)}`,
        ]),
        'Z',
    ].join(' ');
};

const getTickPath = (index: number, dimensions: TickDimensions, shape: ClockShape, cornerRadius: number): string => {
    const angle = index * 6 * Math.PI / 180;
    const radial = { x: Math.sin(angle), y: -Math.cos(angle) };
    const tangent = { x: Math.cos(angle), y: Math.sin(angle) };
    const halfWidth = dimensions.width / 2;
    const leftBoundary = getBoundaryDistance(radial, tangent, -halfWidth, shape, cornerRadius);
    const rightBoundary = getBoundaryDistance(radial, tangent, halfWidth, shape, cornerRadius);
    const points = [
        getPoint(radial, tangent, leftBoundary + TICK_OVERFLOW, -halfWidth),
        getPoint(radial, tangent, rightBoundary + TICK_OVERFLOW, halfWidth),
        getPoint(radial, tangent, rightBoundary - dimensions.innerDepth, halfWidth),
        getPoint(radial, tangent, leftBoundary - dimensions.innerDepth, -halfWidth),
    ];

    return getRoundedPolygonPath(points, halfWidth);
};

interface TickDescriptor {
    index: number;
    isMajor: boolean;
    path: string;
}

const tickPathsCache = new Map<string, TickDescriptor[]>();

const getCachedTicks = (shape: ClockShape, cornerRadius: number): TickDescriptor[] => {
    const key = `${shape}:${cornerRadius}`;
    const cached = tickPathsCache.get(key);
    if (cached) return cached;

    const computed = Array.from({ length: 60 }, (_, index) => {
        const isMajor = index % 5 === 0;
        const dimensions = isMajor
            ? { width: 3, innerDepth: 14 }
            : { width: 2, innerDepth: 8 + getCornerTickExtension(index, shape, cornerRadius) };

        return { index, isMajor, path: getTickPath(index, dimensions, shape, cornerRadius) };
    });
    tickPathsCache.set(key, computed);
    return computed;
};

interface AnalogClockWidgetProps {
    scale?: number;
    shape?: ClockShape;
    cornerRadius?: number;
    preview?: boolean;
}

export const AnalogClockWidget: React.FC<AnalogClockWidgetProps> = React.memo(({
    scale = 1,
    shape = 'circle',
    cornerRadius = ANALOG_CLOCK_WIDGET_CORNER_RADIUS,
    preview = false,
}) => {
    const { language } = useLanguage();
    const now = useWidgetNow(1000, preview);
    const hands = getClockHands(now);
    const time = formatTime(now);
    const ticks = useMemo(() => getCachedTicks(shape, cornerRadius), [shape, cornerRadius]);

    const size = Math.round(ANALOG_CLOCK_WIDGET_SIZE * scale);
    const renderedScale = size / ANALOG_CLOCK_WIDGET_SIZE;

    return (
        <div
            className={`${styles.analogClockWidget} ${shape === 'roundedSquare' ? styles.analogClockRoundedSquare : ''}`}
            style={{
                width: size,
                height: size,
                '--analog-scale': renderedScale,
                '--widget-corner-radius': `${cornerRadius}px`,
            } as React.CSSProperties}
            role="timer"
            aria-label={language === 'zh' ? `当前时间 ${time}` : `Current time ${time}`}
        >
            <div className={styles.analogClockFace}>
                <svg
                    className={styles.analogClockTicks}
                    viewBox={`0 0 ${ANALOG_CLOCK_WIDGET_SIZE} ${ANALOG_CLOCK_WIDGET_SIZE}`}
                    aria-hidden="true"
                >
                    {ticks.map(({ index, isMajor, path }) => (
                        <path
                            key={index}
                            className={`${styles.analogClockTick} ${isMajor ? styles.analogClockMajorTick : ''}`}
                            d={path}
                        />
                    ))}
                </svg>

                <div className={styles.analogClockHands} aria-hidden="true">
                    <span
                        className={`${styles.analogClockHand} ${styles.analogClockHourHand}`}
                        style={{ '--hand-angle': `${hands.hour - 90}deg` } as React.CSSProperties}
                    />
                    <span
                        className={`${styles.analogClockHand} ${styles.analogClockMinuteHand}`}
                        style={{ '--hand-angle': `${hands.minute}deg` } as React.CSSProperties}
                    />
                    <span
                        className={`${styles.analogClockHand} ${styles.analogClockSecondHand}`}
                        style={{ '--hand-angle': `${hands.second}deg` } as React.CSSProperties}
                    />
                    <span className={styles.analogClockCenterHub} />
                </div>
            </div>
        </div>
    );
});
AnalogClockWidget.displayName = 'AnalogClockWidget';
