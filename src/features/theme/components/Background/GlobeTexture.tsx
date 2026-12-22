import React, { useEffect, useRef, useState } from 'react';
import {
    getApproximateUserLocation,
    getGlobePoints,
    latLonToCartesian,
    type GeoLocation,
} from '@/features/theme/constants/worldLandMask';

interface GlobeTextureProps {
    color: string;
    className?: string;
    style?: React.CSSProperties;
}

const TOTAL_SPHERE_POINTS = 7200;
const USER_DOT_COLOR = '#FF6B2C';
const USER_DOT_HALO_COLOR = 'rgba(255, 107, 44, 0.24)';
const MAX_TILT_LAT = Math.PI * 0.46; // 约 ±82.8°，避免极点翻转
const DRAG_THRESHOLD_PX = 3;

// 点击在这些交互元素或贴纸上时不触发地球拖动
const INTERACTIVE_UI_SELECTORS = [
    'button',
    'a',
    'input',
    'textarea',
    'select',
    '[contenteditable="true"]',
    '[role="dialog"]',
    '[role="menu"]',
    '[data-sticker-id]',
    '[data-dock-container]',
    '[data-ui-zone]',
    '.dock',
    'header',
    '[class*="Searcher"]',
    '[class*="Modal"]',
    '[class*="Settings"]',
    '[class*="Editor"]',
    '[class*="FolderView"]',
    '[class*="textInputPopup"]',
    '[class*="contextMenu"]',
    '[class*="recycleBin"]',
].join(', ');

/** 将角度差折叠到 (-π, π]，确保松手回弹沿最短弧线回到默认经度 */
function wrapAngleDelta(delta: number): number {
    const twoPi = Math.PI * 2;
    return (((delta + Math.PI) % twoPi) + twoPi) % twoPi - Math.PI;
}

function getGlobeMetrics(width: number, height: number) {
    // 较大尺寸的地球，位于背景中心偏下位置，同时保留南半球区域的完整可见度
    const radius = Math.min(width * 0.44, height * 0.46);
    const cx = width * 0.5;
    const cy = height * 0.60;
    return { cx, cy, radius };
}

export const GlobeTexture: React.FC<GlobeTextureProps> = React.memo(({ color, className, style }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [userLocation, setUserLocation] = useState<GeoLocation>(() => getApproximateUserLocation());

    // 若用户此前已授予浏览器定位权限，静默获取更精确的坐标（不主动弹窗）
    useEffect(() => {
        let cancelled = false;

        if (typeof navigator === 'undefined' || !navigator.geolocation || !navigator.permissions?.query) {
            return;
        }

        navigator.permissions
            .query({ name: 'geolocation' as PermissionName })
            .then((permissionStatus) => {
                if (cancelled || permissionStatus.state !== 'granted') return;
                navigator.geolocation.getCurrentPosition(
                    (position) => {
                        if (cancelled) return;
                        setUserLocation({
                            lat: position.coords.latitude,
                            lon: position.coords.longitude,
                        });
                    },
                    () => {
                        // 忽略失败，继续使用基于时区的大致位置
                    },
                    { enableHighAccuracy: false, timeout: 4000, maximumAge: 30 * 60 * 1000 }
                );
            })
            .catch(() => {
                // 部分浏览器/扩展环境不支持 permissions.query('geolocation')，静默回退
            });

        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const globePoints = getGlobePoints(TOTAL_SPHERE_POINTS);
        const degToRad = Math.PI / 180;

        // 默认朝向：面向用户所在经度，采用更平缓的纬度倾角以兼顾南北半球展示
        const defaultLon = userLocation.lon * degToRad;
        const defaultLat = Math.max(-18, Math.min(18, userLocation.lat * 0.35)) * degToRad;

        const userPoint = latLonToCartesian(userLocation.lat, userLocation.lon);
        const userExclusionCos = Math.cos(2.1 * degToRad);

        // 性能优化: 预先剔除用户定位点附近圆点并将可见点位压平到连续 Float32Array (x, y, z, radiusFactor, alphaFactor)
        const packedTmp = new Float32Array(globePoints.length * 5);
        let packedCount = 0;
        for (let i = 0; i < globePoints.length; i++) {
            const p = globePoints[i];
            const dotToUser = p.x * userPoint.x + p.y * userPoint.y + p.z * userPoint.z;
            if (dotToUser > userExclusionCos) continue;
            const base = packedCount * 5;
            packedTmp[base] = p.x;
            packedTmp[base + 1] = p.y;
            packedTmp[base + 2] = p.z;
            packedTmp[base + 3] = p.isLand ? (0.66 + 0.34 * p.inland) : 0.43;
            packedTmp[base + 4] = p.isLand ? (0.84 + 0.16 * p.inland) : 0.60;
            packedCount++;
        }
        const packedPoints = packedTmp.subarray(0, packedCount * 5);
        const packedLen = packedPoints.length;

        // 交互旋转与弹性回弹状态（保存在局部可变对象中，避免拖动期间触发 React 重渲染）
        let currentLon = defaultLon;
        let currentLat = defaultLat;
        let velLon = 0;
        let velLat = 0;

        let activePointerId: number | null = null;
        let pointerDownX = 0;
        let pointerDownY = 0;
        let lastPointerX = 0;
        let lastPointerY = 0;
        let isDragging = false;
        let prevBodyCursor = '';
        let prevBodyUserSelect = '';
        let cursorOverridden = false;

        let springRafId: number | null = null;
        let dragRafId: number | null = null;
        let resizeRafId: number | null = null;
        let lastSpringTime = 0;

        const render = () => {
            const width = window.innerWidth;
            const height = window.innerHeight;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const targetW = Math.round(width * dpr);
            const targetH = Math.round(height * dpr);

            if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
            }

            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);

            const { cx, cy, radius } = getGlobeMetrics(width, height);
            const maxDotRadius = Math.max(3.1, radius * 0.0110);

            const cosLon = Math.cos(currentLon);
            const sinLon = Math.sin(currentLon);
            const cosLat = Math.cos(currentLat);
            const sinLat = Math.sin(currentLat);
            const twoPi = Math.PI * 2;

            // 1. 绘制球面圆点：陆地按距海远近由小到大渐变，海洋以清晰的小尺寸圆点勾勒球体轮廓
            ctx.fillStyle = color;
            for (let idx = 0; idx < packedLen; idx += 5) {
                const px = packedPoints[idx];
                const py = packedPoints[idx + 1];
                const pz = packedPoints[idx + 2];

                // 正交投影：先绕 Y 轴旋至目标经度，再绕 X 轴旋至目标纬度
                const x1 = px * cosLon - pz * sinLon;
                const z1 = px * sinLon + pz * cosLon;
                const y2 = py * cosLat - z1 * sinLat;
                const z2 = py * sinLat + z1 * cosLat;

                // 仅绘制正面半球，并在最外沿 (0.01~0.24) 平滑淡出避免硬切
                if (z2 <= 0.01) continue;

                const screenX = cx + x1 * radius;
                const screenY = cy - y2 * radius;

                // 平滑边缘淡出与缩放曲线
                const edgeRamp = z2 < 0.24 ? (z2 - 0.01) / 0.23 : 1;
                const smoothEdge = edgeRamp * edgeRamp * (3 - 2 * edgeRamp);
                const limbScale = 0.44 + 0.56 * Math.pow(z2, 0.48);
                const limbAlpha = (0.12 + 0.88 * smoothEdge) * (0.50 + 0.50 * Math.pow(z2, 0.36));

                const dotRadius = maxDotRadius * packedPoints[idx + 3] * limbScale;
                const alphaScale = packedPoints[idx + 4] * limbAlpha;

                // 沿球面法线方向做轻微透视压扁，使边缘圆点自然贴合球体弧度
                const radialCompress = 0.55 + 0.45 * Math.pow(z2, 0.65);

                ctx.globalAlpha = alphaScale;
                ctx.beginPath();
                if (radialCompress < 0.96) {
                    const angle = Math.atan2(-y2, x1);
                    ctx.ellipse(screenX, screenY, dotRadius * radialCompress, dotRadius, angle, 0, twoPi);
                } else {
                    ctx.arc(screenX, screenY, dotRadius, 0, twoPi);
                }
                ctx.fill();
            }

            // 2. 绘制当前用户位置（橙色圆点 + 柔和光晕）
            const ux1 = userPoint.x * cosLon - userPoint.z * sinLon;
            const uz1 = userPoint.x * sinLon + userPoint.z * cosLon;
            const uy2 = userPoint.y * cosLat - uz1 * sinLat;
            const uz2 = userPoint.y * sinLat + uz1 * cosLat;

            if (uz2 > 0.03) {
                const userX = cx + ux1 * radius;
                const userY = cy - uy2 * radius;
                const userLimbScale = 0.35 + 0.65 * Math.pow(uz2, 0.58);
                const userDotRadius = Math.max(3.4, maxDotRadius * 1.15 * userLimbScale);
                const userAlpha = 0.45 + 0.55 * Math.pow(uz2, 0.35);

                ctx.globalAlpha = userAlpha;
                ctx.fillStyle = USER_DOT_HALO_COLOR;
                ctx.beginPath();
                ctx.arc(userX, userY, userDotRadius * 2.15, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = USER_DOT_COLOR;
                ctx.beginPath();
                ctx.arc(userX, userY, userDotRadius, 0, Math.PI * 2);
                ctx.fill();
            }

            ctx.globalAlpha = 1;
            canvas.dataset.globeColor = color;
        };

        const restoreBodyDragStyle = () => {
            if (!cursorOverridden) return;
            document.body.style.cursor = prevBodyCursor;
            document.body.style.userSelect = prevBodyUserSelect;
            cursorOverridden = false;
        };

        const stopSpringBack = () => {
            if (springRafId !== null) {
                cancelAnimationFrame(springRafId);
                springRafId = null;
            }
        };

        const startSpringBack = () => {
            stopSpringBack();
            const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const stiffness = reducedMotion ? 90 : 72;
            const damping = reducedMotion ? 22 : 15;
            lastSpringTime = performance.now();

            const step = (now: number) => {
                const dt = Math.min((now - lastSpringTime) / 1000, 1 / 30);
                lastSpringTime = now;

                const dLon = wrapAngleDelta(defaultLon - currentLon);
                const dLat = defaultLat - currentLat;

                const accLon = stiffness * dLon - damping * velLon;
                const accLat = stiffness * dLat - damping * velLat;

                velLon += accLon * dt;
                velLat += accLat * dt;
                currentLon += velLon * dt;
                currentLat = Math.max(-MAX_TILT_LAT, Math.min(MAX_TILT_LAT, currentLat + velLat * dt));

                const settled =
                    Math.abs(dLon) < 0.0006 &&
                    Math.abs(dLat) < 0.0006 &&
                    Math.abs(velLon) < 0.0006 &&
                    Math.abs(velLat) < 0.0006;

                if (settled) {
                    currentLon = defaultLon;
                    currentLat = defaultLat;
                    velLon = 0;
                    velLat = 0;
                    springRafId = null;
                    render();
                    return;
                }

                render();
                springRafId = requestAnimationFrame(step);
            };

            springRafId = requestAnimationFrame(step);
        };

        const isInteractiveTarget = (target: EventTarget | null): boolean => {
            if (!(target instanceof Element)) return false;
            return Boolean(target.closest(INTERACTIVE_UI_SELECTORS));
        };

        const handlePointerDown = (e: PointerEvent) => {
            if (e.button !== 0 || activePointerId !== null) return;
            if (isInteractiveTarget(e.target)) return;

            const { cx, cy, radius } = getGlobeMetrics(window.innerWidth, window.innerHeight);
            const dx = e.clientX - cx;
            const dy = e.clientY - cy;
            if (dx * dx + dy * dy > radius * radius) return;

            stopSpringBack();
            activePointerId = e.pointerId;
            pointerDownX = e.clientX;
            pointerDownY = e.clientY;
            lastPointerX = e.clientX;
            lastPointerY = e.clientY;
            isDragging = false;
            velLon = 0;
            velLat = 0;
        };

        const handlePointerMove = (e: PointerEvent) => {
            if (activePointerId !== e.pointerId) return;

            const moveX = e.clientX - lastPointerX;
            const moveY = e.clientY - lastPointerY;

            if (!isDragging) {
                const totalDx = e.clientX - pointerDownX;
                const totalDy = e.clientY - pointerDownY;
                if (totalDx * totalDx + totalDy * totalDy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
                    return;
                }
                isDragging = true;
                if (!cursorOverridden) {
                    prevBodyCursor = document.body.style.cursor;
                    prevBodyUserSelect = document.body.style.userSelect;
                    document.body.style.cursor = 'grabbing';
                    document.body.style.userSelect = 'none';
                    cursorOverridden = true;
                }
            }

            const { radius } = getGlobeMetrics(window.innerWidth, window.innerHeight);
            const sensitivity = 1.25 / Math.max(120, radius);

            currentLon -= moveX * sensitivity;
            currentLat = Math.max(-MAX_TILT_LAT, Math.min(MAX_TILT_LAT, currentLat + moveY * sensitivity));

            lastPointerX = e.clientX;
            lastPointerY = e.clientY;

            // 拖拽重绘按 rAF 合帧，避免高刷触控板/鼠标每帧重复绘制 7200 个点
            if (dragRafId === null) {
                dragRafId = requestAnimationFrame(() => {
                    dragRafId = null;
                    render();
                });
            }
        };

        const finishDrag = (e: PointerEvent) => {
            if (activePointerId !== e.pointerId) return;
            activePointerId = null;

            const wasDragging = isDragging;
            isDragging = false;
            restoreBodyDragStyle();

            if (wasDragging) {
                startSpringBack();
            }
        };

        const handleWindowBlur = () => {
            if (activePointerId === null) return;
            activePointerId = null;
            const wasDragging = isDragging;
            isDragging = false;
            restoreBodyDragStyle();
            if (wasDragging) {
                startSpringBack();
            }
        };

        const handleResize = () => {
            if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
            resizeRafId = requestAnimationFrame(render);
        };

        render();

        window.addEventListener('pointerdown', handlePointerDown);
        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', finishDrag);
        window.addEventListener('pointercancel', finishDrag);
        window.addEventListener('blur', handleWindowBlur);
        window.addEventListener('resize', handleResize);

        return () => {
            stopSpringBack();
            restoreBodyDragStyle();
            if (dragRafId !== null) cancelAnimationFrame(dragRafId);
            if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
            window.removeEventListener('pointerdown', handlePointerDown);
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', finishDrag);
            window.removeEventListener('pointercancel', finishDrag);
            window.removeEventListener('blur', handleWindowBlur);
            window.removeEventListener('resize', handleResize);
        };
    }, [color, userLocation]);

    return (
        <canvas
            ref={canvasRef}
            className={className}
            style={style}
            data-bg-layer="globe"
            aria-hidden="true"
        />
    );
});
GlobeTexture.displayName = 'GlobeTexture';
