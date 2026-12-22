import React, { useEffect, useRef } from 'react';
import { SKY_TIME_PRESETS, type SkyTimeMode } from '@/features/theme/constants/gradients';
import { getAdaptiveBgFrameIntervalMs } from '@/features/theme/utils/bgPerfMode';

interface CloudSkyEffectProps {
    skyTimeMode: SkyTimeMode;
    isDefaultSky: boolean;
    className?: string;
    style?: React.CSSProperties;
}

interface ClickImpulse {
    x: number;        // 屏幕归一化 X (0..1)
    y: number;        // 屏幕归一化 Y (0..1)
    age: number;      // 已经过秒数
    strength: number; // 初始打散力度
    active: boolean;
}

const MAX_CLICKS = 6;
const CLICK_LIFETIME = 9.0; // 点击打散后约 9 秒随风自然愈合

// 与 GlobeTexture 保持一致：点击在这些交互元素或贴纸上时不触发打散云朵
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

const VERT_SRC = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    // v_uv: (0,0) 左上角 -> (1,1) 右下角
    v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

const FRAG_SRC = `
  precision mediump float;
  varying vec2 v_uv;

  uniform sampler2D u_noise;
  uniform vec2 u_resolution;
  uniform float u_time;
  uniform vec2 u_seed;
  uniform vec3 u_litColor;
  uniform vec3 u_midColor;
  uniform vec3 u_shadowColor;
  uniform float u_hasClicks;
  uniform vec4 u_clicks[${MAX_CLICKS}]; // (uvX, uvY, age, strength)

  // 从预烘焙无缝噪点纹理构造连续多层 FBM（零分块、零矩形边界）
  vec4 sampleN(vec2 p) {
    return texture2D(u_noise, p);
  }

  // 计算点击打散场：返回 (uv偏移X, uv偏移Y, 密度侵蚀量)
  vec3 computeScatter(vec2 uv, float aspect, float layerWind) {
    if (u_hasClicks < 0.5) return vec3(0.0);
    vec2 totalWarp = vec2(0.0);
    float totalErode = 0.0;

    for (int i = 0; i < ${MAX_CLICKS}; i++) {
      vec4 ck = u_clicks[i];
      if (ck.w > 0.001) {
        float age = ck.z;
        // 冲量快速展开，随后极缓慢随风消散愈合
        float rise = smoothstep(0.0, 0.28, age);
        float decay = exp(-age * 0.36) * ck.w;
        float env = rise * decay;

        // 打散中心会跟着当前云层一起缓慢向右漂移
        vec2 center = vec2(ck.x + age * layerWind, ck.y);
        vec2 diff = uv - center;
        diff.x *= aspect;

        float dist = length(diff);
        float radius = 0.14 + age * 0.022;
        float mask = exp(-(dist * dist) / (radius * radius)) * env;

        vec2 dir = normalize(diff + vec2(0.0001));
        // 轻微旋涡 + 径向吹散
        vec2 swirl = vec2(-dir.y, dir.x) * 0.45;
        totalWarp += (dir + swirl) * (mask * 0.055);
        totalErode += mask * 0.58;
      }
    }
    return vec3(totalWarp, totalErode);
  }

  // 连续的积云密度场（采用 Domain Warping + 对比度拉伸，确保既有干净蓝天又有饱满厚实的立体积云）
  float cumulusField(vec2 p, float t, float detailWeight) {
    vec4 n0 = sampleN(p * 0.30 + vec2(-t * 0.07, t * 0.015));
    // 域扭曲让云朵呈现被气流吹拂的有机轮廓
    vec2 warp = (vec2(n0.r, n0.a) - 0.5) * 0.34;

    vec4 n1 = sampleN(p * 0.64 + warp + vec2(-t * 0.12, -t * 0.025));
    vec4 n2 = sampleN(p * 1.42 + warp * 0.70 + vec2(-t * 0.20, t * 0.04));
    vec4 n3 = sampleN(p * 2.95 + vec2(-t * 0.26, -t * 0.03));

    // 拉伸大尺度云团包络动态范围，避免多通道平均导致数值全部挤在 0.5 附近
    float rawMacro = n0.r * 0.62 + n1.r * 0.38;
    float macro = clamp((rawMacro - 0.5) * 1.65 + 0.5, 0.0, 1.0);

    // 用积云花菜起伏与高频棉絮雕刻云朵边缘，而不是稀释主云厚度
    float billow = (n1.g * 0.58 + n2.g * 0.42) - 0.48;
    float wisp = (n2.b * 0.55 + n3.b * 0.45) - 0.50;
    float edgeBand = 1.0 - smoothstep(0.62, 0.96, macro) * 0.55;

    return clamp(macro + (billow * 0.36 + wisp * 0.18 * detailWeight) * edgeBand, 0.0, 1.0);
  }

  // 高空连续薄雾 / 卷云丝缕场（拉长流线 + 通透薄纱感）
  float cirrusField(vec2 p, float t) {
    vec4 w1 = sampleN(p * vec2(0.28, 0.52) + vec2(-t * 0.06, 0.0));
    vec2 flow = vec2((w1.r - 0.5) * 0.50, (w1.a - 0.5) * 0.20);

    vec4 c1 = sampleN(p * vec2(0.55, 1.15) + flow + vec2(-t * 0.10, t * 0.015));
    vec4 c2 = sampleN(p * vec2(1.25, 2.35) + flow * 0.8 + vec2(-t * 0.16, -t * 0.02));

    float veil = c1.r * 0.54 + c1.a * 0.24 + c2.b * 0.22;
    float patchMask = smoothstep(0.32, 0.78, w1.g * 0.60 + w1.r * 0.40);
    return veil * (0.35 + 0.65 * patchMask);
  }

  void main() {
    float aspect = u_resolution.x / max(1.0, u_resolution.y);
    vec2 uv = v_uv;

    // 仅在页面上半部分自然分布，向中线以下柔和渐隐融入天空
    float upperSkyMask = smoothstep(0.64, 0.12, uv.y);
    float highSkyMask = smoothstep(0.54, 0.04, uv.y);
    if (upperSkyMask < 0.002) discard;

    // 轻微透视感：越靠近顶部越开阔，越靠近上半屏下沿略微收紧压缩（模拟仰望真实天穹）
    float persp = mix(0.86, 1.24, smoothstep(0.0, 0.62, uv.y));
    vec2 skyP = vec2((uv.x - 0.5) * aspect, uv.y) * persp + u_seed;

    // 光源方向（右上方太阳）
    vec2 sunStep = vec2(0.065, -0.055);

    // =====================================================================
    // 1. 远景层：高空连绵薄雾与丝缕卷云（柔和过渡，自然衔接中景）
    // =====================================================================
    float aFar = 0.0;
    vec3 colFar = vec3(0.0);
    if (highSkyMask > 0.002) {
      vec3 scFar = computeScatter(uv, aspect, 0.0028);
      vec2 pFar = skyP * vec2(0.76, 1.18) + vec2(-u_time * 0.0040, 0.0) - scFar.xy * 0.65;
      float dFar = cirrusField(pFar, u_time * 0.018) - scFar.z * 0.55;
      aFar = smoothstep(0.44, 0.86, dFar) * highSkyMask * 0.46;
      if (aFar > 0.002) {
        colFar = mix(u_shadowColor, u_midColor, 0.72);
        colFar = mix(colFar, u_litColor, smoothstep(0.48, 0.88, dFar) * 0.45);
      }
    }

    // =====================================================================
    // 2. 中景层：连绵舒展的层积云带（与远/近景速度和柔度自然咬合）
    // =====================================================================
    vec3 scMid = computeScatter(uv, aspect, 0.0050);
    vec2 pMid = skyP * vec2(0.84, 1.22) + vec2(-u_time * 0.0072 + 3.1, 1.7) - scMid.xy * 0.9;

    float midSoftZone = sampleN(pMid * 0.26 + vec2(-u_time * 0.003, 0.4)).a;
    float midDetail = mix(0.34, 0.68, smoothstep(0.28, 0.72, midSoftZone));
    float dMid = cumulusField(pMid, u_time * 0.024, midDetail) - scMid.z * 0.75;

    float midFeather = mix(0.20, 0.12, smoothstep(0.28, 0.74, midSoftZone));
    float aMid = smoothstep(0.56 - midFeather, 0.56 + midFeather, dMid) * upperSkyMask * 0.72;

    // 中景柔和定向受光（无云像素跳过受光采样，数学完全等价）
    vec3 colMid = vec3(0.0);
    if (aMid > 0.003) {
      float dMidLit = cumulusField(pMid + sunStep * 0.80, u_time * 0.024, midDetail * 0.6);
      float midShadow = clamp((dMidLit - dMid) * 2.4 + 0.36, 0.0, 1.0);
      colMid = mix(u_litColor, u_midColor, smoothstep(0.10, 0.58, midShadow));
      colMid = mix(colMid, u_shadowColor, smoothstep(0.40, 0.92, midShadow) * 0.58);
    }

    // =====================================================================
    // 3. 近景层：柔和立体的蓬松积云（收敛高光防过曝、缩小与中景反差）
    // =====================================================================
    float nearMask = smoothstep(0.60, 0.12, uv.y);
    float aNear = 0.0;
    vec3 colNear = vec3(0.0);
    if (nearMask > 0.002) {
      vec3 scNear = computeScatter(uv, aspect, 0.0076);
      vec2 pNear = skyP * vec2(0.72, 1.12) + vec2(-u_time * 0.0110 + 7.4, 4.2) - scNear.xy * 1.15;

      // 近景云内部随机区域模糊（边缘柔度与中景平滑衔接，不显得硬切分层）
      float nearSoftZone = sampleN(pNear * 0.28 + vec2(-u_time * 0.004, 2.1)).a;
      float nearSharpness = smoothstep(0.24, 0.70, nearSoftZone);
      float dNear = cumulusField(pNear, u_time * 0.032, mix(0.45, 0.88, nearSharpness)) - scNear.z;

      float nearFeather = mix(0.18, 0.095, nearSharpness);
      float nearCore = smoothstep(0.56 - nearFeather, 0.56 + nearFeather, dNear);
      float nearHalo = smoothstep(0.42, 0.66, dNear) * 0.26;
      aNear = clamp(max(nearCore, nearHalo), 0.0, 1.0) * nearMask * 0.84;

      // 柔和体积光步进（无云像素跳过两次光照采样，数学完全等价）
      if (aNear > 0.003) {
        float dLit1 = cumulusField(pNear + sunStep * 0.60, u_time * 0.032, 0.60);
        float dLit2 = cumulusField(pNear + sunStep * 1.35, u_time * 0.032, 0.35);
        float opticalDepth = clamp((dLit1 - dNear) * 2.2 + (dLit2 - dNear) * 1.5, -0.35, 1.0);
        float thickness = smoothstep(0.48, 0.88, dNear);

        float shadeAmount = smoothstep(-0.18, 0.68, opticalDepth + thickness * 0.30 + 0.10);
        colNear = mix(u_litColor, u_midColor, smoothstep(0.05, 0.45, shadeAmount));
        colNear = mix(colNear, u_shadowColor, smoothstep(0.36, 0.90, shadeAmount) * 0.74);

        // 克制的向阳亮边（仅在极少数迎光峰顶提亮，杜绝大面积过曝）
        float silverLining = smoothstep(0.56, 0.84, dNear) * clamp(-opticalDepth * 1.5, 0.0, 1.0);
        colNear = mix(colNear, u_litColor, silverLining * 0.28);
      }
    }

    // =====================================================================
    // 从远到近做标准预乘 Alpha 合成（远景薄雾 -> 中景云带 -> 近景立体积云）
    // =====================================================================
    vec3 outCol = colFar * aFar;
    float outAlpha = aFar;

    outCol = colMid * aMid + outCol * (1.0 - aMid);
    outAlpha = aMid + outAlpha * (1.0 - aMid);

    outCol = colNear * aNear + outCol * (1.0 - aNear);
    outAlpha = aNear + outAlpha * (1.0 - aNear);

    if (outAlpha < 0.003) discard;
    gl_FragColor = vec4(outCol, outAlpha);
  }
`;

const NOISE_TEXTURE_SIZE = 256;
let cachedCloudSkyNoiseData: Uint8Array | null = null;

function getCachedCloudSkyNoiseData(): Uint8Array {
    if (!cachedCloudSkyNoiseData) {
        cachedCloudSkyNoiseData = createTileableNoiseTextureData(NOISE_TEXTURE_SIZE);
    }
    return cachedCloudSkyNoiseData;
}

/** 空闲预热天空噪点纹理，消除首次切换天空时的同步计算卡顿 */
export function prewarmCloudSkyNoise(): void {
    getCachedCloudSkyNoiseData();
}

/** 预烘焙 256x256 无缝可平铺多通道积云噪点纹理（R: fBM, G: 积云 Billow, B: 高频棉絮, A: 独立扭曲相位） */
function createTileableNoiseTextureData(size: number): Uint8Array {
    const data = new Uint8Array(size * size * 4);

    const hash2 = (ix: number, iy: number, period: number, seed: number): number => {
        const x = ((ix % period) + period) % period;
        const y = ((iy % period) + period) % period;
        let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
        n = (n ^ (n >>> 13)) >>> 0;
        n = Math.imul(n, 1274126177) >>> 0;
        return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
    };

    const valueNoise = (u: number, v: number, period: number, seed: number): number => {
        const x = u * period;
        const y = v * period;
        const ix = Math.floor(x);
        const iy = Math.floor(y);
        const fx = x - ix;
        const fy = y - iy;
        const ux = fx * fx * (3 - 2 * fx);
        const uy = fy * fy * (3 - 2 * fy);
        const a = hash2(ix, iy, period, seed);
        const b = hash2(ix + 1, iy, period, seed);
        const c = hash2(ix, iy + 1, period, seed);
        const d = hash2(ix + 1, iy + 1, period, seed);
        return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
    };

    const fbmTile = (u: number, v: number, basePeriod: number, octaves: number, seed: number): number => {
        let sum = 0;
        let amp = 0.5;
        let norm = 0;
        let p = basePeriod;
        for (let o = 0; o < octaves; o++) {
            sum += amp * valueNoise(u, v, p, seed + o * 17);
            norm += amp;
            p *= 2;
            amp *= 0.5;
        }
        return sum / norm;
    };

    const billowTile = (u: number, v: number, basePeriod: number, octaves: number, seed: number): number => {
        let sum = 0;
        let amp = 0.52;
        let norm = 0;
        let p = basePeriod;
        for (let o = 0; o < octaves; o++) {
            const n = valueNoise(u, v, p, seed + o * 29);
            const puff = 1.0 - Math.abs(n * 2.0 - 1.0);
            sum += amp * puff * puff;
            norm += amp;
            p *= 2;
            amp *= 0.48;
        }
        return sum / norm;
    };

    const count = size * size;
    const chR = new Float32Array(count);
    const chG = new Float32Array(count);
    const chB = new Float32Array(count);
    const chA = new Float32Array(count);

    let minR = 1, maxR = 0;
    let minG = 1, maxG = 0;
    let minB = 1, maxB = 0;
    let minA = 1, maxA = 0;

    for (let y = 0; y < size; y++) {
        const v = y / size;
        for (let x = 0; x < size; x++) {
            const u = x / size;
            const i = y * size + x;
            const r = fbmTile(u, v, 4, 4, 11);
            const g = billowTile(u, v, 6, 4, 37);
            const b = fbmTile(u, v, 12, 3, 73);
            const a = fbmTile(u, v, 5, 3, 109);
            chR[i] = r; if (r < minR) minR = r; if (r > maxR) maxR = r;
            chG[i] = g; if (g < minG) minG = g; if (g > maxG) maxG = g;
            chB[i] = b; if (b < minB) minB = b; if (b > maxB) maxB = b;
            chA[i] = a; if (a < minA) minA = a; if (a > maxA) maxA = a;
        }
    }

    const spanR = Math.max(1e-4, maxR - minR);
    const spanG = Math.max(1e-4, maxG - minG);
    const spanB = Math.max(1e-4, maxB - minB);
    const spanA = Math.max(1e-4, maxA - minA);

    for (let i = 0; i < count; i++) {
        const idx = i * 4;
        data[idx] = Math.round(((chR[i] - minR) / spanR) * 255);
        data[idx + 1] = Math.round(((chG[i] - minG) / spanG) * 255);
        data[idx + 2] = Math.round(((chB[i] - minB) / spanB) * 255);
        data[idx + 3] = Math.round(((chA[i] - minA) / spanA) * 255);
    }
    return data;
}

/** 根据毛玻璃默认天空时段平滑适配云朵受光面与体积暗部色调 */
function getCloudPalette(
    skyTimeMode: SkyTimeMode,
    isDefaultSky: boolean,
): { lit: [number, number, number]; mid: [number, number, number]; shadow: [number, number, number] } {
    if (!isDefaultSky) {
        return {
            lit: [0.96, 0.975, 0.995],
            mid: [0.87, 0.93, 0.985],
            shadow: [0.66, 0.82, 0.97],
        };
    }

    const hour = skyTimeMode === 'auto'
        ? new Date().getHours() + new Date().getMinutes() / 60
        : SKY_TIME_PRESETS[skyTimeMode];

    if (hour >= 20.5 || hour < 4.75) {
        return {
            lit: [0.62, 0.73, 0.88],
            mid: [0.45, 0.57, 0.75],
            shadow: [0.24, 0.35, 0.55],
        };
    }
    if (hour < 8.5) {
        return {
            lit: [0.97, 0.92, 0.89],
            mid: [0.88, 0.85, 0.91],
            shadow: [0.62, 0.72, 0.88],
        };
    }
    if (hour < 16.25) {
        return {
            lit: [0.96, 0.975, 0.995],
            mid: [0.87, 0.93, 0.985],
            shadow: [0.66, 0.82, 0.97],
        };
    }
    if (hour < 19.0) {
        return {
            lit: [0.96, 0.87, 0.83],
            mid: [0.86, 0.76, 0.83],
            shadow: [0.56, 0.58, 0.78],
        };
    }
    return {
        lit: [0.80, 0.80, 0.92],
        mid: [0.60, 0.65, 0.82],
        shadow: [0.34, 0.43, 0.65],
    };
}

export const CloudSkyEffect: React.FC<CloudSkyEffectProps> = React.memo(({
    skyTimeMode,
    isDefaultSky,
    className,
    style,
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const paletteRef = useRef(getCloudPalette(skyTimeMode, isDefaultSky));

    useEffect(() => {
        paletteRef.current = getCloudPalette(skyTimeMode, isDefaultSky);
        if (!isDefaultSky || skyTimeMode !== 'auto') return;
        const timer = window.setInterval(() => {
            paletteRef.current = getCloudPalette('auto', true);
        }, 60_000);
        return () => window.clearInterval(timer);
    }, [skyTimeMode, isDefaultSky]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const gl = canvas.getContext('webgl', {
            alpha: true,
            premultipliedAlpha: true,
            antialias: false,
            preserveDrawingBuffer: true,
        });
        if (!gl) return;

        const compile = (type: number, src: string): WebGLShader | null => {
            const shader = gl.createShader(type);
            if (!shader) return null;
            gl.shaderSource(shader, src);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                console.error('CloudSkyEffect shader compile error:', gl.getShaderInfoLog(shader));
                gl.deleteShader(shader);
                return null;
            }
            return shader;
        };

        const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
        const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
        if (!vs || !fs) return;

        const program = gl.createProgram();
        if (!program) return;
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            console.error('CloudSkyEffect program link error:', gl.getProgramInfoLog(program));
            gl.deleteProgram(program);
            gl.deleteShader(vs);
            gl.deleteShader(fs);
            return;
        }

        gl.useProgram(program);

        // 单张全屏四边形：零分块接缝、极低绘制开销
        const quadBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
        gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
            gl.STATIC_DRAW,
        );
        const posLoc = gl.getAttribLocation(program, 'a_pos');
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

        const noiseSize = NOISE_TEXTURE_SIZE;
        const noiseData = getCachedCloudSkyNoiseData();
        const noiseTex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, noiseTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, noiseSize, noiseSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseData);

        const loc = {
            noise: gl.getUniformLocation(program, 'u_noise'),
            resolution: gl.getUniformLocation(program, 'u_resolution'),
            time: gl.getUniformLocation(program, 'u_time'),
            seed: gl.getUniformLocation(program, 'u_seed'),
            litColor: gl.getUniformLocation(program, 'u_litColor'),
            midColor: gl.getUniformLocation(program, 'u_midColor'),
            shadowColor: gl.getUniformLocation(program, 'u_shadowColor'),
            hasClicks: gl.getUniformLocation(program, 'u_hasClicks'),
            clicks: gl.getUniformLocation(program, 'u_clicks[0]'),
        };

        gl.uniform1i(loc.noise, 0);
        // 每次打开新标签页随机云海相位，呈现不同的天空云景
        const seedX = Math.random() * 20;
        const seedY = Math.random() * 20;
        gl.uniform2f(loc.seed, seedX, seedY);

        let viewW = window.innerWidth;
        let viewH = window.innerHeight;

        const currentLit: [number, number, number] = [...paletteRef.current.lit];
        const currentMid: [number, number, number] = [...paletteRef.current.mid];
        const currentShadow: [number, number, number] = [...paletteRef.current.shadow];

        // 点击打散冲量队列（最多同时保留 6 个扩散波）
        const clicks: ClickImpulse[] = Array.from({ length: MAX_CLICKS }, () => ({
            x: 0,
            y: 0,
            age: 0,
            strength: 0,
            active: false,
        }));
        const clickUniformData = new Float32Array(MAX_CLICKS * 4);
        let nextClickSlot = 0;

        // 仅在真正绘制前同步调整画布尺寸，避免 resize 事件提前清空 WebGL 绘图缓冲区导致窗口缩放闪烁
        let needsResize = true;
        const applyResizeIfNeeded = () => {
            if (!needsResize) return;
            needsResize = false;
            viewW = window.innerWidth;
            viewH = window.innerHeight;
            // 云朵本身柔和蓬松，0.85~1.0 DPR 即可保持极高清晰度同时大幅降低 4K 屏像素着色开销
            const dpr = Math.min(window.devicePixelRatio || 1, 1.0);
            const w = Math.max(1, Math.round(viewW * dpr));
            const h = Math.max(1, Math.round(viewH * dpr));
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
                gl.viewport(0, 0, w, h);
            }
        };
        const handleResize = () => {
            needsResize = true;
        };

        let downX = 0;
        let downY = 0;
        let downPointerId: number | null = null;

        const isInteractiveTarget = (target: EventTarget | null): boolean => {
            if (!(target instanceof Element)) return false;
            return Boolean(target.closest(INTERACTIVE_UI_SELECTORS));
        };

        const handlePointerDown = (e: PointerEvent) => {
            if (e.button !== 0 || isInteractiveTarget(e.target)) return;
            downPointerId = e.pointerId;
            downX = e.clientX;
            downY = e.clientY;
        };

        const handlePointerUp = (e: PointerEvent) => {
            if (downPointerId !== e.pointerId) return;
            downPointerId = null;

            const dx = e.clientX - downX;
            const dy = e.clientY - downY;
            if (dx * dx + dy * dy > 36) return;
            if (isInteractiveTarget(e.target)) return;

            const uvX = e.clientX / Math.max(1, viewW);
            const uvY = e.clientY / Math.max(1, viewH);
            if (uvY > 0.65) return; // 仅在上半屏云区触发打散

            const slot = clicks[nextClickSlot];
            slot.x = uvX;
            slot.y = uvY;
            slot.age = 0.01;
            slot.strength = 1.0;
            slot.active = true;
            nextClickSlot = (nextClickSlot + 1) % MAX_CLICKS;
        };

        const resetPointerDown = () => {
            downPointerId = null;
        };

        let rafId: number | null = null;
        let lastRenderTime = performance.now();
        let isFirstFrame = true;
        let simTime = 0;
        let isHidden = document.visibilityState === 'hidden';
        let isContextLost = false;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        gl.clearColor(0, 0, 0, 0);

        const renderFrame = (now: number) => {
            if (isContextLost) return;

            const targetPalette = paletteRef.current;
            let hasActiveClicks = false;
            for (let i = 0; i < MAX_CLICKS; i++) {
                if (clicks[i].active) {
                    hasActiveClicks = true;
                    break;
                }
            }
            let isPaletteTransitioning = false;
            for (let k = 0; k < 3; k++) {
                if (
                    Math.abs(targetPalette.lit[k] - currentLit[k]) > 0.0005 ||
                    Math.abs(targetPalette.mid[k] - currentMid[k]) > 0.0005 ||
                    Math.abs(targetPalette.shadow[k] - currentShadow[k]) > 0.0005
                ) {
                    isPaletteTransitioning = true;
                    break;
                }
            }

            const minIntervalMs = getAdaptiveBgFrameIntervalMs(hasActiveClicks, isPaletteTransitioning);
            if (!isFirstFrame && !needsResize && now - lastRenderTime < minIntervalMs - 1) {
                if (!isHidden) {
                    rafId = requestAnimationFrame(renderFrame);
                }
                return;
            }

            applyResizeIfNeeded();
            const dt = isFirstFrame ? 0 : Math.min((now - lastRenderTime) / 1000, 0.12);
            lastRenderTime = now;
            isFirstFrame = false;

            const motionScale = reducedMotion ? 0.15 : 1.0;
            simTime += dt * motionScale;

            if (isPaletteTransitioning) {
                const colorLerp = Math.min(1, dt * 3.5);
                for (let k = 0; k < 3; k++) {
                    currentLit[k] += (targetPalette.lit[k] - currentLit[k]) * colorLerp;
                    currentMid[k] += (targetPalette.mid[k] - currentMid[k]) * colorLerp;
                    currentShadow[k] += (targetPalette.shadow[k] - currentShadow[k]) * colorLerp;
                }
            }

            hasActiveClicks = false;
            for (let i = 0; i < MAX_CLICKS; i++) {
                const c = clicks[i];
                if (c.active) {
                    c.age += dt;
                    if (c.age >= CLICK_LIFETIME) {
                        c.active = false;
                        c.strength = 0;
                    } else {
                        hasActiveClicks = true;
                    }
                }
                const base = i * 4;
                clickUniformData[base] = c.x;
                clickUniformData[base + 1] = c.y;
                clickUniformData[base + 2] = c.age;
                clickUniformData[base + 3] = c.active ? c.strength : 0;
            }

            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.uniform2f(loc.resolution, viewW, viewH);
            gl.uniform1f(loc.time, simTime);
            gl.uniform3fv(loc.litColor, currentLit);
            gl.uniform3fv(loc.midColor, currentMid);
            gl.uniform3fv(loc.shadowColor, currentShadow);
            gl.uniform1f(loc.hasClicks, hasActiveClicks ? 1.0 : 0.0);
            if (hasActiveClicks) {
                gl.uniform4fv(loc.clicks, clickUniformData);
            }

            gl.drawArrays(gl.TRIANGLES, 0, 6);

            if (!isHidden) {
                rafId = requestAnimationFrame(renderFrame);
            }
        };

        const handleVisibilityChange = () => {
            isHidden = document.visibilityState === 'hidden';
            if (isHidden) {
                if (rafId !== null) {
                    cancelAnimationFrame(rafId);
                    rafId = null;
                }
            } else if (rafId === null && !isContextLost) {
                lastRenderTime = performance.now();
                rafId = requestAnimationFrame(renderFrame);
            }
        };

        const handleContextLost = (e: Event) => {
            e.preventDefault();
            isContextLost = true;
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
        };

        window.addEventListener('resize', handleResize);
        window.addEventListener('pointerdown', handlePointerDown);
        window.addEventListener('pointerup', handlePointerUp);
        window.addEventListener('pointercancel', resetPointerDown);
        window.addEventListener('blur', resetPointerDown);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        canvas.addEventListener('webglcontextlost', handleContextLost);

        renderFrame(performance.now());

        return () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            window.removeEventListener('resize', handleResize);
            window.removeEventListener('pointerdown', handlePointerDown);
            window.removeEventListener('pointerup', handlePointerUp);
            window.removeEventListener('pointercancel', resetPointerDown);
            window.removeEventListener('blur', resetPointerDown);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            canvas.removeEventListener('webglcontextlost', handleContextLost);

            gl.deleteBuffer(quadBuffer);
            gl.deleteTexture(noiseTex);
            gl.deleteProgram(program);
            gl.deleteShader(vs);
            gl.deleteShader(fs);
        };
    }, []);

    return (
        <canvas
            ref={canvasRef}
            className={className}
            style={style}
            data-bg-layer="clouds"
            aria-hidden="true"
        />
    );
});
CloudSkyEffect.displayName = 'CloudSkyEffect';
