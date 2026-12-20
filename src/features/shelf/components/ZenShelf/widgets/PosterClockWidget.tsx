import { useLanguage } from '@/shared/context/LanguageContext';
import { WidgetFrame, useWidgetMinute } from './WidgetFrame';
import styles from './Widgets.module.css';

const CELL = 10.6;
const CORNER_RADIUS = 3.5;
const PINCH_RADIUS = 5.2;
const HALO_STROKE = 12;

type GridVertex = readonly [x: number, y: number, isPinch: boolean];

/**
 * 6×10 纯单格方形点阵：
 * 每个组成方块严格等于 1×1 网格单元（10.6×10.6px），
 * 斜向相邻的方块不额外垫格，直接在交点处顺着轮廓倒圆角相连。
 */
const DIGIT_BITMAPS: Record<string, readonly string[]> = {
    '0': [
        '.####.',
        '#....#',
        '#....#',
        '#....#',
        '#....#',
        '#....#',
        '#....#',
        '#....#',
        '#....#',
        '.####.',
    ],
    '1': [
        '..##..',
        '.#.#..',
        '...#..',
        '...#..',
        '...#..',
        '...#..',
        '...#..',
        '...#..',
        '...#..',
        '.#####',
    ],
    '2': [
        '.####.',
        '#....#',
        '#....#',
        '.....#',
        '....#.',
        '...#..',
        '..#...',
        '.#....',
        '#.....',
        '######',
    ],
    '3': [
        '.####.',
        '#....#',
        '.....#',
        '.....#',
        '..###.',
        '.....#',
        '.....#',
        '.....#',
        '#....#',
        '.####.',
    ],
    '4': [
        '....#.',
        '...##.',
        '..#.#.',
        '..#.#.',
        '.#..#.',
        '.#..#.',
        '#...#.',
        '######',
        '....#.',
        '....#.',
    ],
    '5': [
        '######',
        '#.....',
        '#.....',
        '#.....',
        '#.###.',
        '##...#',
        '.....#',
        '.....#',
        '#....#',
        '.####.',
    ],
    '6': [
        '.####.',
        '#....#',
        '#.....',
        '#.....',
        '#.###.',
        '##...#',
        '#....#',
        '#....#',
        '#....#',
        '.####.',
    ],
    '7': [
        '######',
        '#....#',
        '.....#',
        '....#.',
        '....#.',
        '...#..',
        '...#..',
        '..#...',
        '..#...',
        '..#...',
    ],
    '8': [
        '.####.',
        '#....#',
        '#....#',
        '#....#',
        '.####.',
        '#....#',
        '#....#',
        '#....#',
        '#....#',
        '.####.',
    ],
    '9': [
        '.####.',
        '#....#',
        '#....#',
        '#....#',
        '#...##',
        '.###.#',
        '.....#',
        '.....#',
        '#....#',
        '.####.',
    ],
};

function pointKey(x: number, y: number): string {
    return `${x},${y}`;
}

/**
 * 直接对 6×10 网格做布尔合并并追踪轮廓：
 * 在对角相接的顶点处向相邻方块左转连通（不垫任何额外方块），并标记为连接圆角顶点。
 */
function extractUnionLoops(rows: readonly string[]): GridVertex[][] {
    const height = rows.length;
    const width = rows[0].length;
    const isFilled = (c: number, r: number) =>
        r >= 0 && r < height && c >= 0 && c < width && rows[r][c] === '#';

    const adjacency = new Map<string, [number, number][]>();
    const addEdge = (x1: number, y1: number, x2: number, y2: number) => {
        const key = pointKey(x1, y1);
        const nextList = adjacency.get(key);
        if (nextList) {
            nextList.push([x2, y2]);
        } else {
            adjacency.set(key, [[x2, y2]]);
        }
    };

    for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
            if (!isFilled(c, r)) continue;
            if (!isFilled(c, r - 1)) addEdge(c, r, c + 1, r);
            if (!isFilled(c + 1, r)) addEdge(c + 1, r, c + 1, r + 1);
            if (!isFilled(c, r + 1)) addEdge(c + 1, r + 1, c, r + 1);
            if (!isFilled(c - 1, r)) addEdge(c, r + 1, c, r);
        }
    }

    const pinchVertices = new Set<string>();
    for (const [key, nextList] of adjacency.entries()) {
        if (nextList.length > 1) {
            pinchVertices.add(key);
        }
    }

    const loops: GridVertex[][] = [];

    while (adjacency.size > 0) {
        const startKey =
            Array.from(adjacency.keys()).find(key => adjacency.get(key)!.length === 1) ??
            (adjacency.keys().next().value as string);
        const [sx, sy] = startKey.split(',').map(Number);
        const start: [number, number] = [sx, sy];
        const startNext = adjacency.get(startKey)!;
        let curr = startNext.pop()!;
        if (startNext.length === 0) adjacency.delete(startKey);

        const rawLoop: [number, number][] = [start];
        let prev = start;

        while (curr[0] !== start[0] || curr[1] !== start[1]) {
            rawLoop.push(curr);
            const currKey = pointKey(curr[0], curr[1]);
            const candidates = adjacency.get(currKey)!;
            let next: [number, number];

            if (candidates.length === 1) {
                next = candidates.pop()!;
            } else {
                // 在屏幕坐标系（y 向下）中左转，将对角相接的两个方块连成同一轮廓
                const dx = curr[0] - prev[0];
                const dy = curr[1] - prev[1];
                const leftDx = dy;
                const leftDy = -dx;
                let pick = 0;
                for (let i = 0; i < candidates.length; i++) {
                    if (candidates[i][0] - curr[0] === leftDx && candidates[i][1] - curr[1] === leftDy) {
                        pick = i;
                        break;
                    }
                }
                next = candidates.splice(pick, 1)[0];
            }

            if (candidates.length === 0) adjacency.delete(currKey);
            prev = curr;
            curr = next;
        }

        const simplified: GridVertex[] = [];
        const n = rawLoop.length;
        for (let i = 0; i < n; i++) {
            const a = rawLoop[(i - 1 + n) % n];
            const b = rawLoop[i];
            const c = rawLoop[(i + 1) % n];
            if ((b[0] - a[0]) * (c[1] - b[1]) !== (b[1] - a[1]) * (c[0] - b[0])) {
                simplified.push([b[0], b[1], pinchVertices.has(pointKey(b[0], b[1]))]);
            }
        }
        loops.push(simplified);
    }

    return loops;
}

function buildRoundedUnionPath(rows: readonly string[]): string {
    const loops = extractUnionLoops(rows);
    return loops
        .map(loop => {
            const scaled = loop.map(([x, y, isPinch]) => [x * CELL, y * CELL, isPinch] as const);
            const n = scaled.length;
            const commands: string[] = [];

            for (let i = 0; i < n; i++) {
                const [ax, ay] = scaled[(i - 1 + n) % n];
                const [bx, by, isPinch] = scaled[i];
                const [cx, cy] = scaled[(i + 1) % n];

                const v1x = bx - ax;
                const v1y = by - ay;
                const v2x = cx - bx;
                const v2y = cy - by;
                const l1 = Math.hypot(v1x, v1y);
                const l2 = Math.hypot(v2x, v2y);
                const radius = isPinch ? PINCH_RADIUS : CORNER_RADIUS;
                const d = Math.min(radius, l1 * 0.49, l2 * 0.49);

                const p1x = bx - (v1x / l1) * d;
                const p1y = by - (v1y / l1) * d;
                const p2x = bx + (v2x / l2) * d;
                const p2y = by + (v2y / l2) * d;

                commands.push(`${i === 0 ? 'M' : 'L'} ${p1x.toFixed(2)} ${p1y.toFixed(2)}`);
                commands.push(`Q ${bx.toFixed(2)} ${by.toFixed(2)} ${p2x.toFixed(2)} ${p2y.toFixed(2)}`);
            }

            commands.push('Z');
            return commands.join(' ');
        })
        .join(' ');
}

const DIGIT_PATHS: Record<string, string> = Object.fromEntries(
    Object.entries(DIGIT_BITMAPS).map(([digit, rows]) => [digit, buildRoundedUnionPath(rows)])
);

/** 2×2 错位海报排版：单字 63.6×106px，同排间距 8px，上下间距 6px，上排偏左、下排偏右各 18px */
const HOUR_SLOTS: readonly (readonly [number, number])[] = [
    [34.4, 11],
    [106, 11],
];

const MINUTE_SLOTS: readonly (readonly [number, number])[] = [
    [70.4, 123],
    [142, 123],
];

function renderDigitLayer(digits: readonly string[], slots: readonly (readonly [number, number])[]) {
    return digits.map((digit, index) => {
        const [x, y] = slots[index];
        const d = DIGIT_PATHS[digit] ?? DIGIT_PATHS['0'];
        return (
            <path
                key={index}
                d={d}
                fillRule="evenodd"
                transform={`translate(${x}, ${y})`}
            />
        );
    });
}

export function PosterClockWidget({ scale = 1, preview = false }: { scale?: number; preview?: boolean }) {
    const { t } = useLanguage();
    const now = useWidgetMinute(preview);

    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const hourDigits = [hours[0], hours[1]];
    const minuteDigits = [minutes[0], minutes[1]];
    const time = `${hours}:${minutes}`;

    return (
        <WidgetFrame scale={scale} preview={preview} tone="posterClock" label={t.settings.posterClockWidget}>
            <time dateTime={time} className={styles.posterClockStage}>
                <span className={styles.flipAccessibleTime}>{time}</span>
                <svg
                    className={styles.posterClockSvg}
                    viewBox="0 0 240 240"
                    aria-hidden="true"
                >
                    <g
                        className={styles.posterClockHalo}
                        strokeWidth={HALO_STROKE}
                        strokeLinejoin="round"
                    >
                        {renderDigitLayer(hourDigits, HOUR_SLOTS)}
                        {renderDigitLayer(minuteDigits, MINUTE_SLOTS)}
                    </g>
                    <g className={styles.posterClockHour}>
                        {renderDigitLayer(hourDigits, HOUR_SLOTS)}
                    </g>
                    <g className={styles.posterClockMinute}>
                        {renderDigitLayer(minuteDigits, MINUTE_SLOTS)}
                    </g>
                </svg>
            </time>
        </WidgetFrame>
    );
}
