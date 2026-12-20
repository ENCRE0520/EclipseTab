import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLanguage } from '@/shared/context/LanguageContext';
import { WidgetFrame } from './WidgetFrame';
import styles from './Widgets.module.css';

export type CoinSide = 'heads' | 'tails';

interface CoinValue {
    side: CoinSide;
}

const PRESS_MS = 80;
const AIRBORNE_MS = 680;
const SETTLE_MS = 220;
const TOTAL_MS = PRESS_MS + AIRBORNE_MS + SETTLE_MS;
const PEAK_SCALE_BOOST = 0.32;

const EDGE_SLICES = [-3, -2, -1, 0, 1, 2, 3];

const easeOutQuart = (t: number) => 1 - Math.pow(1 - t, 4);

const buildHeadsOuterPath = () => {
    const cx = 50;
    const cy = 50;
    const w = 11;
    const outerR = 40;
    const rOut = 4.5;
    const rIn = 4.5;
    const halfAngle = Math.PI / 5; // 36°
    const dInt = w / Math.sin(halfAngle);
    const yInt = cy - dInt * Math.cos(halfAngle);
    const yFillet = yInt - rIn / Math.tan(halfAngle);

    const rot = (x: number, y: number, deg: number): [number, number] => {
        const rad = (deg * Math.PI) / 180;
        const dx = x - cx;
        const dy = y - cy;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        return [cx + dx * c - dy * s, cy + dx * s + dy * c];
    };
    const pt = ([x, y]: [number, number]) => `${x.toFixed(2)} ${y.toFixed(2)}`;

    const commands: string[] = [];
    for (let i = 0; i < 5; i += 1) {
        const deg = i * 72;
        const nextDeg = (i + 1) * 72;

        const pLeftFilletEnd = rot(cx - w, yFillet, deg);
        const pTopLeftStart = rot(cx - w, cy - outerR + rOut, deg);
        const pTopLeftCorner = rot(cx - w, cy - outerR, deg);
        const pTopLeftEnd = rot(cx - w + rOut, cy - outerR, deg);
        const pTopRightStart = rot(cx + w - rOut, cy - outerR, deg);
        const pTopRightCorner = rot(cx + w, cy - outerR, deg);
        const pTopRightEnd = rot(cx + w, cy - outerR + rOut, deg);
        const pRightFilletStart = rot(cx + w, yFillet, deg);
        const pNextLeftFilletEnd = rot(cx - w, yFillet, nextDeg);

        if (i === 0) commands.push(`M ${pt(pLeftFilletEnd)}`);
        commands.push(
            `L ${pt(pTopLeftStart)}`,
            `Q ${pt(pTopLeftCorner)} ${pt(pTopLeftEnd)}`,
            `L ${pt(pTopRightStart)}`,
            `Q ${pt(pTopRightCorner)} ${pt(pTopRightEnd)}`,
            `L ${pt(pRightFilletStart)}`,
            `A ${rIn} ${rIn} 0 0 0 ${pt(pNextLeftFilletEnd)}`,
        );
    }
    commands.push('Z');
    return commands.join(' ');
};

const HEADS_OUTER_PATH = buildHeadsOuterPath();

function HeadsEmblem({ maskId }: { maskId: string }) {
    return (
        <svg className={styles.coinEmblem} viewBox="0 0 100 100" aria-hidden="true">
            <defs>
                {/* 五个圆角矩形底部以精确内凹圆角相连，中心负形构成正五边形 */}
                <mask id={maskId}>
                    <g transform="translate(0 0.6)">
                        <path d={HEADS_OUTER_PATH} fill="white" />
                        <polygon
                            points="58.72,38 64.11,54.58 50,64.83 35.89,54.58 41.28,38"
                            fill="black"
                            stroke="black"
                            strokeWidth="2"
                            strokeLinejoin="round"
                        />
                    </g>
                </mask>
            </defs>
            <rect width="100" height="100" fill="currentColor" mask={`url(#${maskId})`} />
        </svg>
    );
}

function TailsEmblem() {
    return (
        <svg className={styles.coinEmblem} viewBox="0 0 100 100" aria-hidden="true">
            {/* 同系列厚重圆角几何纹章（反面：四向内凹圆角印记 + 中心方孔） */}
            <path
                fillRule="evenodd"
                fill="currentColor"
                d="M 40 14 L 60 14 Q 63 14 63 17 L 63 23 C 63 32 68 37 77 37 L 83 37 Q 86 37 86 40 L 86 60 Q 86 63 83 63 L 77 63 C 68 63 63 68 63 77 L 63 83 Q 63 86 60 86 L 40 86 Q 37 86 37 83 L 37 77 C 37 68 32 63 23 63 L 17 63 Q 14 63 14 60 L 14 40 Q 14 37 17 37 L 23 37 C 32 37 37 32 37 23 L 37 17 Q 37 14 40 14 Z M 46 42.5 L 54 42.5 Q 57.5 42.5 57.5 46 L 57.5 54 Q 57.5 57.5 54 57.5 L 46 57.5 Q 42.5 57.5 42.5 54 L 42.5 46 Q 42.5 42.5 46 42.5 Z"
            />
        </svg>
    );
}

export function CoinWidget({
    scale = 1,
    preview = false,
    value,
    onChange,
}: {
    scale?: number;
    preview?: boolean;
    value?: CoinValue;
    onChange?: (next: CoinValue) => void;
}) {
    const { language, t } = useLanguage();
    const zh = language === 'zh';
    const headsMaskId = `${useId()}-heads`;

    const committedSide: CoinSide = value?.side ?? 'heads';
    const [statusSide, setStatusSide] = useState<CoinSide>(committedSide);
    const [isFlipping, setIsFlipping] = useState(false);

    const coinMoverRef = useRef<HTMLDivElement>(null);
    const coinBodyRef = useRef<HTMLDivElement>(null);
    const rafRef = useRef<number | null>(null);
    const angleRef = useRef<number>(committedSide === 'heads' ? 0 : 180);

    // 同步外部持久化状态（加载/同步/恢复）
    useEffect(() => {
        if (!isFlipping) {
            const currentMod = ((angleRef.current % 360) + 360) % 360;
            const currentSide: CoinSide = currentMod === 0 ? 'heads' : 'tails';
            if (currentSide !== committedSide) {
                angleRef.current = committedSide === 'heads' ? 0 : 180;
                if (coinBodyRef.current) {
                    coinBodyRef.current.style.transform = `rotateX(${angleRef.current}deg)`;
                }
            }
            setStatusSide(committedSide);
        }
    }, [committedSide, isFlipping]);

    useEffect(() => {
        return () => {
            if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        };
    }, []);

    const handleFlip = useCallback(() => {
        if (preview || isFlipping) return;

        const currentMod = ((angleRef.current % 360) + 360) % 360;
        const startSide: CoinSide = currentMod === 0 ? 'heads' : 'tails';
        const targetSide: CoinSide = Math.random() < 0.5 ? 'heads' : 'tails';

        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reducedMotion) {
            angleRef.current = targetSide === 'heads' ? 0 : 180;
            if (coinBodyRef.current) {
                coinBodyRef.current.style.transform = `rotateX(${angleRef.current}deg)`;
            }
            setStatusSide(targetSide);
            onChange?.({ side: targetSide });
            return;
        }

        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }

        const startAngle = angleRef.current;
        const fullTurns = 3;
        const halfTurns = fullTurns * 2 + (targetSide === startSide ? 0 : 1);
        const totalDeltaDeg = halfTurns * 180;
        const endAngle = startAngle + totalDeltaDeg;
        const tiltDirection = Math.random() < 0.5 ? -1 : 1;

        setIsFlipping(true);
        const startTime = performance.now();
        let landedTriggered = false;

        const step = (now: number) => {
            const elapsed = now - startTime;

            if (elapsed < PRESS_MS) {
                const u = elapsed / PRESS_MS;
                const pressScale = 1 - 0.08 * Math.sin(u * Math.PI * 0.5);
                if (coinMoverRef.current) {
                    coinMoverRef.current.style.transform = `scale(${pressScale.toFixed(4)})`;
                }
                rafRef.current = requestAnimationFrame(step);
                return;
            }

            if (elapsed < PRESS_MS + AIRBORNE_MS) {
                const u = (elapsed - PRESS_MS) / AIRBORNE_MS;
                const heightNorm = 4 * u * (1 - u);
                const launchBlend = Math.min(1, u / 0.12);
                const baseScale = 0.92 + 0.08 * launchBlend;
                const zoomScale = baseScale + PEAK_SCALE_BOOST * heightNorm;
                const tiltZ = tiltDirection * 6 * heightNorm;
                const currentAngle = startAngle + totalDeltaDeg * easeOutQuart(u);

                if (coinMoverRef.current) {
                    coinMoverRef.current.style.transform = `scale(${zoomScale.toFixed(4)}) rotateZ(${tiltZ.toFixed(2)}deg)`;
                }
                if (coinBodyRef.current) {
                    coinBodyRef.current.style.transform = `rotateX(${currentAngle.toFixed(2)}deg)`;
                }

                rafRef.current = requestAnimationFrame(step);
                return;
            }

            if (!landedTriggered) {
                landedTriggered = true;
                angleRef.current = targetSide === 'heads' ? 0 : 180;
                if (coinBodyRef.current) {
                    coinBodyRef.current.style.transform = `rotateX(${endAngle}deg)`;
                }
                setStatusSide(targetSide);
                onChange?.({ side: targetSide });
            }

            if (elapsed < TOTAL_MS) {
                const u = (elapsed - PRESS_MS - AIRBORNE_MS) / SETTLE_MS;
                const settleScale = 1 - 0.06 * Math.exp(-6.5 * u) * Math.sin(u * Math.PI * 2);
                if (coinMoverRef.current) {
                    coinMoverRef.current.style.transform = `scale(${settleScale.toFixed(4)})`;
                }
                rafRef.current = requestAnimationFrame(step);
                return;
            }

            if (coinMoverRef.current) {
                coinMoverRef.current.style.transform = '';
            }
            if (coinBodyRef.current) {
                coinBodyRef.current.style.transform = `rotateX(${angleRef.current}deg)`;
            }
            rafRef.current = null;
            setIsFlipping(false);
        };

        rafRef.current = requestAnimationFrame(step);
    }, [isFlipping, onChange, preview]);

    const sideLabel = statusSide === 'heads'
        ? (zh ? '正面' : 'Heads')
        : (zh ? '反面' : 'Tails');

    const actionLabel = zh
        ? `${t.settings.coinWidget}，当前${sideLabel}，点击抛硬币`
        : `${t.settings.coinWidget}, ${sideLabel}, click to flip`;

    const initialAngle = committedSide === 'heads' ? 0 : 180;

    return (
        <WidgetFrame scale={scale} preview={preview} tone="coin" label={t.settings.coinWidget}>
            <div className={styles.coinStage}>
                <button
                    type="button"
                    className={styles.coinButton}
                    onClick={handleFlip}
                    aria-label={actionLabel}
                    aria-busy={isFlipping}
                >
                    <div ref={coinMoverRef} className={styles.coinMover}>
                        <div
                            ref={coinBodyRef}
                            className={styles.coinBody}
                            style={{ transform: `rotateX(${initialAngle}deg)` }}
                        >
                            {EDGE_SLICES.map(z => (
                                <div
                                    key={z}
                                    className={styles.coinEdgeSlice}
                                    style={{ transform: `translateZ(${z}px)` }}
                                    aria-hidden="true"
                                />
                            ))}

                            {/* 正面：纯平色阶双层 + 厚重圆角八向徽章 */}
                            <div className={`${styles.coinFace} ${styles.coinHeads}`}>
                                <div className={`${styles.coinWell} ${styles.coinWellHeads}`}>
                                    <HeadsEmblem maskId={headsMaskId} />
                                </div>
                            </div>

                            {/* 反面：纯平色阶双层 + 扁平新月 */}
                            <div className={`${styles.coinFace} ${styles.coinTails}`}>
                                <div className={`${styles.coinWell} ${styles.coinWellTails}`}>
                                    <TailsEmblem />
                                </div>
                            </div>
                        </div>
                    </div>
                </button>
            </div>
        </WidgetFrame>
    );
}
