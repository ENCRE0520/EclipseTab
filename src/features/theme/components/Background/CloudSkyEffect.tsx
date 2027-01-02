import React, { useEffect, useRef } from 'react';
import { GRADIENT_PRESETS, getSkyColorsForMode, type SkyTimeMode } from '@/features/theme/constants/gradients';
import { getAdaptiveBgFrameIntervalMs } from '@/features/theme/utils/bgPerfMode';

interface CloudSkyEffectProps {
    skyTimeMode: SkyTimeMode;
    isDefaultSky: boolean;
    gradientId?: string | null;
    className?: string;
    style?: React.CSSProperties;
}

interface ClickImpulse {
    x: number;          // 屏幕归一化 X (0..1)
    y: number;          // 屏幕归一化 Y (0..1)
    age: number;        // 已经过秒数
    strength: number;   // 初始打散力度
    decaySpeed: number; // 消散恢复速率倍率（连续多点时平滑加速最早槽位恢复）
    active: boolean;
}

const MAX_CLICKS = 24;
const CLICK_LIFETIME = 11.0; // 点击消散后缓慢随风重新凝结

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
  uniform vec3 u_skyTopColor;
  uniform vec3 u_skyLowColor;
  uniform float u_hasClicks;
  uniform vec4 u_clicks[${MAX_CLICKS}]; // (uvX, uvY, age, strength)

  // 从预烘焙无缝噪点纹理构造连续多层 FBM（零分块、零矩形边界）
  vec4 sampleN(vec2 p) {
    return texture2D(u_noise, p);
  }

  // 计算柔和的宏观云量消散场：三瓣非对称平滑高斯 + 双尺度域扭曲 + 平滑外窗（零外圈截断环、零正圆轮廓），
  // 通过平滑降低 cumulusField 的大尺度包络 macro，让云朵自身的花菜起伏与棉絮自然长出柔和凹陷与空隙
  float computeDissipate(vec2 uv, vec2 pLayer, float aspect, float layerWindRatio, float baseRadius, float delay) {
    if (u_hasClicks < 0.5) return 0.0;
    float dissolve = 0.0;

    for (int i = 0; i < ${MAX_CLICKS}; i++) {
      vec4 ck = u_clicks[i];
      if (ck.w <= 0.001) break;

      float age = max(0.0, ck.z - delay);
      if (age <= 0.0001) continue;

      // 柔和化散（0~0.6s），自然留白后极缓慢重新凝结
      float rise = 1.0 - exp(-age * 3.8);
      float recondense = 1.0 - smoothstep(2.4, ${CLICK_LIFETIME.toFixed(1)}, age);
      float env = rise * recondense * recondense * ck.w;
      if (env < 0.002) continue;

      // 消散区域锁定在当前云层随风漂移的同一块云体上
      float perspCk = mix(0.86, 1.24, smoothstep(0.0, 0.62, ck.y));
      float driftX = (layerWindRatio * age) / max(0.35, perspCk * aspect);
      vec2 center = vec2(ck.x + driftX, ck.y);
      vec2 diff = uv - center;
      diff.x *= aspect;

      float radius = baseRadius * (1.0 + 0.34 * (1.0 - exp(-age * 0.95)));
      float dist2 = dot(diff, diff);
      float maxR = radius * 3.8;
      if (dist2 > maxR * maxR) continue;

      // 严格位于早退半径内的平滑径向衰减窗，确保外沿归零后再截断，彻底消除最外圈可见圆环
      float outerWindow = 1.0 - smoothstep(radius * 1.9, radius * 3.6, sqrt(dist2));

      // 每次点击独立随机倾角与三瓣非对称偏心高斯，打破单一中心正圆感
      vec2 h = fract(sin(vec2(
        dot(ck.xy, vec2(127.1, 311.7)),
        dot(ck.xy, vec2(269.5, 183.3))
      )) * 43758.5453);
      float ang = (h.x - 0.5) * 2.2;
      float ca = cos(ang);
      float sa = sin(ang);
      vec2 local = vec2(ca * diff.x - sa * diff.y, sa * diff.x + ca * diff.y);
      // 顺风横向舒展
      local *= vec2(0.74, 1.32);

      // 双尺度云湍流域扭曲 + 平滑斑块调制，让消散区域自然呈现不规则云隙
      vec4 wNoise = sampleN(pLayer * 0.62 + vec2(-age * 0.02, h.y * 0.7));
      vec4 pNoise = sampleN(pLayer * 1.18 + vec2(h.x * 1.3, -age * 0.015));
      vec2 warpVec = (vec2(wNoise.r, wNoise.a) - 0.5) * 1.35 + (vec2(pNoise.g, pNoise.b) - 0.5) * 0.65;
      vec2 warped = local + warpVec * radius;

      vec2 lobe1Offset = vec2((h.x - 0.5) * 0.45, (h.y - 0.5) * 0.35) * radius;
      vec2 lobe2Offset = vec2((h.y - 0.5) * 1.05, (0.5 - h.x) * 0.65) * radius;
      vec2 lobe3Offset = vec2((0.5 - h.x) * 0.90, (h.y - 0.5) * 0.75) * radius;
      float invR2 = 1.0 / max(1e-5, radius * radius);
      float g1 = exp(-dot(warped - lobe1Offset, warped - lobe1Offset) * invR2 * 1.55) * 0.92;
      float g2 = exp(-dot(warped - lobe2Offset, warped - lobe2Offset) * invR2 * 2.25) * 0.78;
      float g3 = exp(-dot(warped - lobe3Offset, warped - lobe3Offset) * invR2 * 2.65) * 0.68;
      float softLobe = 1.0 - (1.0 - g1) * (1.0 - g2) * (1.0 - g3);
      float cloudPatch = 0.42 + 0.85 * smoothstep(0.16, 0.84, wNoise.g * 0.55 + pNoise.r * 0.45);

      float localDissolve = clamp(softLobe * cloudPatch, 0.0, 1.0) * outerWindow * env;
      dissolve = 1.0 - (1.0 - dissolve) * (1.0 - localDissolve);
    }
    return clamp(dissolve, 0.0, 1.0);
  }

  // 连续的柔和积云/薄雾密度场（低反差大尺度包络 + 轻柔边缘棉絮，杜绝尖锐折痕与生硬明暗）
  float cumulusField(vec2 p, float t, float detailWeight, float erode) {
    vec4 n0 = sampleN(p * 0.30 + vec2(-t * 0.07, t * 0.015));
    // 域扭曲让云雾呈现被气流吹拂的柔和有机轮廓
    vec2 warp = (vec2(n0.r, n0.a) - 0.5) * 0.34;

    vec4 n1 = sampleN(p * 0.64 + warp + vec2(-t * 0.12, -t * 0.025));
    vec4 n2 = sampleN(p * 1.42 + warp * 0.70 + vec2(-t * 0.20, t * 0.04));
    vec4 n3 = sampleN(p * 2.95 + vec2(-t * 0.26, -t * 0.03));

    // 适度舒展的大尺度包络（1.28 避免非黑即白过曝与陡峭断层）
    float rawMacro = n0.r * 0.62 + n1.r * 0.38;
    float macro = clamp((rawMacro - 0.5) * 1.28 + 0.5 - erode * 0.72, 0.0, 1.0);

    // 轻柔的云冠起伏与边缘棉絮（收敛高频增益，保留通透轻盈的雾感）
    float billow = (n1.g * 0.60 + n2.g * 0.40) - 0.48;
    float wisp = (n2.b * 0.55 + n3.b * 0.45) - 0.50;
    float edgeBand = 1.0 - smoothstep(0.56, 0.94, macro) * 0.58;

    return clamp(macro + (billow * 0.24 + wisp * 0.11 * detailWeight) * edgeBand, 0.0, 1.0);
  }

  // 高空连续薄雾 / 卷云丝缕场（拉长流线 + 通透薄纱感）
  float cirrusField(vec2 p, float t, float erode) {
    vec4 w1 = sampleN(p * vec2(0.28, 0.52) + vec2(-t * 0.06, 0.0));
    vec2 flow = vec2((w1.r - 0.5) * 0.50, (w1.a - 0.5) * 0.20);

    vec4 c1 = sampleN(p * vec2(0.55, 1.15) + flow + vec2(-t * 0.10, t * 0.015));
    vec4 c2 = sampleN(p * vec2(1.25, 2.35) + flow * 0.8 + vec2(-t * 0.16, -t * 0.02));

    float veil = c1.r * 0.54 + c1.a * 0.24 + c2.b * 0.22;
    float patchMask = smoothstep(0.30, 0.80, w1.g * 0.60 + w1.r * 0.40 - erode * 0.52);
    return max(0.0, veil * (0.35 + 0.65 * patchMask) - erode * 0.26);
  }

  void main() {
    float aspect = u_resolution.x / max(1.0, u_resolution.y);
    vec2 uv = v_uv;

    // 仅在页面上半部分自然分布，向中线以下柔和渐隐融入背景天空
    float upperSkyMask = smoothstep(0.66, 0.08, uv.y);
    float highSkyMask = smoothstep(0.56, 0.04, uv.y);
    if (upperSkyMask < 0.002) discard;

    // 随屏幕垂直高度实时采样对应背景天色，让云雾暗部与薄边自然化入上下不同的背景色带
    float skyGradT = smoothstep(0.0, 0.62, uv.y);
    vec3 localSky = mix(u_skyTopColor, u_skyLowColor, skyGradT);
    vec3 localShadow = mix(u_shadowColor, localSky, 0.46);
    vec3 localMid = mix(u_midColor, localSky, 0.16);
    // 顶部更深邃的天穹处略微收敛云顶亮度，避免暗色天顶下云雾发白过曝
    vec3 localLit = mix(u_litColor, localMid, (1.0 - skyGradT) * 0.18);

    // 轻微透视感：越靠近顶部越开阔，越靠近上半屏下沿略微收紧压缩（模拟仰望真实天穹）
    float persp = mix(0.86, 1.24, skyGradT);
    vec2 skyP = vec2((uv.x - 0.5) * aspect, uv.y) * persp + u_seed;

    // 光源方向（右上方太阳，拉宽采样步距以获得丝滑的大尺度散射渐变）
    vec2 sunStep = vec2(0.085, -0.068);

    // =====================================================================
    // 1. 远景层：高空连绵薄雾与丝缕卷云（极轻透，与背景天空无缝衔接）
    // =====================================================================
    float aFar = 0.0;
    vec3 colFar = vec3(0.0);
    if (highSkyMask > 0.002) {
      vec2 pFar = skyP * vec2(0.76, 1.18) + vec2(-u_time * 0.0040, 0.0);
      float disFar = computeDissipate(uv, pFar, aspect, 0.00526, 0.125, 0.08);
      float dFar = cirrusField(pFar, u_time * 0.018, disFar);
      aFar = smoothstep(0.36, 0.88, dFar) * highSkyMask * 0.34;
      if (aFar > 0.002) {
        colFar = mix(localShadow, localMid, 0.65);
        colFar = mix(colFar, localLit, smoothstep(0.45, 0.92, dFar) * 0.34);
      }
    }

    // =====================================================================
    // 2. 中景层：连绵舒展的柔和层积云带（宽羽化 + 低频柔和受光，消除尖锐明暗）
    // =====================================================================
    vec2 pMid = skyP * vec2(0.84, 1.22) + vec2(-u_time * 0.0072 + 3.1, 1.7);
    float disMid = computeDissipate(uv, pMid, aspect, 0.00857, 0.110, 0.04);

    float midSoftZone = sampleN(pMid * 0.26 + vec2(-u_time * 0.003, 0.4)).a;
    float midDetail = mix(0.28, 0.56, smoothstep(0.24, 0.76, midSoftZone));
    float dMid = cumulusField(pMid, u_time * 0.024, midDetail, disMid);

    float midFeather = mix(0.26, 0.17, smoothstep(0.24, 0.76, midSoftZone));
    float aMid = smoothstep(0.54 - midFeather, 0.54 + midFeather, dMid) * upperSkyMask * 0.50;

    // 中景采用低频宏观受光，杜绝高频浮雕感与明暗断层
    vec3 colMid = vec3(0.0);
    if (aMid > 0.003) {
      float dMidLit = cumulusField(pMid + sunStep * 1.05, u_time * 0.024, 0.14, disMid);
      float midOd = (dMidLit - dMid) * 1.05 + (dMid - 0.5) * 0.22;
      float midShade = smoothstep(-0.34, 0.86, midOd + 0.24);
      colMid = mix(localLit, localMid, smoothstep(0.0, 0.66, midShade));
      colMid = mix(colMid, localShadow, smoothstep(0.26, 1.0, midShade) * 0.52);
      // 薄边轻柔融入背景天色
      colMid = mix(localSky, colMid, smoothstep(0.0, 0.42, aMid));
    }

    // =====================================================================
    // 3. 近景层：轻盈通透的柔雾积云（柔和体积散射 + 克制高光防过曝）
    // =====================================================================
    float nearMask = smoothstep(0.62, 0.10, uv.y);
    float aNear = 0.0;
    vec3 colNear = vec3(0.0);
    if (nearMask > 0.002) {
      vec2 pNear = skyP * vec2(0.72, 1.12) + vec2(-u_time * 0.0110 + 7.4, 4.2);
      float disNear = computeDissipate(uv, pNear, aspect, 0.01528, 0.095, 0.0);

      float nearSoftZone = sampleN(pNear * 0.28 + vec2(-u_time * 0.004, 2.1)).a;
      float nearSharpness = smoothstep(0.22, 0.74, nearSoftZone);
      float dNear = cumulusField(pNear, u_time * 0.032, mix(0.35, 0.68, nearSharpness), disNear);

      float nearFeather = mix(0.24, 0.15, nearSharpness);
      float nearCore = smoothstep(0.55 - nearFeather, 0.55 + nearFeather, dNear);
      float nearHalo = smoothstep(0.36, 0.68, dNear) * 0.24;
      aNear = clamp(max(nearCore, nearHalo), 0.0, 1.0) * nearMask * 0.62;

      // 宽步距低频柔和体积散射：平滑过渡云顶到云腹，杜绝生硬明暗交界线和白块过曝
      if (aNear > 0.003) {
        float dLit1 = cumulusField(pNear + sunStep * 0.85, u_time * 0.032, 0.18, disNear);
        float dLit2 = cumulusField(pNear + sunStep * 1.95, u_time * 0.032, 0.05, disNear);
        float opticalDepth = (dLit1 - dNear) * 0.92 + (dLit2 - dNear) * 0.68;
        float thickness = smoothstep(0.34, 0.92, dNear);

        float shadeAmount = smoothstep(-0.38, 0.92, opticalDepth + thickness * 0.24 + 0.22);
        // 用略带过渡的柔和高光色起步，避免大片迎光面死白过曝
        vec3 crestCol = mix(localMid, localLit, 0.88);
        colNear = mix(crestCol, localMid, smoothstep(0.0, 0.64, shadeAmount));
        colNear = mix(colNear, localShadow, smoothstep(0.28, 1.0, shadeAmount) * 0.56);

        // 极克制的迎光薄纱微光，保留层次不刺眼
        float softRim = smoothstep(0.52, 0.88, dNear) * (1.0 - smoothstep(-0.32, 0.02, opticalDepth));
        colNear = mix(colNear, localLit, softRim * 0.14);
        // 边缘薄雾与背景天色平滑融合
        colNear = mix(localSky, colNear, smoothstep(0.0, 0.36, aNear));
      }
    }

    // =====================================================================
    // 从远到近做标准预乘 Alpha 合成（远景薄雾 -> 中景云带 -> 近景柔雾积云）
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

type RgbTuple = [number, number, number];

interface CloudSkyPalette {
    lit: RgbTuple;
    mid: RgbTuple;
    shadow: RgbTuple;
    skyTop: RgbTuple;
    skyLow: RgbTuple;
}

function hexToRgb01(hex: string): RgbTuple {
    const clean = hex.startsWith('#') ? hex.slice(1) : hex;
    return [
        parseInt(clean.slice(0, 2), 16) / 255,
        parseInt(clean.slice(2, 4), 16) / 255,
        parseInt(clean.slice(4, 6), 16) / 255,
    ];
}

function mixRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
    return [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ];
}

function rgbLuma(c: RgbTuple): number {
    return c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
}

/** 从当前背景（默认动态天空 6 色标或自定义预设渐变）连续推导云雾配色，防止过曝并与背景自然融合 */
function getCloudPalette(
    skyTimeMode: SkyTimeMode,
    isDefaultSky: boolean,
    gradientId?: string | null,
): CloudSkyPalette {
    let skyTop: RgbTuple;
    let skyMid: RgbTuple;
    let skyLow: RgbTuple;
    let horizon: RgbTuple;

    if (isDefaultSky) {
        const [c0, c1, c2, c3, c4, c5] = getSkyColorsForMode(skyTimeMode).map(hexToRgb01);
        skyTop = mixRgb(c0, c1, 0.45);
        skyMid = mixRgb(c1, c2, 0.55);
        skyLow = mixRgb(c2, c3, 0.58);
        horizon = mixRgb(c4, c5, 0.55);
    } else {
        const preset = GRADIENT_PRESETS.find((p) => p.id === gradientId);
        const hexMatches = preset?.gradient.match(/#[0-9a-fA-F]{6}/g);
        if (hexMatches && hexMatches.length >= 2) {
            // createArchedGradient 按 position 从大到小排列，反转后索引 0 为顶部、末尾为底部
            const stops = [...hexMatches].reverse().map(hexToRgb01);
            const sampleAt = (t: number): RgbTuple => {
                const scaled = Math.max(0, Math.min(1, t)) * (stops.length - 1);
                const idx = Math.floor(scaled);
                const frac = scaled - idx;
                return mixRgb(stops[idx], stops[Math.min(stops.length - 1, idx + 1)], frac);
            };
            skyTop = sampleAt(0.08);
            skyMid = sampleAt(0.32);
            skyLow = sampleAt(0.58);
            horizon = sampleAt(0.88);
        } else {
            skyTop = [0.28, 0.52, 0.78];
            skyMid = [0.48, 0.69, 0.88];
            skyLow = [0.68, 0.82, 0.94];
            horizon = [0.85, 0.91, 0.97];
        }
    }

    const upperLuma = rgbLuma(skyMid);
    const horizonLuma = rgbLuma(horizon);
    const brightness = Math.max(0, Math.min(1, (upperLuma * 0.55 + horizonLuma * 0.45 - 0.14) / 0.66));

    // 受光面始终带有背景地平光色温且克制峰值亮度，绝不在暗天顶或晴空下过曝死白
    const softWhite: RgbTuple = [0.92, 0.94, 0.96];
    const litBase = mixRgb(skyLow, horizon, 0.62);
    const lit = mixRgb(litBase, softWhite, 0.22 + 0.34 * brightness);
    // 中间调与暗部紧密跟随背景中上空色调，使明暗过渡柔和自然
    const mid = mixRgb(mixRgb(skyMid, skyLow, 0.55), lit, 0.46);
    const shadow = mixRgb(mixRgb(skyTop, skyMid, 0.62), mid, 0.36);

    return { lit, mid, shadow, skyTop, skyLow };
}

export const CloudSkyEffect: React.FC<CloudSkyEffectProps> = React.memo(({
    skyTimeMode,
    isDefaultSky,
    gradientId,
    className,
    style,
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const paletteRef = useRef(getCloudPalette(skyTimeMode, isDefaultSky, gradientId));

    useEffect(() => {
        paletteRef.current = getCloudPalette(skyTimeMode, isDefaultSky, gradientId);
        if (!isDefaultSky || skyTimeMode !== 'auto') return;
        const timer = window.setInterval(() => {
            paletteRef.current = getCloudPalette('auto', true, gradientId);
        }, 60_000);
        return () => window.clearInterval(timer);
    }, [skyTimeMode, isDefaultSky, gradientId]);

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
            skyTopColor: gl.getUniformLocation(program, 'u_skyTopColor'),
            skyLowColor: gl.getUniformLocation(program, 'u_skyLowColor'),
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

        const currentLit: RgbTuple = [...paletteRef.current.lit];
        const currentMid: RgbTuple = [...paletteRef.current.mid];
        const currentShadow: RgbTuple = [...paletteRef.current.shadow];
        const currentSkyTop: RgbTuple = [...paletteRef.current.skyTop];
        const currentSkyLow: RgbTuple = [...paletteRef.current.skyLow];

        // 点击消散队列（支持最多 24 个同时存在的消散区域，近距离自动合并、高并发时平滑加速旧槽位恢复）
        const clicks: ClickImpulse[] = Array.from({ length: MAX_CLICKS }, () => ({
            x: 0,
            y: 0,
            age: 0,
            strength: 0,
            decaySpeed: 1.0,
            active: false,
        }));
        const clickUniformData = new Float32Array(MAX_CLICKS * 4);

        const computeClickEnv = (age: number, strength: number): number => {
            if (age <= 0 || age >= CLICK_LIFETIME) return 0;
            const rise = 1 - Math.exp(-age * 3.8);
            const t = Math.max(0, Math.min(1, (age - 2.4) / (CLICK_LIFETIME - 2.4)));
            const recondense = 1 - t * t * (3 - 2 * t);
            return rise * recondense * recondense * strength;
        };

        const allocateClickSlot = (uvX: number, uvY: number): ClickImpulse | null => {
            let freeSlot: ClickImpulse | null = null;
            let activeCount = 0;
            let oldestIdx = -1;
            let oldestAge = -1;
            let weakestIdx = 0;
            let weakestEnv = Infinity;

            for (let i = 0; i < MAX_CLICKS; i++) {
                const c = clicks[i];
                if (!c.active) {
                    if (!freeSlot) freeSlot = c;
                    continue;
                }
                // 重复点击同一小块区域时直接平滑续期，不浪费槽位
                const ddx = c.x - uvX;
                const ddy = c.y - uvY;
                if (ddx * ddx + ddy * ddy < 0.0012) {
                    c.age = Math.min(c.age, 0.35);
                    c.strength = 1.0;
                    c.decaySpeed = 1.0;
                    return null;
                }
                activeCount++;
                if (c.age > 0.65 && c.decaySpeed < 3.5 && c.age > oldestAge) {
                    oldestAge = c.age;
                    oldestIdx = i;
                }
                const env = computeClickEnv(c.age, c.strength);
                if (env < weakestEnv) {
                    weakestEnv = env;
                    weakestIdx = i;
                }
            }

            if (activeCount >= MAX_CLICKS - 6 && oldestIdx >= 0) {
                clicks[oldestIdx].decaySpeed = 3.5;
            }
            return freeSlot ?? clicks[weakestIdx];
        };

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

            const slot = allocateClickSlot(uvX, uvY);
            if (slot) {
                slot.x = uvX;
                slot.y = uvY;
                slot.age = 0.01;
                slot.strength = 1.0;
                slot.decaySpeed = 1.0;
                slot.active = true;
            }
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
                    Math.abs(targetPalette.shadow[k] - currentShadow[k]) > 0.0005 ||
                    Math.abs(targetPalette.skyTop[k] - currentSkyTop[k]) > 0.0005 ||
                    Math.abs(targetPalette.skyLow[k] - currentSkyLow[k]) > 0.0005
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
                    currentSkyTop[k] += (targetPalette.skyTop[k] - currentSkyTop[k]) * colorLerp;
                    currentSkyLow[k] += (targetPalette.skyLow[k] - currentSkyLow[k]) * colorLerp;
                }
            }

            let activeWriteIdx = 0;
            let oldestActiveIdx = -1;
            let oldestActiveAge = -1;
            for (let i = 0; i < MAX_CLICKS; i++) {
                const c = clicks[i];
                if (!c.active) continue;
                c.age += dt * c.decaySpeed;
                if (c.age >= CLICK_LIFETIME) {
                    c.active = false;
                    c.strength = 0;
                    c.decaySpeed = 1.0;
                    continue;
                }
                if (c.age > 0.65 && c.decaySpeed < 5.2 && c.age > oldestActiveAge) {
                    oldestActiveAge = c.age;
                    oldestActiveIdx = i;
                }
                const base = activeWriteIdx * 4;
                clickUniformData[base] = c.x;
                clickUniformData[base + 1] = c.y;
                clickUniformData[base + 2] = c.age;
                clickUniformData[base + 3] = c.strength;
                activeWriteIdx++;
            }
            if (activeWriteIdx >= MAX_CLICKS - 2 && oldestActiveIdx >= 0) {
                clicks[oldestActiveIdx].decaySpeed = 5.2;
            }
            if (activeWriteIdx < MAX_CLICKS) {
                clickUniformData[activeWriteIdx * 4 + 3] = 0;
            }
            hasActiveClicks = activeWriteIdx > 0;

            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.uniform2f(loc.resolution, viewW, viewH);
            gl.uniform1f(loc.time, simTime);
            gl.uniform3fv(loc.litColor, currentLit);
            gl.uniform3fv(loc.midColor, currentMid);
            gl.uniform3fv(loc.shadowColor, currentShadow);
            gl.uniform3fv(loc.skyTopColor, currentSkyTop);
            gl.uniform3fv(loc.skyLowColor, currentSkyLow);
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
