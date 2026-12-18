import { WIDGET_SIZE } from './WidgetFrame';

const STEP = 1 / 120;
const MAX_STEPS = 900;

export const CLOCK_FLOOR = WIDGET_SIZE - 6;

export interface ClockContact {
    left: number;
    right: number;
    top: number;
    bottom: number;
    radius: number;
}

export interface ClockGroup {
    contacts: ClockContact[];
    offsets: number[];
    top: number;
    height: number;
    floor: number;
    velocity: number;
}

function circleInset(circle: ClockContact, overlapLeft: number, overlapRight: number) {
    if (circle.radius === 0) return 0;

    // Use the arc under the overlapping part of the label, not the disc's square bounds.
    const center = (circle.left + circle.right) / 2;
    const distance = Math.max(overlapLeft - center, center - overlapRight, 0);
    return circle.radius - Math.sqrt(Math.max(0, circle.radius ** 2 - distance ** 2));
}

export function stackClockGroups(groups: ClockGroup[]) {
    const settled: ClockGroup[] = [];
    let largestAverageGap = 0;
    for (const group of [...groups].sort((a, b) => b.top - a.top)) {
        const baseline = Math.max(...group.contacts.map(contact => contact.bottom));
        const landings = group.contacts.map(piece => {
            let landing = CLOCK_FLOOR - baseline;
            for (const support of settled) {
                for (const [index, rest] of support.contacts.entries()) {
                    const left = Math.max(piece.left, rest.left);
                    const right = Math.min(piece.right, rest.right);
                    if (left >= right) continue;

                    const inset = circleInset(piece, left, right) + circleInset(rest, left, right);
                    const supportTop = support.floor - support.height + rest.top + support.offsets[index];
                    const contactBottom = rest.radius > 0 ? piece.bottom : baseline;
                    landing = Math.min(landing, supportTop + inset - contactBottom - 1);
                }
            }
            return landing;
        });
        const landing = Math.min(...landings);
        // Let the baseline follow the support while keeping neighboring letters readable.
        group.offsets = group.contacts.map(piece => {
            const center = (piece.left + piece.right) / 2;
            return Math.min(12, ...group.contacts.map((neighbor, index) => {
                const distance = Math.abs(center - (neighbor.left + neighbor.right) / 2);
                return landings[index] - landing + distance * 0.24;
            }));
        });
        group.floor = landing + group.height;
        const totalGap = landings.reduce((sum, limit, index) => sum + limit - landing - group.offsets[index], 0);
        largestAverageGap = Math.max(largestAverageGap, totalGap / landings.length);
        settled.push(group);
    }
    return largestAverageGap;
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
    const floor = CLOCK_FLOOR - piece.radius;
    if (piece.y > floor) {
        piece.y = floor;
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

export function stepClockPieces(pieces: ClockPiece[], dt: number): boolean {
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

    let moving = false;
    for (const piece of pieces) {
        bounceOffEdges(piece);
        const floor = CLOCK_FLOOR - piece.radius;
        const atFloor = Math.abs(piece.y - floor) <= 0.5;
        if (Math.abs(piece.vx) < 2 && atFloor) piece.vx = 0;
        if (Math.abs(piece.spin) < 3 && atFloor) piece.spin = 0;
        if (!atFloor || Math.abs(piece.vx) >= 2 || Math.abs(piece.vy) >= 4 || Math.abs(piece.spin) >= 3) {
            moving = true;
        }
    }
    return moving;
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
