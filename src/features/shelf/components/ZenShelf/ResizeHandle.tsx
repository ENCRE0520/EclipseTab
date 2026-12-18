import { useLayoutEffect, useRef, type MouseEventHandler } from 'react';
import styles from './ZenShelf.module.css';

const GAP = 4;
const THICKNESS = 7;
const OFFSET = GAP + THICKNESS / 2;
const CORNER_EXTENSION = 6;
const QUARTER_TURN = Math.PI / 2;

// Circular images are commonly stored as square PNGs or SVGs with transparent corners.
function hasCircularAlpha(image: HTMLImageElement) {
    if (image.naturalWidth !== image.naturalHeight || !image.naturalWidth) return false;

    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) return false;

    try {
        context.drawImage(image, 0, 0, size, size);
        const { data } = context.getImageData(0, 0, size, size);
        const alphaAt = (angle: number, radius: number) => {
            const x = Math.floor(size / 2 + radius * Math.cos(angle));
            const y = Math.floor(size / 2 + radius * Math.sin(angle));
            return data[(y * size + x) * 4 + 3];
        };

        for (let index = 0; index < 24; index += 1) {
            const angle = index * Math.PI / 12;
            if (alphaAt(angle, 29) < 128) return false;
            // Outside the circle, only sample points still inside the image.
            if (Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))) * 34 < size / 2 &&
                alphaAt(angle, 34) > 24) return false;
        }
        return true;
    } catch {
        // Some remote images disallow canvas readback.
        return false;
    }
}

function circlePath(width: number, height: number, outset: number) {
    const radius = width / 2 + outset + OFFSET;
    const halfAngle = Math.min(Math.PI / 8.5, 23 / radius);
    const point = (angle: number) =>
        `${width / 2 + radius * Math.cos(angle)} ${height / 2 + radius * Math.sin(angle)}`;
    return `M ${point(Math.PI / 4 - halfAngle)} A ${radius} ${radius} 0 0 1 ${point(Math.PI / 4 + halfAngle)}`;
}

function cornerPath(width: number, height: number, radius: number, exponent: number) {
    const centerX = width - radius;
    const centerY = height - radius;
    const right = width + OFFSET;
    const bottom = height + OFFSET;
    const rightExtension = Math.min(CORNER_EXTENSION, centerY / 2);
    const bottomExtension = Math.min(CORNER_EXTENSION, centerX / 2);
    let path = `M ${right} ${centerY - rightExtension} V ${centerY}`;

    if (exponent === 2 || radius === 0) {
        // The offset maintains the same corner center and increases its radius.
        const offsetRadius = radius + OFFSET;
        path += ` A ${offsetRadius} ${offsetRadius} 0 0 1 ${centerX} ${bottom}`;
    } else {
        // Offset each point of the superellipse along its outward normal.
        const steps = 48;
        for (let step = 1; step < steps; step += 1) {
            const angle = step * QUARTER_TURN / steps;
            const x = Math.cos(angle) ** (2 / exponent);
            const y = Math.sin(angle) ** (2 / exponent);
            const normalX = x ** (exponent - 1);
            const normalY = y ** (exponent - 1);
            const length = Math.hypot(normalX, normalY);
            path += ` L ${centerX + radius * x + OFFSET * normalX / length} ${centerY + radius * y + OFFSET * normalY / length}`;
        }
        path += ` L ${centerX} ${bottom}`;
    }

    return `${path} H ${centerX - bottomExtension}`;
}

export function ResizeHandle({ onMouseDown }: { onMouseDown: MouseEventHandler<SVGPathElement> }) {
    const svgRef = useRef<SVGSVGElement>(null);
    const targetRef = useRef<SVGPathElement>(null);
    const fillRef = useRef<SVGPathElement>(null);

    useLayoutEffect(() => {
        const surface = svgRef.current?.previousElementSibling;
        if (!(surface instanceof HTMLElement)) return;

        const image = surface instanceof HTMLImageElement ? surface : null;
        let circularImage = false;

        // ResizeObserver runs before paint. Update both paths in that same frame.
        const setPath = (path: string) => {
            targetRef.current?.setAttribute('d', path);
            fillRef.current?.setAttribute('d', path);
        };

        const updatePath = (width: number, height: number) => {
            if (!width || !height) {
                setPath('');
                return;
            }

            const contour = image ? getComputedStyle(surface) : getComputedStyle(surface, '::before');
            const radiusValue = contour.borderBottomRightRadius;
            // SVG stickers use a 4.5px dilation in the existing outline filter;
            // regular images use CSS outline, and widgets use ::before outset.
            const imageOutset = image?.classList.contains(styles.svgSticker)
                ? 4.5
                : contour.outlineStyle !== 'none'
                    ? Math.max(0, (parseFloat(contour.outlineWidth) || 0) + (parseFloat(contour.outlineOffset) || 0))
                    : 0;
            const outset = image ? imageOutset : -(parseFloat(contour.right) || 0);
            if (circularImage || radiusValue === '50%') {
                setPath(circlePath(width, height, outset));
                return;
            }

            const radius = Math.min(
                (parseFloat(radiusValue) || 0) + (image ? outset : 0),
                Math.min(width, height) / 2 + outset,
            );
            const shape = contour.getPropertyValue('corner-bottom-right-shape');
            const curvature = shape.match(/superellipse\(([\d.]+)\)/)?.[1];
            setPath(cornerPath(width + outset, height + outset, radius, curvature ? 2 ** Number(curvature) : 2));
        };

        const updateImage = () => {
            circularImage = Boolean(image && hasCircularAlpha(image));
            updatePath(surface.offsetWidth, surface.offsetHeight);
        };

        updateImage();
        image?.addEventListener('load', updateImage);
        const observer = new ResizeObserver(([entry]) => {
            updatePath(entry.contentRect.width, entry.contentRect.height);
        });
        observer.observe(surface);
        return () => {
            image?.removeEventListener('load', updateImage);
            observer.disconnect();
        };
    }, []);

    return (
        <svg ref={svgRef} className={styles.resizeHandle} aria-hidden="true">
            <path ref={targetRef} className={styles.resizeHandleTarget} pathLength={100} onMouseDown={onMouseDown} />
            <path ref={fillRef} className={styles.resizeHandleFill} pathLength={100} strokeWidth={THICKNESS} />
        </svg>
    );
}
