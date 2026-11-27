import { WIDGET_SIZE } from './WidgetFrame';

const STEP = 1 / 120;
const MAX_STEPS = 320;

export const CLOCK_FLOOR = WIDGET_SIZE - 12;

export interface ClockGroup {
    left: number;
    right: number;
    top: number;
    height: number;
    floor: number;
    velocity: number;
}

export function stackClockGroups(groups: ClockGroup[]) {
    const settled: ClockGroup[] = [];
    for (const group of [...groups].sort((a, b) => b.top - a.top)) {
        for (const support of settled) {
            if (group.left < support.right && group.right > support.left) {
                group.floor = Math.min(group.floor, support.floor - support.height - 2);
            }
        }
        settled.push(group);
    }
}

export function stepClockGroups(groups: ClockGroup[], dt: number) {
    let moving = false;
    for (const group of groups) {
        const landingTop = group.floor - group.height;
        if (group.top === landingTop && group.velocity === 0) continue;

        group.velocity += 1250 * dt;
        group.top += group.velocity * dt;
        if (group.top >= landingTop) {
            group.top = landingTop;
            group.velocity = group.velocity > 55 ? -group.velocity * 0.25 : 0;
        }
        moving ||= group.top !== landingTop || group.velocity !== 0;
    }
    return moving;
}

export interface ClockPiece {
    x: number;
    y: number;
    angle: number;
    radius: number;
    vx: number;
    vy: number;
    spin: number;
}

function bounceOffEdges(piece: ClockPiece) {
    const edge = 12 + piece.radius;
    const farEdge = WIDGET_SIZE - edge;
    if (piece.x < edge || piece.x > farEdge) {
        piece.x = Math.max(edge, Math.min(farEdge, piece.x));
        piece.vx *= -0.48;
        piece.spin *= -0.65;
    }
    if (piece.y < edge) {
        piece.y = edge;
        piece.vy = Math.abs(piece.vy) * 0.48;
    }
    if (piece.y > farEdge) {
        piece.y = farEdge;
        piece.vy = piece.vy > 44 ? -piece.vy * 0.34 : 0;
        piece.vx *= 0.87;
        piece.spin *= 0.84;
    }
}

function collide(a: ClockPiece, b: ClockPiece) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const minDistance = a.radius + b.radius;
    const distance = Math.hypot(dx, dy);
    if (distance >= minDistance) return;

    const nx = distance ? dx / distance : 1;
    const ny = distance ? dy / distance : 0;
    const inverseMassA = 1 / a.radius ** 2;
    const inverseMassB = 1 / b.radius ** 2;
    const inverseMass = inverseMassA + inverseMassB;
    const separation = (minDistance - distance) / inverseMass;
    a.x -= nx * separation * inverseMassA;
    a.y -= ny * separation * inverseMassA;
    b.x += nx * separation * inverseMassB;
    b.y += ny * separation * inverseMassB;

    const approachSpeed = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (approachSpeed >= 0) return;

    const impulse = -1.25 * approachSpeed / inverseMass;
    a.vx -= nx * impulse * inverseMassA;
    a.vy -= ny * impulse * inverseMassA;
    b.vx += nx * impulse * inverseMassB;
    b.vy += ny * impulse * inverseMassB;
}

export function stepClockPieces(pieces: ClockPiece[], dt: number) {
    for (const piece of pieces) {
        piece.vy += 1050 * dt;
        piece.x += piece.vx * dt;
        piece.y += piece.vy * dt;
        piece.angle += piece.spin * dt;
        piece.vx *= 0.99;
        piece.spin *= 0.993;
        bounceOffEdges(piece);
    }

    for (let i = 0; i < pieces.length; i++) {
        for (let j = i + 1; j < pieces.length; j++) {
            collide(pieces[i], pieces[j]);
        }
    }
    for (const piece of pieces) bounceOffEdges(piece);
}

export function animateClock(step: (dt: number) => boolean, paint: () => void) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        for (let i = 0; i < MAX_STEPS && step(STEP); i++) {
            // Advance to the settled layout without rendering intermediate frames.
        }
        paint();
        return () => {};
    }

    let frame = 0;
    let lastFrame = performance.now();
    let accumulator = 0;
    let steps = 0;
    const animate = (now: number) => {
        accumulator += Math.min((now - lastFrame) / 1000, 0.05);
        lastFrame = now;
        let moving = true;
        while (moving && accumulator >= STEP && steps < MAX_STEPS) {
            moving = step(STEP);
            accumulator -= STEP;
            steps++;
        }
        paint();
        if (moving && steps < MAX_STEPS) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
}
