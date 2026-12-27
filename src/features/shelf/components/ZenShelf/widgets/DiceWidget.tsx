import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/shared/context/LanguageContext';
import { WidgetFrame, WIDGET_SIZE } from './WidgetFrame';
import styles from './Widgets.module.css';

export type DiceFace = 1 | 2 | 3 | 4 | 5 | 6;

interface DiceValue {
    value: DiceFace;
}

interface Quat {
    w: number;
    x: number;
    y: number;
    z: number;
}

interface Vec3 {
    x: number;
    y: number;
    z: number;
}

interface RGBA {
    r: number;
    g: number;
    b: number;
    a: number;
}

interface DicePalette {
    face: RGBA;
    pip: RGBA;
}

const PRESS_MS = 65;
const AIRBORNE_MS = 660;
const SETTLE_MS = 220;
const TOTAL_MS = PRESS_MS + AIRBORNE_MS + SETTLE_MS;
const PEAK_SCALE_BOOST = 0.28;
const PEAK_LIFT_PX = 14;

const DICE_SIZE = 112;
const HALF = DICE_SIZE / 2; // 56
const CORNER_R = 16;
const INNER_H = HALF - CORNER_R; // 40
const FACE_BLEED = 0.8; // 消除相邻 3D 面之间的亚像素接缝
const PERSPECTIVE = 720;
const PIP_OFFSET = 26;
const PIP_RADIUS = 8.5;
const PIP_ONE_RADIUS = 13.5;

// 顶前向微偏光照方向，提供干净的纯平 MG 面色阶区分
const LIGHT_DIR: Vec3 = { x: 0.18, y: -0.34, z: 0.923 };

const easeOutPower = (t: number, power = 2.5) => 1 - Math.pow(1 - t, power);

const quatFromAxisAngle = (ax: number, ay: number, az: number, rad: number): Quat => {
    const len = Math.hypot(ax, ay, az) || 1;
    const half = rad * 0.5;
    const s = Math.sin(half) / len;
    return { w: Math.cos(half), x: ax * s, y: ay * s, z: az * s };
};

const quatMul = (a: Quat, b: Quat): Quat => ({
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});

const quatNormalize = (q: Quat): Quat => {
    const len = Math.hypot(q.w, q.x, q.y, q.z) || 1;
    return { w: q.w / len, x: q.x / len, y: q.y / len, z: q.z / len };
};

const quatSlerp = (a: Quat, b: Quat, t: number): Quat => {
    let dot = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
    let bx = b.x;
    let by = b.y;
    let bz = b.z;
    let bw = b.w;
    if (dot < 0) {
        dot = -dot;
        bw = -bw;
        bx = -bx;
        by = -by;
        bz = -bz;
    }
    if (dot > 0.9995) {
        return quatNormalize({
            w: a.w + (bw - a.w) * t,
            x: a.x + (bx - a.x) * t,
            y: a.y + (by - a.y) * t,
            z: a.z + (bz - a.z) * t,
        });
    }
    const theta = Math.acos(Math.min(1, dot));
    const sinTheta = Math.sin(theta);
    const wa = Math.sin((1 - t) * theta) / sinTheta;
    const wb = Math.sin(t * theta) / sinTheta;
    return {
        w: a.w * wa + bw * wb,
        x: a.x * wa + bx * wb,
        y: a.y * wa + by * wb,
        z: a.z * wa + bz * wb,
    };
};

const quatToMat3 = (q: Quat) => {
    const { w, x, y, z } = q;
    const xx = x * x;
    const yy = y * y;
    const zz = z * z;
    const xy = x * y;
    const xz = x * z;
    const yz = y * z;
    const wx = w * x;
    const wy = w * y;
    const wz = w * z;

    return {
        m00: 1 - 2 * (yy + zz),
        m01: 2 * (xy - wz),
        m02: 2 * (xz + wy),
        m10: 2 * (xy + wz),
        m11: 1 - 2 * (xx + zz),
        m12: 2 * (yz - wx),
        m20: 2 * (xz - wy),
        m21: 2 * (yz + wx),
        m22: 1 - 2 * (xx + yy),
    };
};

const FACE_TARGET_QUATS: Record<DiceFace, Quat> = {
    1: quatFromAxisAngle(0, 1, 0, 0),
    2: quatFromAxisAngle(0, 1, 0, -Math.PI / 2),
    3: quatFromAxisAngle(1, 0, 0, -Math.PI / 2),
    4: quatFromAxisAngle(1, 0, 0, Math.PI / 2),
    5: quatFromAxisAngle(0, 1, 0, Math.PI / 2),
    6: quatFromAxisAngle(0, 1, 0, Math.PI),
};

const FACE_DEFS: Array<{
    face: DiceFace;
    normal: Vec3;
    uAxis: Vec3;
    vAxis: Vec3;
    pips: Array<[number, number]>;
}> = [
    {
        face: 1,
        normal: { x: 0, y: 0, z: 1 },
        uAxis: { x: 1, y: 0, z: 0 },
        vAxis: { x: 0, y: 1, z: 0 },
        pips: [[0, 0]],
    },
    {
        face: 2,
        normal: { x: 1, y: 0, z: 0 },
        uAxis: { x: 0, y: 0, z: -1 },
        vAxis: { x: 0, y: 1, z: 0 },
        pips: [[PIP_OFFSET, -PIP_OFFSET], [-PIP_OFFSET, PIP_OFFSET]],
    },
    {
        face: 3,
        normal: { x: 0, y: -1, z: 0 },
        uAxis: { x: 1, y: 0, z: 0 },
        vAxis: { x: 0, y: 0, z: 1 },
        pips: [[PIP_OFFSET, -PIP_OFFSET], [0, 0], [-PIP_OFFSET, PIP_OFFSET]],
    },
    {
        face: 4,
        normal: { x: 0, y: 1, z: 0 },
        uAxis: { x: 1, y: 0, z: 0 },
        vAxis: { x: 0, y: 0, z: -1 },
        pips: [
            [-PIP_OFFSET, -PIP_OFFSET],
            [PIP_OFFSET, -PIP_OFFSET],
            [-PIP_OFFSET, PIP_OFFSET],
            [PIP_OFFSET, PIP_OFFSET],
        ],
    },
    {
        face: 5,
        normal: { x: -1, y: 0, z: 0 },
        uAxis: { x: 0, y: 0, z: 1 },
        vAxis: { x: 0, y: 1, z: 0 },
        pips: [
            [-PIP_OFFSET, -PIP_OFFSET],
            [PIP_OFFSET, -PIP_OFFSET],
            [0, 0],
            [-PIP_OFFSET, PIP_OFFSET],
            [PIP_OFFSET, PIP_OFFSET],
        ],
    },
    {
        face: 6,
        normal: { x: 0, y: 0, z: -1 },
        uAxis: { x: -1, y: 0, z: 0 },
        vAxis: { x: 0, y: 1, z: 0 },
        pips: [
            [-PIP_OFFSET, -PIP_OFFSET],
            [PIP_OFFSET, -PIP_OFFSET],
            [-PIP_OFFSET, 0],
            [PIP_OFFSET, 0],
            [-PIP_OFFSET, PIP_OFFSET],
            [PIP_OFFSET, PIP_OFFSET],
        ],
    },
];

// 内核立方体 8 个顶点（用于精确计算圆角立方体 3D 剪裁轮廓）
const INNER_CUBE_VERTICES: Vec3[] = [
    { x: -INNER_H, y: -INNER_H, z: -INNER_H },
    { x: INNER_H, y: -INNER_H, z: -INNER_H },
    { x: -INNER_H, y: INNER_H, z: -INNER_H },
    { x: INNER_H, y: INNER_H, z: -INNER_H },
    { x: -INNER_H, y: -INNER_H, z: INNER_H },
    { x: INNER_H, y: -INNER_H, z: INNER_H },
    { x: -INNER_H, y: INNER_H, z: INNER_H },
    { x: INNER_H, y: INNER_H, z: INNER_H },
];

const FULL_FACE_CORNERS: Array<[number, number]> = [
    [-(HALF + FACE_BLEED), -(HALF + FACE_BLEED)],
    [HALF + FACE_BLEED, -(HALF + FACE_BLEED)],
    [HALF + FACE_BLEED, HALF + FACE_BLEED],
    [-(HALF + FACE_BLEED), HALF + FACE_BLEED],
];

const CIRCLE_SEGMENTS = 16;
const UNIT_CIRCLE: Array<[number, number]> = Array.from({ length: CIRCLE_SEGMENTS }, (_, i) => {
    const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
    return [Math.cos(a), Math.sin(a)];
});

const convexHull2D = <T extends { x: number; y: number }>(pts: T[]): T[] => {
    const sorted = [...pts].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
    const cross = (o: T, a: T, b: T) =>
        (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower: T[] = [];
    for (const p of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
            lower.pop();
        }
        lower.push(p);
    }
    const upper: T[] = [];
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
        const p = sorted[i];
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
            upper.pop();
        }
        upper.push(p);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
};

// 将顺时针凸包向外平滑扩展 r，生成精确的圆角剪裁路径（无外框、无接缝）
const traceRoundedHullPath = (ctx: CanvasRenderingContext2D, hull: Array<{ x: number; y: number }>, r: number) => {
    const n = hull.length;
    if (n < 3) return;
    const edgeAngles: number[] = [];
    for (let i = 0; i < n; i += 1) {
        const curr = hull[i];
        const next = hull[(i + 1) % n];
        const dx = next.x - curr.x;
        const dy = next.y - curr.y;
        // 屏幕坐标系（+X 右, +Y 下）顺时针凸包的外法向量为 (dy, -dx)
        edgeAngles.push(Math.atan2(-dx, dy));
    }
    ctx.beginPath();
    for (let i = 0; i < n; i += 1) {
        const v = hull[i];
        const startAngle = edgeAngles[(i - 1 + n) % n];
        const endAngle = edgeAngles[i];
        ctx.arc(v.x, v.y, r, startAngle, endAngle, false);
    }
    ctx.closePath();
};

let colorProbeCtx: CanvasRenderingContext2D | null = null;
const resolveCssColor = (raw: string, fallback: RGBA): RGBA => {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    if (!colorProbeCtx) {
        const probe = document.createElement('canvas');
        probe.width = 1;
        probe.height = 1;
        colorProbeCtx = probe.getContext('2d', { willReadFrequently: true });
    }
    if (!colorProbeCtx) return fallback;
    colorProbeCtx.clearRect(0, 0, 1, 1);
    colorProbeCtx.fillStyle = trimmed;
    colorProbeCtx.fillRect(0, 0, 1, 1);
    const d = colorProbeCtx.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
};

const shadedRgb = (c: RGBA, factor: number) => {
    const r = Math.max(0, Math.min(255, Math.round(c.r * factor)));
    const g = Math.max(0, Math.min(255, Math.round(c.g * factor)));
    const b = Math.max(0, Math.min(255, Math.round(c.b * factor)));
    return `rgb(${r}, ${g}, ${b})`;
};

const DEFAULT_PALETTE: DicePalette = {
    face: { r: 255, g: 255, b: 255, a: 1 },
    pip: { r: 28, g: 28, b: 30, a: 1 },
};

const isValidDiceFace = (n: unknown): n is DiceFace =>
    n === 1 || n === 2 || n === 3 || n === 4 || n === 5 || n === 6;

const renderDiceFrame = (
    ctx: CanvasRenderingContext2D,
    offscreen: HTMLCanvasElement,
    dpr: number,
    palette: DicePalette,
    q: Quat,
    transform: { tx: number; ty: number; scale: number; shadeWeight: number },
) => {
    const pixelSize = Math.round(WIDGET_SIZE * dpr);
    if (offscreen.width !== pixelSize || offscreen.height !== pixelSize) {
        offscreen.width = pixelSize;
        offscreen.height = pixelSize;
    }

    // 统一静止与运动态的 3D 投影基准：在 z = +INNER_H 处缩放为 1，使正面静止时精确等于 DICE_SIZE (112px)
    const m = quatToMat3(q);
    const project = (x: number, y: number, z: number) => {
        const s = (PERSPECTIVE - INNER_H) / (PERSPECTIVE - z);
        return { x: x * s, y: y * s, z, s };
    };
    const rotate = (v: Vec3): Vec3 => ({
        x: m.m00 * v.x + m.m01 * v.y + m.m02 * v.z,
        y: m.m10 * v.x + m.m11 * v.y + m.m12 * v.z,
        z: m.m20 * v.x + m.m21 * v.y + m.m22 * v.z,
    });

    // 收集所有透视可见的骰面，按深度从远到近绘制
    const visibleFaces = FACE_DEFS
        .map(faceDef => {
            const n = rotate(faceDef.normal);
            return { faceDef, n };
        })
        .filter(({ n }) => n.z * PERSPECTIVE - HALF > -1)
        .sort((a, b) => a.n.z - b.n.z);

    // 单面纯平态（静止或按压）：直接单次绘制，避免半透明主题下多余离屏合成
    const isSingleFlatFace = visibleFaces.length === 1 && transform.shadeWeight < 0.001;
    const useOffscreen = palette.face.a < 0.995 && !isSingleFlatFace;
    const targetCtx = useOffscreen ? offscreen.getContext('2d') : ctx;
    if (!targetCtx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixelSize, pixelSize);

    if (useOffscreen) {
        targetCtx.setTransform(1, 0, 0, 1, 0, 0);
        targetCtx.clearRect(0, 0, pixelSize, pixelSize);
    }

    targetCtx.save();
    targetCtx.scale(dpr, dpr);
    targetCtx.translate(WIDGET_SIZE / 2 + transform.tx, WIDGET_SIZE / 2 + transform.ty);
    targetCtx.scale(transform.scale, transform.scale);

    const projectedInner = INNER_CUBE_VERTICES.map(v => {
        const r = rotate(v);
        return project(r.x, r.y, r.z);
    });
    const hull = convexHull2D(projectedInner);
    const avgScale = hull.reduce((sum, p) => sum + p.s, 0) / (hull.length || 1);
    const clipRadius = CORNER_R * avgScale;

    if (hull.length >= 3) {
        traceRoundedHullPath(targetCtx, hull, clipRadius);
        targetCtx.clip();
        targetCtx.fillStyle = isSingleFlatFace
            ? `rgba(${palette.face.r}, ${palette.face.g}, ${palette.face.b}, ${palette.face.a})`
            : shadedRgb(palette.face, 1);
        targetCtx.fill();
    }

    for (const { faceDef, n } of visibleFaces) {
        const uAxis = rotate(faceDef.uAxis);
        const vAxis = rotate(faceDef.vAxis);
        const centerX = n.x * HALF;
        const centerY = n.y * HALF;
        const centerZ = n.z * HALF;

        const ndotl = Math.max(0, Math.min(1, n.x * LIGHT_DIR.x + n.y * LIGHT_DIR.y + n.z * LIGHT_DIR.z));

        if (!isSingleFlatFace) {
            const faceShade = 1 + ((0.85 + 0.16 * ndotl) - 1) * transform.shadeWeight;
            targetCtx.fillStyle = shadedRgb(palette.face, faceShade);

            targetCtx.beginPath();
            for (let i = 0; i < FULL_FACE_CORNERS.length; i += 1) {
                const [lu, lv] = FULL_FACE_CORNERS[i];
                const px = centerX + uAxis.x * lu + vAxis.x * lv;
                const py = centerY + uAxis.y * lu + vAxis.y * lv;
                const pz = centerZ + uAxis.z * lu + vAxis.z * lv;
                const p = project(px, py, pz);
                if (i === 0) targetCtx.moveTo(p.x, p.y);
                else targetCtx.lineTo(p.x, p.y);
            }
            targetCtx.closePath();
            targetCtx.fill();
        }

        const pipR = faceDef.face === 1 ? PIP_ONE_RADIUS : PIP_RADIUS;
        const pipShade = 1 + ((0.90 + 0.10 * ndotl) - 1) * transform.shadeWeight;
        targetCtx.fillStyle = isSingleFlatFace
            ? `rgba(${palette.pip.r}, ${palette.pip.g}, ${palette.pip.b}, ${palette.pip.a})`
            : shadedRgb(palette.pip, pipShade);

        for (const [pu, pv] of faceDef.pips) {
            targetCtx.beginPath();
            for (let i = 0; i < UNIT_CIRCLE.length; i += 1) {
                const [cx, cy] = UNIT_CIRCLE[i];
                const lu = pu + cx * pipR;
                const lv = pv + cy * pipR;
                const px = centerX + uAxis.x * lu + vAxis.x * lv;
                const py = centerY + uAxis.y * lu + vAxis.y * lv;
                const pz = centerZ + uAxis.z * lu + vAxis.z * lv;
                const p = project(px, py, pz);
                if (i === 0) targetCtx.moveTo(p.x, p.y);
                else targetCtx.lineTo(p.x, p.y);
            }
            targetCtx.closePath();
            targetCtx.fill();
        }
    }

    targetCtx.restore();

    if (useOffscreen) {
        ctx.save();
        ctx.globalAlpha = palette.face.a;
        ctx.drawImage(offscreen, 0, 0);
        ctx.restore();
    }
};

export function DiceWidget({
    scale = 1,
    preview = false,
    value,
    onChange,
}: {
    scale?: number;
    preview?: boolean;
    value?: DiceValue;
    onChange?: (next: DiceValue) => void;
}) {
    const { language, t } = useLanguage();
    const zh = language === 'zh';

    const committedValue: DiceFace = isValidDiceFace(value?.value) ? value.value : 5;
    const [statusValue, setStatusValue] = useState<DiceFace>(committedValue);
    const [isRolling, setIsRolling] = useState(false);

    const stageRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const offscreenRef = useRef<HTMLCanvasElement | null>(null);
    const paletteRef = useRef<DicePalette>(DEFAULT_PALETTE);
    const rafRef = useRef<number | null>(null);
    const faceRef = useRef<DiceFace>(committedValue);
    const isRollingRef = useRef(false);

    const getRenderDpr = useCallback(() => {
        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        return Math.min(3, Math.max(1.5, dpr * Math.max(1, scale)));
    }, [scale]);

    const readPalette = useCallback(() => {
        const el = stageRef.current;
        if (!el) return;
        const cs = getComputedStyle(el);
        paletteRef.current = {
            face: resolveCssColor(cs.getPropertyValue('--dice-face'), DEFAULT_PALETTE.face),
            pip: resolveCssColor(cs.getPropertyValue('--dice-pip'), DEFAULT_PALETTE.pip),
        };
    }, []);

    const drawRest = useCallback((face: DiceFace) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        if (!offscreenRef.current) offscreenRef.current = document.createElement('canvas');
        const dpr = getRenderDpr();
        const px = Math.round(WIDGET_SIZE * dpr);
        if (canvas.width !== px || canvas.height !== px) {
            canvas.width = px;
            canvas.height = px;
        }
        renderDiceFrame(ctx, offscreenRef.current, dpr, paletteRef.current, FACE_TARGET_QUATS[face], {
            tx: 0,
            ty: 0,
            scale: 1,
            shadeWeight: 0,
        });
    }, [getRenderDpr]);

    // 监听主题切换并重绘
    useEffect(() => {
        readPalette();
        if (!isRollingRef.current) drawRest(faceRef.current);

        const observer = new MutationObserver(() => {
            readPalette();
            if (!isRollingRef.current) drawRest(faceRef.current);
        });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        return () => observer.disconnect();
    }, [drawRest, readPalette]);

    // 同步外部持久化状态（加载/同步/恢复）
    useEffect(() => {
        if (!isRolling) {
            faceRef.current = committedValue;
            setStatusValue(committedValue);
            drawRest(committedValue);
        }
    }, [committedValue, drawRest, isRolling]);

    useEffect(() => {
        return () => {
            if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        };
    }, []);

    const handleRoll = useCallback(() => {
        if (preview || isRollingRef.current) return;

        const startFace = faceRef.current;
        const targetFace = (Math.floor(Math.random() * 6) + 1) as DiceFace;
        const startQuat = FACE_TARGET_QUATS[startFace];
        const targetQuat = FACE_TARGET_QUATS[targetFace];

        readPalette();

        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reducedMotion) {
            faceRef.current = targetFace;
            setStatusValue(targetFace);
            drawRest(targetFace);
            onChange?.({ value: targetFace });
            return;
        }

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        if (!offscreenRef.current) offscreenRef.current = document.createElement('canvas');

        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }

        const dpr = getRenderDpr();
        const px = Math.round(WIDGET_SIZE * dpr);
        if (canvas.width !== px || canvas.height !== px) {
            canvas.width = px;
            canvas.height = px;
        }

        // 随机空间倾斜翻滚轴（XY 主翻滚 + 适量 Z 分量）
        const phi = Math.random() * Math.PI * 2;
        const spinSign = Math.random() < 0.5 ? -1 : 1;
        const spinAxisX = Math.cos(phi) * 0.9;
        const spinAxisY = Math.sin(phi) * 0.9;
        const spinAxisZ = (Math.random() < 0.5 ? -1 : 1) * (0.32 + Math.random() * 0.22);
        const totalSpinRad = spinSign * (Math.random() < 0.5 ? 2 : 3) * Math.PI * 2;

        // 正交章动轴：起止自动归零，增加真实空中摆动感
        const wobbleAxisX = -Math.sin(phi);
        const wobbleAxisY = Math.cos(phi);
        const wobbleAmp = (Math.random() < 0.5 ? -1 : 1) * 0.28;

        // 轻微水平漂移与落地微倾角
        const driftX = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 4);
        const landRockAxisX = Math.cos(phi + Math.PI * 0.5);
        const landRockAxisY = Math.sin(phi + Math.PI * 0.5);

        isRollingRef.current = true;
        setIsRolling(true);
        const startTime = performance.now();
        let landedTriggered = false;

        const step = (now: number) => {
            const elapsed = now - startTime;
            const offscreen = offscreenRef.current!;

            if (elapsed < PRESS_MS) {
                const u = elapsed / PRESS_MS;
                const pressScale = 1 - 0.09 * Math.sin(u * Math.PI * 0.5);
                renderDiceFrame(ctx, offscreen, dpr, paletteRef.current, startQuat, {
                    tx: 0,
                    ty: 0,
                    scale: pressScale,
                    shadeWeight: 0,
                });
                rafRef.current = requestAnimationFrame(step);
                return;
            }

            if (elapsed < PRESS_MS + AIRBORNE_MS) {
                const u = (elapsed - PRESS_MS) / AIRBORNE_MS;
                const heightNorm = Math.pow(Math.sin(u * Math.PI), 0.85);
                const launchBlend = Math.min(1, u / 0.10);
                const baseScale = 0.91 + 0.09 * launchBlend;
                const zoomScale = baseScale + PEAK_SCALE_BOOST * heightNorm;
                const liftY = -PEAK_LIFT_PX * heightNorm;
                const offsetX = driftX * Math.sin(u * Math.PI);

                const spinProgress = easeOutPower(u, 2.5);
                const qTrans = quatSlerp(startQuat, targetQuat, spinProgress);
                const qSpin = quatFromAxisAngle(spinAxisX, spinAxisY, spinAxisZ, totalSpinRad * spinProgress);
                const wobbleRad = wobbleAmp * Math.sin(u * Math.PI) * Math.sin(u * Math.PI * 2);
                const qWobble = quatFromAxisAngle(wobbleAxisX, wobbleAxisY, 0, wobbleRad);
                const qCurrent = quatNormalize(quatMul(qWobble, quatMul(qSpin, qTrans)));

                const shadeWeight = u < 0.08 ? u / 0.08 : u > 0.84 ? (1 - u) / 0.16 : 1;

                renderDiceFrame(ctx, offscreen, dpr, paletteRef.current, qCurrent, {
                    tx: offsetX,
                    ty: liftY,
                    scale: zoomScale,
                    shadeWeight,
                });
                rafRef.current = requestAnimationFrame(step);
                return;
            }

            if (!landedTriggered) {
                landedTriggered = true;
                faceRef.current = targetFace;
                setStatusValue(targetFace);
                onChange?.({ value: targetFace });
            }

            if (elapsed < TOTAL_MS) {
                const u = (elapsed - PRESS_MS - AIRBORNE_MS) / SETTLE_MS;
                const damping = Math.exp(-7 * u);
                const settleScale = 1 - 0.07 * damping * Math.sin(u * Math.PI * 2.2);
                const rockRad = 0.08 * damping * Math.sin(u * Math.PI * 2);
                const qSettled = quatNormalize(
                    quatMul(quatFromAxisAngle(landRockAxisX, landRockAxisY, 0, rockRad), targetQuat),
                );
                const settleShade = Math.max(0, (1 - u) * 0.45);
                renderDiceFrame(ctx, offscreen, dpr, paletteRef.current, qSettled, {
                    tx: 0,
                    ty: 0,
                    scale: settleScale,
                    shadeWeight: settleShade,
                });
                rafRef.current = requestAnimationFrame(step);
                return;
            }

            drawRest(targetFace);
            rafRef.current = null;
            isRollingRef.current = false;
            setIsRolling(false);
        };

        rafRef.current = requestAnimationFrame(step);
    }, [drawRest, getRenderDpr, onChange, preview, readPalette]);

    const actionLabel = zh
        ? `${t.settings.diceWidget}，当前 ${statusValue} 点，点击掷骰子`
        : `${t.settings.diceWidget}, rolled ${statusValue}, click to roll`;

    return (
        <WidgetFrame scale={scale} preview={preview} tone="dice" label={t.settings.diceWidget}>
            <div ref={stageRef} className={styles.diceStage}>
                <canvas
                    ref={canvasRef}
                    className={styles.diceCanvas}
                    width={WIDGET_SIZE}
                    height={WIDGET_SIZE}
                    aria-hidden="true"
                />
                <button
                    type="button"
                    className={styles.diceButton}
                    onClick={handleRoll}
                    aria-label={actionLabel}
                    aria-busy={isRolling}
                />
            </div>
        </WidgetFrame>
    );
}
