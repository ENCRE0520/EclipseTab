export interface GradientStop {
    readonly color: string;
    /** 垂直位置：0 表示顶部，100 表示底部 */
    readonly position: number;
}

/**
 * 向上微隆的弧形渐变几何参数：
 * 将椭圆中心置于视口下方 (50%, 260%)，使色带在画面中央自然向上隆起约 9%–14%，
 * 两侧轻微下垂，形成类似地平线的柔和弧度。
 */
const ARCH_ELLIPSE_WIDTH = 195;
const ARCH_ELLIPSE_HEIGHT = 260;
const ARCH_CENTER_Y = 260;
const ARCH_RADIAL_BOTTOM = ((ARCH_CENTER_Y - 100) / ARCH_ELLIPSE_HEIGHT) * 100;
const ARCH_RADIAL_SPAN = 100 - ARCH_RADIAL_BOTTOM;

const formatStopPercent = (value: number): string => `${Number(value.toFixed(2))}%`;

/**
 * 将「从上 (0%) 到下 (100%)」的色标数组转换为中间微微向上隆起的弧形径向渐变。
 */
export const createArchedGradient = (stops: readonly GradientStop[]): string => {
    const radialStops = [...stops]
        .sort((a, b) => b.position - a.position)
        .map(({ color, position }) => {
            const clamped = Math.min(100, Math.max(0, position));
            const radialPercent = 100 - (clamped / 100) * ARCH_RADIAL_SPAN;
            return `${color} ${formatStopPercent(radialPercent)}`;
        });

    return `radial-gradient(ellipse ${ARCH_ELLIPSE_WIDTH}% ${ARCH_ELLIPSE_HEIGHT}% at 50% ${ARCH_CENTER_Y}%, ${radialStops.join(', ')})`;
};

interface TimeOfDayKeyframe {
    /** 24 小时制小数时间，例如 6.5 表示 06:30 */
    readonly hour: number;
    /** 从上 (0%) 到下 (100%) 的 6 个色标，需为 6 位 #RRGGBB */
    readonly colors: readonly [string, string, string, string, string, string];
}

const DEFAULT_GRADIENT_STOP_POSITIONS = [0, 22, 46, 68, 85, 100] as const;

const TIME_OF_DAY_KEYFRAMES: readonly TimeOfDayKeyframe[] = [
    // 深夜 (00:00) — 经典深邃夜空蓝
    { hour: 0, colors: ['#01040F', '#07132E', '#183163', '#36588E', '#5E7CA8', '#7E97BA'] },
    // 凌晨 (03:30) — 黎明前的静谧夜空
    { hour: 3.5, colors: ['#01040F', '#07132E', '#183163', '#36588E', '#5E7CA8', '#7E97BA'] },
    // 拂晓过渡 (05:00) — 地平线初现柔和微光，由冷夜过渡到清晨
    { hour: 5, colors: ['#01040E', '#07132E', '#1B376E', '#4D73AD', '#9EB2CF', '#DFC8BA'] },
    // 清晨 (06:30) — 深邃天顶、层次钴蓝、柔和雾白过渡至暖杏奶油地平线
    { hour: 6.5, colors: ['#020612', '#0B1C3D', '#2A5298', '#7BA4DB', '#E4D7DA', '#FDD3B0'] },
    // 日出 / 早晨过渡 (08:30) — 顶部暗蓝逐渐抬亮，底部泛起明亮暖黄晨光
    { hour: 8.5, colors: ['#18427D', '#2F68AA', '#5B94CF', '#98C0E6', '#DCE2E6', '#F8E2AC'] },
    // 上午过渡 (10:30) — 暖意褪去，转为清澈沉稳的晴空蓝
    { hour: 10.5, colors: ['#1F5699', '#3B78BC', '#6A9FD4', '#9BC2E8', '#C6DEF2', '#E2EEF8'] },
    // 正午 / 白天 (13:00) — 明朗通透但不刺眼的晴空蓝
    { hour: 13, colors: ['#2662AC', '#4584C8', '#74ACE0', '#A4CCF0', '#CCE2F6', '#E4F0FA'] },
    // 午后过渡 (15:30) — 天色微微沉静，地平线浮现柔和暖意
    { hour: 15.5, colors: ['#225799', '#417AB8', '#6FA0D4', '#A4C2E2', '#D4D9E4', '#EEDAC8'] },
    // 金色时刻过渡 (17:00) — 落日前夕，由晴蓝渐变为暖桃金霞
    { hour: 17, colors: ['#18356E', '#355C9E', '#6989C2', '#B8B4CF', '#EBC3BD', '#F9B99F'] },
    // 傍晚 / 晚霞 (18:15) — 暮蓝天幕下，底部泛起柔和霞粉
    { hour: 18.25, colors: ['#0B1636', '#23386E', '#52649E', '#9B8BB5', '#DCA2B6', '#F5A4BA'] },
    // 蓝调时刻过渡 (19:30) — 提亮后的蓝调暮色，天际保留柔和淡紫粉余晖
    { hour: 19.5, colors: ['#091433', '#1A2F63', '#3B5694', '#707EB0', '#A88EB0', '#CE9AB3'] },
    // 初夜过渡 (20:45) — 沉静深蓝初夜
    { hour: 20.75, colors: ['#00020A', '#040B1F', '#0D2047', '#22437A', '#43679B', '#6B8BB8'] },
    // 夜晚 (22:30) — 回归经典深夜蓝
    { hour: 22.5, colors: ['#01040F', '#07132E', '#183163', '#36588E', '#5E7CA8', '#7E97BA'] },
];

const parseHexColor = (hex: string): [number, number, number] => {
    const clean = hex.startsWith('#') ? hex.slice(1) : hex;
    return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
    ];
};

const toHexChannel = (value: number): string =>
    Math.round(Math.min(255, Math.max(0, value)))
        .toString(16)
        .padStart(2, '0');

const interpolateHexColor = (fromHex: string, toHex: string, ratio: number): string => {
    const [r1, g1, b1] = parseHexColor(fromHex);
    const [r2, g2, b2] = parseHexColor(toHex);
    return `#${toHexChannel(r1 + (r2 - r1) * ratio)}${toHexChannel(g1 + (g2 - g1) * ratio)}${toHexChannel(b1 + (b2 - b1) * ratio)}`;
};

export const SKY_TIME_PRESETS = {
    midnight: 0,
    predawn: 5,
    dawn: 6.5,
    morning: 8.5,
    forenoon: 10.5,
    day: 13,
    afternoon: 15.5,
    golden: 17,
    dusk: 18.25,
    twilight: 19.5,
    evening: 20.75,
    night: 22.5,
} as const;

export type SkyTimePresetName = keyof typeof SKY_TIME_PRESETS;

/** 设置面板默认色块点击循环的时段模式 */
export const SKY_TIME_LOCK_MODES = [
    'auto',
    'dawn',
    'morning',
    'day',
    'golden',
    'dusk',
    'twilight',
    'night',
] as const;

export type SkyTimeMode = typeof SKY_TIME_LOCK_MODES[number];

export const SKY_TIME_MODE_LABELS: Record<SkyTimeMode, { readonly zh: string; readonly en: string }> = {
    auto: { zh: '自动', en: 'Auto' },
    dawn: { zh: '清晨', en: 'Dawn' },
    morning: { zh: '晨光', en: 'Morning' },
    day: { zh: '白天', en: 'Day' },
    golden: { zh: '黄昏', en: 'Golden' },
    dusk: { zh: '傍晚', en: 'Dusk' },
    twilight: { zh: '暮色', en: 'Twilight' },
    night: { zh: '夜晚', en: 'Night' },
};

export const isSkyTimeMode = (value: unknown): value is SkyTimeMode =>
    typeof value === 'string' && (SKY_TIME_LOCK_MODES as readonly string[]).includes(value);

export const getNextSkyTimeMode = (current: SkyTimeMode): SkyTimeMode => {
    const index = SKY_TIME_LOCK_MODES.indexOf(current);
    return SKY_TIME_LOCK_MODES[(index + 1) % SKY_TIME_LOCK_MODES.length];
};

export const getSkyGradientForMode = (mode: SkyTimeMode, date: Date = new Date()): string => {
    if (mode === 'auto') {
        return getTimeOfDayDefaultGradient(date);
    }
    return getTimeOfDayDefaultGradient(SKY_TIME_PRESETS[mode]);
};

export const parseDebugSkyHour = (input: string | number | null | undefined): number | null => {
    if (input === null || input === undefined || input === '') return null;
    if (typeof input === 'number') {
        return Number.isFinite(input) ? ((input % 24) + 24) % 24 : null;
    }
    const normalized = input.trim().toLowerCase();
    if (normalized in SKY_TIME_PRESETS) {
        return SKY_TIME_PRESETS[normalized as SkyTimePresetName];
    }
    const numeric = Number(normalized);
    return Number.isFinite(numeric) ? ((numeric % 24) + 24) % 24 : null;
};

/**
 * 根据给定时间（Date 或 0–24 小数小时）计算默认天空的 6 个平滑插值色标（从天顶 0% 到地平线 100%）。
 */
export const getTimeOfDaySkyColors = (
    dateOrHour: Date | number = new Date(),
): readonly [string, string, string, string, string, string] => {
    const currentHour = typeof dateOrHour === 'number'
        ? ((dateOrHour % 24) + 24) % 24
        : dateOrHour.getHours() + dateOrHour.getMinutes() / 60;

    let prev = TIME_OF_DAY_KEYFRAMES[TIME_OF_DAY_KEYFRAMES.length - 1];
    let next = TIME_OF_DAY_KEYFRAMES[0];
    let prevHour = prev.hour;
    let nextHour = next.hour + 24;

    for (let i = 0; i < TIME_OF_DAY_KEYFRAMES.length - 1; i++) {
        const start = TIME_OF_DAY_KEYFRAMES[i];
        const end = TIME_OF_DAY_KEYFRAMES[i + 1];
        if (currentHour >= start.hour && currentHour < end.hour) {
            prev = start;
            next = end;
            prevHour = start.hour;
            nextHour = end.hour;
            break;
        }
    }

    const span = nextHour - prevHour;
    const rawProgress = span > 0 ? (currentHour - prevHour) / span : 0;
    const clampedProgress = Math.min(1, Math.max(0, rawProgress));
    const smoothProgress = clampedProgress * clampedProgress * (3 - 2 * clampedProgress);

    return [
        interpolateHexColor(prev.colors[0], next.colors[0], smoothProgress),
        interpolateHexColor(prev.colors[1], next.colors[1], smoothProgress),
        interpolateHexColor(prev.colors[2], next.colors[2], smoothProgress),
        interpolateHexColor(prev.colors[3], next.colors[3], smoothProgress),
        interpolateHexColor(prev.colors[4], next.colors[4], smoothProgress),
        interpolateHexColor(prev.colors[5], next.colors[5], smoothProgress),
    ];
};

export const getSkyColorsForMode = (
    mode: SkyTimeMode,
    date: Date = new Date(),
): readonly [string, string, string, string, string, string] => {
    if (mode === 'auto') {
        return getTimeOfDaySkyColors(date);
    }
    return getTimeOfDaySkyColors(SKY_TIME_PRESETS[mode]);
};

/**
 * 根据给定时间（Date 或 0–24 小数小时）生成默认模糊主题的动态弧形渐变背景。
 * 各时段之间通过 smoothstep 平滑插值，避免整点跳变。
 */
export const getTimeOfDayDefaultGradient = (dateOrHour: Date | number = new Date()): string => {
    const colors = getTimeOfDaySkyColors(dateOrHour);
    const stops: GradientStop[] = DEFAULT_GRADIENT_STOP_POSITIONS.map((position, index) => ({
        position,
        color: colors[index],
    }));

    return createArchedGradient(stops);
};

export const GRADIENT_PRESETS = [
    {
        id: 'theme-default',
        name: '默认',
        nameEn: 'Default',
        gradient: '#F3F3F3', // 浅色主题默认值；模糊主题默认使用按时段动态计算的弧形渐变
        solid: '#F3F3F3',    // 在组件逻辑中将针对深色主题重写为 #404040
    },
    {
        id: 'gradient-1',
        name: '粉',
        nameEn: 'Pink',
        gradient: createArchedGradient([
            { color: '#fbc2eb', position: 0 },
            { color: '#a18cd1', position: 100 },
        ]),
        solid: '#FFF5F7',
        solidDark: '#5C444C',
    },
    {
        id: 'gradient-2',
        name: '蓝',
        nameEn: 'Blue',
        gradient: createArchedGradient([
            { color: '#a6c1ee', position: 0 },
            { color: '#fbc2eb', position: 100 },
        ]),
        solid: '#F5F9FF',
        solidDark: '#374151',
    },
    {
        id: 'gradient-3',
        name: '绿',
        nameEn: 'Green',
        gradient: createArchedGradient([
            { color: '#014108ff', position: 0 },
            { color: '#b8cf81ff', position: 100 },
        ]),
        solid: '#F1F6EF',
        solidDark: '#354F3F',
    },
    {
        id: 'gradient-4',
        name: '灰',
        nameEn: 'Grey',
        gradient: createArchedGradient([
            { color: '#bac8e0', position: 0 },
            { color: '#6a85b6', position: 100 },
        ]),
        solid: '#F8FAFC',
        solidDark: '#4B5563',
    },
    {
        id: 'gradient-5',
        name: '紫',
        nameEn: 'Purple',
        gradient: createArchedGradient([
            { color: '#b5aee4', position: 0 },
            { color: '#a2a1dc', position: 13 },
            { color: '#9795d4', position: 25 },
            { color: '#8389c7', position: 38 },
            { color: '#7e7ebb', position: 50 },
            { color: '#7474b0', position: 63 },
            { color: '#65689f', position: 75 },
            { color: '#585e92', position: 88 },
            { color: '#505285', position: 100 },
        ]),
        solid: '#F9F5FF',
        solidDark: '#4C3E5C',
    },
    {
        id: 'gradient-6',
        name: '褐',
        nameEn: 'Brown',
        gradient: createArchedGradient([
            { color: '#e6dee9', position: 0 },
            { color: '#bdc2e8', position: 99 },
            { color: '#bdc2e8', position: 100 },
        ]),
        solid: '#EAE6DB',
        solidDark: '#5C4D44',
    },
    {
        id: 'gradient-7',
        name: '橙',
        nameEn: 'Orange',
        gradient: createArchedGradient([
            { color: '#323232', position: 0 },
            { color: '#3F3F3F', position: 40 },
            { color: '#242424', position: 100 },
        ]),
        solid: '#F2E8DF',
        solidDark: '#5C493D',
    },
    {
        id: 'gradient-8',
        name: '靛',
        nameEn: 'Indigo',
        gradient: createArchedGradient([
            { color: '#a2b6df', position: 0 },
            { color: '#0c3483', position: 100 },
        ]),
        solid: '#F5F7FF',
        solidDark: '#3F3F7F',
    },
    {
        id: 'gradient-9',
        name: '黑',
        nameEn: 'Black',
        gradient: createArchedGradient([
            { color: '#473B7B', position: 0 },
            { color: '#3584A7', position: 51 },
            { color: '#30D2BE', position: 100 },
        ]),
        solid: '#323232',
        solidDark: '#121212',
    },
] as const;

export interface GradientPreset {
    readonly id: string;
    readonly name: string;
    readonly nameEn: string;
    readonly gradient: string;
    readonly solid: string;
    readonly solidDark?: string;
    readonly blendMode?: string;
}

export type GradientPresetType = typeof GRADIENT_PRESETS[number];
