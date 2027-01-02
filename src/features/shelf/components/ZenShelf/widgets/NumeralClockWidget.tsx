import React, { useId } from 'react';
import { useLanguage } from '@/shared/context/LanguageContext';
import { WidgetFrame, useWidgetNow } from './WidgetFrame';
import styles from './Widgets.module.css';

/**
 * 超大号交错数字表盘（12 / 3 / 6 / 9），纯矢量轮廓排布。
 * 经过精确对齐的叠层与镂空位置：
 * - 1 与 2 保持干净垂直间距；
 * - 9 的圆肩平滑切入 1 的下竖干（避开 1 左上旗尖）；
 * - 3 的实心上圆弧完整覆盖 2 的右下横底（避免 2 漏入 3 内腔）；
 * - 6 居最前，平滑切入 9 的右下尾与 3 的左下腹，无零碎尖角残留。
 * 坐标基于 240×240 视口，中心点 (120, 120)。
 */
const PATH_1 =
    'M 80 20 H 108 V 104 H 78 V 54 L 65 64 L 53 46 L 80 20 Z';

const PATH_2 =
    'M 112 47 C 112 27 127 18 150 18 C 173 18 186 29 186 45 ' +
    'C 186 59 175 68 155 75 L 145 79 H 176 V 103 H 112 V 85 ' +
    'C 112 71 122 63 142 56 L 151 53 C 157 50 160 48 160 44 ' +
    'C 160 39 155 36 148 36 C 140 36 136 40 135 47 Z';

const PATH_9 =
    'M 60 79 C 86 79 102 95 102 122 C 102 157 79 178 46 178 ' +
    'C 36 178 28 176 22 173 L 27 150 C 34 153 40 155 48 155 ' +
    'C 64 155 74 147 77 135 C 71 141 62 144 52 144 ' +
    'C 31 144 19 131 19 112 C 19 93 35 79 60 79 Z ' +
    'M 60 103 C 52 103 47 106 47 110.5 C 47 115 52 118 60 118 ' +
    'C 68 118 73 115 73 110.5 C 73 106 68 103 60 103 Z';

const PATH_3 =
    'M 140 83 C 149 79 162 77 176 77 C 202 77 218 88 218 104 ' +
    'C 218 114 211 121 200 124 C 213 127 221 135 221 149 ' +
    'C 221 167 204 179 175 179 C 161 179 148 176 140 172 ' +
    'L 146 149 C 154 153 163 155 173 155 C 185 155 192 151 192 145 ' +
    'C 192 139 185 136 173 136 H 162 V 117 H 172 ' +
    'C 183 117 189 113 189 108 C 189 103 183 100 172 100 ' +
    'C 162 100 153 102 146 106 L 140 83 Z';

/** 6 为 9 的正向镜像轮廓，确保纵向渐变方向自上而下一致 */
const PATH_6 =
    'M 120 221 C 94 221 78 205 78 178 C 78 143 101 122 134 122 ' +
    'C 144 122 152 124 158 127 L 153 150 C 146 147 140 145 132 145 ' +
    'C 116 145 106 153 103 165 C 109 159 118 156 128 156 ' +
    'C 149 156 161 169 161 188 C 161 207 145 221 120 221 Z ' +
    'M 120 197 C 128 197 133 194 133 189.5 C 133 185 128 182 120 182 ' +
    'C 112 182 107 185 107 189.5 C 107 194 112 197 120 197 Z';

const TRANSFORM_1 = 'translate(-2, 1) rotate(-4 86 62)';
const TRANSFORM_2 = 'translate(1, 1) rotate(2 148 62)';
const TRANSFORM_9 = 'translate(2, 1) rotate(-4 60 129)';
const TRANSFORM_3 = 'translate(-1, 3) rotate(3 180 129)';
const TRANSFORM_6 = 'translate(0, 0) rotate(2 120 172)';

/** 交错镂空描边宽度（单侧负空间缝隙 ≈ 3.6px） */
const KNOCKOUT_STROKE = 7.2;

function getHandAngles(date: Date) {
    const hours = date.getHours() % 12;
    const minutes = date.getMinutes();
    const seconds = date.getSeconds();
    return {
        hour: (hours + minutes / 60 + seconds / 3600) * 30,
        minute: (minutes + seconds / 60) * 6,
        second: seconds * 6,
    };
}

export const NumeralClockWidget: React.FC<{ scale?: number; preview?: boolean }> = React.memo(({
    scale = 1,
    preview = false,
}) => {
    const { t } = useLanguage();
    const now = useWidgetNow(1000, preview);
    const uid = useId().replace(/:/g, '');
    const gradientId = `numeral-clock-grad-${uid}`;
    const maskUnder9Id = `numeral-clock-u9-${uid}`;
    const maskUnder3Id = `numeral-clock-u3-${uid}`;
    const maskUnder6Id = `numeral-clock-u6-${uid}`;

    const angles = getHandAngles(now);
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    return (
        <WidgetFrame scale={scale} preview={preview} tone="numeralClock" label={t.settings.numeralClockWidget}>
            <time dateTime={time} className={styles.numeralClockStage}>
                <span className={styles.flipAccessibleTime}>{time}</span>
                <svg
                    className={styles.numeralClockSvg}
                    viewBox="0 0 240 240"
                    aria-hidden="true"
                >
                    <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" className={styles.numeralClockStopTop} />
                            <stop offset="58%" className={styles.numeralClockStopMid} />
                            <stop offset="100%" className={styles.numeralClockStopBottom} />
                        </linearGradient>

                        {/* 1 仅被 9 的圆肩平滑镂空 */}
                        <mask id={maskUnder9Id}>
                            <rect width="240" height="240" fill="white" />
                            <path
                                d={PATH_9}
                                transform={TRANSFORM_9}
                                fill="black"
                                stroke="black"
                                strokeWidth={KNOCKOUT_STROKE}
                                strokeLinejoin="round"
                            />
                        </mask>

                        {/* 2 仅被 3 的上圆弧平滑镂空 */}
                        <mask id={maskUnder3Id}>
                            <rect width="240" height="240" fill="white" />
                            <path
                                d={PATH_3}
                                transform={TRANSFORM_3}
                                fill="black"
                                stroke="black"
                                strokeWidth={KNOCKOUT_STROKE}
                                strokeLinejoin="round"
                            />
                        </mask>

                        {/* 9 与 3 被最前层的 6 平滑镂空 */}
                        <mask id={maskUnder6Id}>
                            <rect width="240" height="240" fill="white" />
                            <path
                                d={PATH_6}
                                transform={TRANSFORM_6}
                                fill="black"
                                stroke="black"
                                strokeWidth={KNOCKOUT_STROKE}
                                strokeLinejoin="round"
                            />
                        </mask>
                    </defs>

                    {/* 12 / 9 / 3 / 6 交错大字表盘 */}
                    <g mask={`url(#${maskUnder9Id})`}>
                        <path d={PATH_1} transform={TRANSFORM_1} fill={`url(#${gradientId})`} />
                    </g>
                    <g mask={`url(#${maskUnder3Id})`}>
                        <path d={PATH_2} transform={TRANSFORM_2} fill={`url(#${gradientId})`} />
                    </g>
                    <g mask={`url(#${maskUnder6Id})`}>
                        <path d={PATH_9} transform={TRANSFORM_9} fill={`url(#${gradientId})`} fillRule="evenodd" />
                    </g>
                    <g mask={`url(#${maskUnder6Id})`}>
                        <path d={PATH_3} transform={TRANSFORM_3} fill={`url(#${gradientId})`} />
                    </g>
                    <path d={PATH_6} transform={TRANSFORM_6} fill={`url(#${gradientId})`} fillRule="evenodd" />

                    {/* 动态指针层（无阴影；时/分/秒长度阶梯清晰，秒针沿用模拟时钟橙红色） */}
                    <g>
                        <line
                            className={styles.numeralClockHourHand}
                            x1="120"
                            y1="120"
                            x2="120"
                            y2="76"
                            transform={`rotate(${angles.hour} 120 120)`}
                        />
                        <line
                            className={styles.numeralClockMinuteHand}
                            x1="120"
                            y1="120"
                            x2="120"
                            y2="46"
                            transform={`rotate(${angles.minute} 120 120)`}
                        />
                        <line
                            className={styles.numeralClockSecondHand}
                            x1="120"
                            y1="136"
                            x2="120"
                            y2="24"
                            transform={`rotate(${angles.second} 120 120)`}
                        />
                        <circle className={styles.numeralClockHubOuter} cx="120" cy="120" r="8.5" />
                        <circle className={styles.numeralClockHubAccent} cx="120" cy="120" r="4.6" />
                        <circle className={styles.numeralClockHubInner} cx="120" cy="120" r="1.8" />
                    </g>
                </svg>
            </time>
        </WidgetFrame>
    );
});
NumeralClockWidget.displayName = 'NumeralClockWidget';
