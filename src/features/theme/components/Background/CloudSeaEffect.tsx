import React, { useEffect, useRef } from 'react';
import { getSkyColorsForMode, type SkyTimeMode } from '@/features/theme/constants/gradients';
import { getAdaptiveBgFrameIntervalMs } from '@/features/theme/utils/bgPerfMode';

interface CloudSeaEffectProps {
    skyTimeMode: SkyTimeMode;
    isDefaultSky: boolean;
    className?: string;
    style?: React.CSSProperties;
}

interface ClickImpulse {
    worldX: number;     // 射线命中的 3D 云体表面世界坐标 X
    worldY: number;     // 射线命中的 3D 云体表面世界坐标 Y
    worldZ: number;     // 射线命中的 3D 云体表面世界坐标 Z
    baseRadius: number; // 点击处的 3D 消散半径（随透视深度自适应）
    seedX: number;      // 每次点击独立的噪点偏移，避免重复轮廓
    seedY: number;
    age: number;        // 已经过秒数
    strength: number;   // 初始消散力度
    decaySpeed: number; // 消散恢复速率倍率（连续多点时平滑加速最早槽位恢复）
    active: boolean;
}

const MAX_CLICKS = 20;
const CLICK_LIFETIME = 11.0;

// 与 CloudSkyEffect / GlobeTexture 保持一致：点击交互元素或贴纸时不触发拨散云海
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

// 全屏四边形顶点着色器（v_texUv.y = 0 为纹理底边，v_screenUv.y = 0 为屏幕顶部、1 为屏幕底部）
const QUAD_VERT_SRC = `
  attribute vec2 a_pos;
  varying vec2 v_texUv;
  varying vec2 v_screenUv;
  void main() {
    v_texUv = a_pos * 0.5 + 0.5;
    v_screenUv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

// Pass 1：Nubis Perlin-Worley 真 3D 体积云海光线步进（自然横向舒展积云体 + 风切非对称形态 + 边缘加权表面起伏 + Beer-Lambert 定向光照）
const VOLUMETRIC_FRAG_SRC = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif

  varying vec2 v_screenUv;

  uniform sampler2D u_noise;
  uniform vec2 u_res;
  uniform float u_timeBreath;
  uniform vec3 u_camPos;
  uniform vec3 u_sunColor;
  uniform vec3 u_skyAmbColor;
  uniform vec3 u_deepColor;
  uniform vec3 u_hazeColor;
  uniform float u_hasClicks;
  uniform vec4 u_clickPos[${MAX_CLICKS}];  // (worldX, worldY, worldZ, currentRadius)
  uniform vec4 u_clickMeta[${MAX_CLICKS}]; // (env, seedX, seedY, 0.0)

  // 无周期各向同性 2D 静态哈希（彻底消除 Bayer 正交网格与 IGN 斜向网格）
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float remap(float val, float lo1, float hi1, float lo2, float hi2) {
    return lo2 + (val - lo1) / max(1e-5, hi1 - lo1) * (hi2 - lo2);
  }

  // 伪 3D 无缝体积采样（沿 Y 轴双切片平滑插值）
  vec4 sample3DVol(vec3 p) {
    float yScaled = p.y * 0.90;
    float iy = floor(yScaled);
    float fy = yScaled - iy;
    fy = fy * fy * (3.0 - 2.0 * fy);

    vec4 s0 = texture2D(u_noise, vec2(p.x + iy * 0.37, p.z + iy * 0.53));
    vec4 s1 = texture2D(u_noise, vec2(p.x + (iy + 1.0) * 0.37, p.z + (iy + 1.0) * 0.53));
    return mix(s0, s1, fy);
  }

  // Nubis Perlin-Worley 真 3D 体积积云密度场：y in [0.0, 3.65]
  float sampleCloudDensity(vec3 p, int detailLevel) {
    if (p.y <= 0.0 || p.y >= 3.72) return 0.0;
    // 随高度轻微风切倾斜：打破呆板的垂直对称，形成自然舒展的积云轮廓
    float sx = p.x + p.y * 0.36;
    float sz = p.z + p.y * 0.18;

    // 宏观平滑域扭曲：形成完全非对称、无规律网格的自然云群
    vec4 warp = texture2D(u_noise, vec2(sx * 0.012 + 0.13, sz * 0.012 + 0.41));
    float wx = sx + (warp.r - 0.5) * 7.8;
    float wz = sz + (warp.a - 0.5) * 7.8;

    // 超大尺度天气锋面 + 极缓慢时间呼吸（u_timeBreath 帧内常量已提升至 CPU uniform，零每像素 sin 开销）
    vec4 wFront = texture2D(u_noise, vec2(wx * 0.0045 + 0.37, wz * 0.0045 + 0.61));
    float weatherBias = (wFront.r - 0.5) * 0.34 + u_timeBreath;

    // 多尺度天气分布图：生成高低错落的积云带与柔和云谷
    vec4 wMacro = texture2D(u_noise, vec2(wx * 0.015 + 0.11, wz * 0.015 + 0.27));
    vec4 wMid   = texture2D(u_noise, vec2(wx * 0.036 + 0.57, wz * 0.036 + 0.43));

    float covRaw = wMacro.r * 0.48 + wMid.g * 0.52 + 0.05 + weatherBias;
    float coverage = smoothstep(0.02, 0.74, covRaw);

    float hSig = wMacro.a * 0.52 + wMid.g * 0.56 + weatherBias * 0.45;
    float clusterH = 0.85 + smoothstep(0.08, 0.86, hSig) * 2.75;
    float hFrac = p.y / max(0.40, clusterH);

    // 经典积云垂直剖面：宽阔相连云底 + 饱满中腹 + 自然收敛云冠
    float bottomGrad = smoothstep(0.0, 0.12, hFrac);
    float topGrad = smoothstep(1.03, 0.35, hFrac);
    float heightGrad = bottomGrad * topGrad;
    if (coverage * heightGrad < 0.015) return 0.0;

    // 主体 3D Perlin-Worley 积云体积（丰盈饱满的横向舒展云海，彻底杜绝稀疏空洞）
    vec4 vBody = sample3DVol(vec3(wx * 0.045, p.y * 0.22, wz * 0.045));
    float baseCloud = clamp(remap(vBody.g, 0.12 + 0.24 * hFrac, 0.84, 0.0, 1.0), 0.0, 1.0);
    float d = baseCloud * coverage * heightGrad;

    if (detailLevel >= 1 && d > 0.005) {
      // 边缘加权表面雕琢：只在云体外表面雕刻自然蓬松凹凸，绝不把云芯挖空
      vec4 vDet = sample3DVol(vec3(wx * 0.115 + 0.31, p.y * 0.42, wz * 0.115 + 0.17));
      float edgeW = smoothstep(0.0, 0.28, d) * (1.0 - smoothstep(0.32, 0.82, d));
      d -= (1.0 - vDet.b) * 0.24 * (0.25 + 0.75 * edgeW) * smoothstep(0.06, 0.82, hFrac);
    }

    if (detailLevel >= 2 && d > 0.005) {
      // 三级轻柔花菜状云冠起伏
      vec4 vFine = sample3DVol(vec3(wx * 0.225 + 0.67, p.y * 0.68, wz * 0.225 + 0.49));
      d -= (1.0 - vFine.b) * 0.10 * smoothstep(0.16, 0.90, hFrac);
    }

    // 3D 世界空间局部体积消散：锚定于射线精确命中的云体表面 (worldX, worldY, worldZ)
    // 使用局部 3D 扁球包络而非无限垂直柱体，点击后景云绝不会误伤前景云
    if (u_hasClicks > 0.5 && d > 0.002) {
      float dissolve = 0.0;
      for (int k = 0; k < ${MAX_CLICKS}; k++) {
        vec4 cm = u_clickMeta[k]; // (env, seedX, seedY, 0.0)
        if (cm.x <= 0.001) break;
        vec4 cp = u_clickPos[k]; // (worldX, worldY, worldZ, currentRadius)
        vec3 dXYZ = p - cp.xyz;
        float rad = cp.w;
        // 水平略舒展、垂直收敛到单团云厚，确保只作用于被点中的那一小块云
        vec3 scaled = vec3(dXYZ.x * 0.85, dXYZ.y * 1.45, dXYZ.z * 0.85);
        float dist2 = dot(scaled, scaled);
        float maxR = rad * 1.95;
        if (dist2 < maxR * maxR) {
          // 严格在早退球壳内平滑归零，杜绝任何球面截断边界
          float outerW = 1.0 - smoothstep(1.15, 1.88, sqrt(dist2) / max(0.01, rad));
          // 沿云海 3D 湍流做域扭曲 + 多频丝缕侵蚀，使消散边缘自然不规则
          vec4 wN = texture2D(u_noise, p.xz * 0.065 + vec2(p.y * 0.12 + cm.y, -p.y * 0.08 + cm.z));
          vec3 warp3 = vec3(
            clamp((wN.r - 0.5) * 2.2, -0.5, 0.5),
            clamp((wN.g - 0.5) * 1.6, -0.4, 0.4),
            clamp((wN.a - 0.5) * 2.2, -0.5, 0.5)
          );
          float nd = length(scaled + warp3 * (rad * 0.72)) / max(0.01, rad);
          vec4 nWisp = texture2D(u_noise, p.xz * 0.19 + vec2(-p.y * 0.21, p.y * 0.17));
          float ridge = clamp(((wN.b * 0.55 + nWisp.b * 0.45) - 0.5) * 2.4, -0.55, 0.55);
          float localD = (1.0 - smoothstep(0.06, 1.15, nd + ridge * 0.72)) * outerW * cm.x;
          dissolve = 1.0 - (1.0 - dissolve) * (1.0 - localD);
        }
      }
      if (dissolve > 0.001) {
        d = max(0.0, d - dissolve * 0.58) * (1.0 - dissolve * 0.75);
      }
    }

    return clamp(d * 3.80, 0.0, 1.0);
  }

  void main() {
    vec2 uv = v_screenUv;
    if (uv.y < 0.16) {
      gl_FragColor = vec4(0.0);
      return;
    }
    float aspect = u_res.x / max(1.0, u_res.y);

    // 高空广角机窗透视：平直远方天际线位于 uv.y = 0.30（保持射线笔直，零画布变形）
    float fovScale = 0.82;
    vec3 rd = normalize(vec3(
      (uv.x - 0.5) * 2.0 * aspect * fovScale,
      (0.30 - uv.y) * 1.04,
      1.0
    ));

    // 高空悠闲巡航机位（帧内常量已提升至 CPU uniform）
    float camX = u_camPos.x;
    float camY = u_camPos.y;
    float camZ = u_camPos.z;
    vec3 sunDir = normalize(vec3(0.65, 0.54, 0.53));

    vec3 accumCol = vec3(0.0);
    float trans = 1.0;

    if (rd.y < -0.007) {
      float maxDist = 152.0;
      float tEnter = clamp((3.65 - camY) / rd.y, 1.5, maxDist);
      float tExit  = clamp((0.00 - camY) / rd.y, tEnter + 0.1, maxDist);
      float tSpan = tExit - tEnter;
      float jitter = hash12(gl_FragCoord.xy) * 0.28;

      const int STEPS = 44;
      for (int i = 0; i < STEPS; i++) {
        if (trans < 0.015) break;

        float fi = float(i);
        float u0 = (fi + jitter) / float(STEPS);
        float u1 = (fi + 1.0 + jitter) / float(STEPS);
        float t0 = tEnter + tSpan * (u0 * 0.72 + u0 * u0 * 0.28);
        float t1 = tEnter + tSpan * (u1 * 0.72 + u1 * u1 * 0.28);
        float tMid = 0.5 * (t0 + t1);
        float dt = max(0.05, t1 - t0);

        vec3 p = vec3(camX + rd.x * tMid, camY + rd.y * tMid, camZ + rd.z * tMid);
        float dens = sampleCloudDensity(p, 2);
        float farFade = smoothstep(maxDist, 75.0, tMid);
        dens *= farFade;

        if (dens > 0.005) {
          // 侧上方日光 Beer-Lambert 两步定向散射，刻画明快雪白受光面与柔和冰蓝背光面
          float dS1 = sampleCloudDensity(p + sunDir * 0.65, 1);
          float dS2 = sampleCloudDensity(p + sunDir * 2.35, 0);
          float sunOd = dS1 * 1.15 + dS2 * 1.65;

          float beer = exp(-sunOd * 1.65);
          float directLit = clamp(beer * 0.84 + exp(-sunOd * 0.42) * 0.22, 0.0, 1.0);
          float hAmb = smoothstep(0.0, 3.10, p.y);

          vec3 ambCol = mix(u_deepColor, u_skyAmbColor, hAmb);
          vec3 col = mix(ambCol, u_sunColor, smoothstep(0.14, 0.84, directLit));

          // 连续空气透视：越远越柔和地融入天际清透蓝白水雾
          float hazeF = 1.0 - exp(-max(0.0, tMid - 20.0) * 0.0175);
          col = mix(col, u_hazeColor, min(0.88, hazeF * 0.88));

          float stepA = 1.0 - exp(-dens * dt * 1.75);
          float weight = trans * stepA;
          accumCol += col * weight;
          trans *= (1.0 - stepA);
        }
      }
    }

    float outA = 1.0 - trans;

    // 云谷下方清透雾底（仅在低矮云谷被点击消散处柔和减薄，不影响高层前景云后方视野）
    float floorA = smoothstep(0.31, 0.56, uv.y) * 0.86;
    if (u_hasClicks > 0.5 && rd.y < -0.007) {
      float floorDis = 0.0;
      for (int k = 0; k < ${MAX_CLICKS}; k++) {
        vec4 cm = u_clickMeta[k];
        if (cm.x <= 0.001) break;
        vec4 cp = u_clickPos[k];
        float lowWeight = smoothstep(2.6, 0.7, cp.y);
        if (lowWeight > 0.01) {
          float tHitPlane = clamp((cp.y - camY) / rd.y, 1.5, 152.0);
          vec2 fXZ = vec2(camX + rd.x * tHitPlane, camZ + rd.z * tHitPlane);
          vec2 dXZ = fXZ - cp.xz;
          float rad = cp.w * 0.88;
          float dist2 = dot(dXZ, dXZ);
          if (dist2 < rad * rad * 2.89) {
            float nd = sqrt(dist2) / max(0.01, rad);
            float outerW = 1.0 - smoothstep(1.05, 1.65, nd);
            float nB = clamp((texture2D(u_noise, fXZ * 0.08).r - 0.5) * 2.2, -0.5, 0.5);
            float localF = (1.0 - smoothstep(0.12, 1.10, nd + nB * 0.55)) * outerW * cm.x * lowWeight;
            floorDis = 1.0 - (1.0 - floorDis) * (1.0 - localF);
          }
        }
      }
      floorA *= (1.0 - floorDis * 0.55);
    }
    vec3 floorCol = mix(u_hazeColor, u_skyAmbColor * 0.36 + u_sunColor * 0.64, smoothstep(0.33, 0.88, uv.y));
    accumCol += trans * floorCol * floorA;
    outA += trans * floorA;

    // 平直远方天际线的轻柔大气薄雾过渡（无生硬亮带）
    float veilDy = (uv.y - 0.31) / 0.085;
    float hVeil = exp(-(veilDy * veilDy)) * 0.22 * smoothstep(0.16, 0.32, uv.y);
    accumCol += (1.0 - outA) * u_hazeColor * hVeil;
    outA = clamp(outA + (1.0 - outA) * hVeil, 0.0, 1.0);

    gl_FragColor = vec4(clamp(accumCol, vec3(0.0), vec3(outA)), outA);
  }
`;

// Pass 2：水平 9-tap 高斯光学柔焦（平滑高频交错梯度抖动并赋予自然浅景深）
const BLUR_H_FRAG_SRC = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif

  varying vec2 v_texUv;
  uniform sampler2D u_tex;
  uniform vec2 u_step;

  void main() {
    if (v_texUv.y > 0.84) {
      gl_FragColor = vec4(0.0);
      return;
    }
    vec4 sum = texture2D(u_tex, v_texUv) * 0.204164;
    sum += texture2D(u_tex, v_texUv + u_step * 1.407333) * 0.304005;
    sum += texture2D(u_tex, v_texUv - u_step * 1.407333) * 0.304005;
    sum += texture2D(u_tex, v_texUv + u_step * 3.294215) * 0.093913;
    sum += texture2D(u_tex, v_texUv - u_step * 3.294215) * 0.093913;
    gl_FragColor = sum;
  }
`;

// Pass 3：垂直高斯光学柔焦 + 与平直地平线完美贴合的大气天空渐变 + 全分辨率静态胶片微粒（零闪烁）
const COMPOSITE_FRAG_SRC = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif

  varying vec2 v_texUv;
  varying vec2 v_screenUv;

  uniform sampler2D u_tex;
  uniform vec2 u_step;
  uniform vec3 u_bottomColor;
  uniform vec3 u_skyTop;
  uniform vec3 u_skyMid;
  uniform vec3 u_skyHorizon;
  uniform float u_drawSky;

  float staticGrain(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec4 sum = vec4(0.0);
    if (v_screenUv.y >= 0.13) {
      sum = texture2D(u_tex, v_texUv) * 0.204164;
      sum += texture2D(u_tex, v_texUv + u_step * 1.407333) * 0.304005;
      sum += texture2D(u_tex, v_texUv - u_step * 1.407333) * 0.304005;
      sum += texture2D(u_tex, v_texUv + u_step * 3.294215) * 0.093913;
      sum += texture2D(u_tex, v_texUv - u_step * 3.294215) * 0.093913;
    }

    vec3 rgb = sum.rgb;
    float a = clamp(sum.a, 0.0, 1.0);

    // 极底边极其轻柔的雾气提亮（避免生硬横条，兼顾底部元素可读性）
    float bottomLift = smoothstep(0.76, 1.0, v_screenUv.y) * 0.16;
    rgb = mix(rgb, u_bottomColor * a, bottomLift);

    // 仅保留低于 1/255 级别的极微弱防色带抖动，避免非整数 DPR 缩放产生摩尔纹网格
    float grain = (staticGrain(gl_FragCoord.xy) - 0.5) * 0.003;

    if (u_drawSky > 0.5) {
      // 默认天空模式下，在画布内绘制与平直云海地平线（y=0.31）完全对齐的大气垂直渐变，
      // 消除弧形背景渐变与平直地平线的割裂与色差
      float t1 = smoothstep(0.0, 0.21, v_screenUv.y);
      float t2 = smoothstep(0.12, 0.34, v_screenUv.y);
      vec3 skyCol = mix(mix(u_skyTop, u_skyMid, t1), u_skyHorizon, t2);
      vec3 outRgb = rgb + skyCol * (1.0 - a);
      float grainMask = 0.25 + 0.75 * a * smoothstep(0.22, 0.85, v_screenUv.y);
      outRgb = clamp(outRgb + vec3(grain * grainMask), vec3(0.0), vec3(1.0));
      gl_FragColor = vec4(outRgb, 1.0);
      return;
    }

    if (a < 0.002) discard;
    float grainMask = a * smoothstep(0.24, 0.85, v_screenUv.y);
    rgb = clamp(rgb + vec3(grain * grainMask), vec3(0.0), vec3(a));
    gl_FragColor = vec4(rgb, a);
  }
`;

const VOLUMETRIC_NOISE_SIZE = 256;
let cachedVolumetricNoiseData: Uint8Array | null = null;

function getCachedVolumetricCloudNoiseData(): Uint8Array {
    if (!cachedVolumetricNoiseData) {
        cachedVolumetricNoiseData = createVolumetricCloudNoiseData(VOLUMETRIC_NOISE_SIZE);
    }
    return cachedVolumetricNoiseData;
}

/** 空闲预热云海 3D Perlin-Worley 噪点纹理，消除首次切换云海时的 150-250ms 同步卡顿 */
export function prewarmCloudSeaNoise(): void {
    getCachedVolumetricCloudNoiseData();
}

function smoothstepCpu(edge0: number, edge1: number, x: number): number {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

function sampleNoiseLinearCpu(
    data: Uint8Array,
    size: number,
    u: number,
    v: number,
    out: [number, number, number, number],
): void {
    const fu = ((u % 1) + 1) % 1;
    const fv = ((v % 1) + 1) % 1;
    const gx = fu * size - 0.5;
    const gy = fv * size - 0.5;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const x0 = ((ix % size) + size) % size;
    const y0 = ((iy % size) + size) % size;
    const x1 = (x0 + 1) % size;
    const y1 = (y0 + 1) % size;
    const fx = gx - ix;
    const fy = gy - iy;

    const i00 = (y0 * size + x0) * 4;
    const i10 = (y0 * size + x1) * 4;
    const i01 = (y1 * size + x0) * 4;
    const i11 = (y1 * size + x1) * 4;
    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;
    const inv255 = 1 / 255;

    out[0] = (data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11) * inv255;
    out[1] = (data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11) * inv255;
    out[2] = (data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11) * inv255;
    out[3] = (data[i00 + 3] * w00 + data[i10 + 3] * w10 + data[i01 + 3] * w01 + data[i11 + 3] * w11) * inv255;
}

/**
 * 在 CPU 端沿点击射线执行与 GPU 一致的 32 步体积光线步进，
 * 精确求得人眼实际看到的云体表面 3D 坐标 (hitX, hitY, hitZ)，
 * 避免前景/后景深度误判导致点后景云却消散前景云的问题。
 */
function raycastCloudSeaHit(
    noiseData: Uint8Array,
    noiseSize: number,
    camX: number,
    camY: number,
    camZ: number,
    rdx: number,
    rdy: number,
    rdz: number,
    timeBreath: number,
): { hitX: number; hitY: number; hitZ: number; tHit: number } {
    const tmp0: [number, number, number, number] = [0, 0, 0, 0];
    const tmp1: [number, number, number, number] = [0, 0, 0, 0];

    const sample3D = (px: number, py: number, pz: number, out: [number, number, number, number]) => {
        const yScaled = py * 0.90;
        const iy = Math.floor(yScaled);
        let fy = yScaled - iy;
        fy = fy * fy * (3 - 2 * fy);
        sampleNoiseLinearCpu(noiseData, noiseSize, px + iy * 0.37, pz + iy * 0.53, tmp0);
        sampleNoiseLinearCpu(noiseData, noiseSize, px + (iy + 1) * 0.37, pz + (iy + 1) * 0.53, tmp1);
        out[0] = tmp0[0] + (tmp1[0] - tmp0[0]) * fy;
        out[1] = tmp0[1] + (tmp1[1] - tmp0[1]) * fy;
        out[2] = tmp0[2] + (tmp1[2] - tmp0[2]) * fy;
        out[3] = tmp0[3] + (tmp1[3] - tmp0[3]) * fy;
    };

    const sWarp: [number, number, number, number] = [0, 0, 0, 0];
    const sFront: [number, number, number, number] = [0, 0, 0, 0];
    const sMacro: [number, number, number, number] = [0, 0, 0, 0];
    const sMid: [number, number, number, number] = [0, 0, 0, 0];
    const sVol: [number, number, number, number] = [0, 0, 0, 0];

    const sampleDensity = (px: number, py: number, pz: number): number => {
        if (py <= 0.0 || py >= 3.72) return 0;
        const sx = px + py * 0.36;
        const sz = pz + py * 0.18;
        sampleNoiseLinearCpu(noiseData, noiseSize, sx * 0.012 + 0.13, sz * 0.012 + 0.41, sWarp);
        const wx = sx + (sWarp[0] - 0.5) * 7.8;
        const wz = sz + (sWarp[3] - 0.5) * 7.8;

        sampleNoiseLinearCpu(noiseData, noiseSize, wx * 0.0045 + 0.37, wz * 0.0045 + 0.61, sFront);
        const weatherBias = (sFront[0] - 0.5) * 0.34 + timeBreath;

        sampleNoiseLinearCpu(noiseData, noiseSize, wx * 0.015 + 0.11, wz * 0.015 + 0.27, sMacro);
        sampleNoiseLinearCpu(noiseData, noiseSize, wx * 0.036 + 0.57, wz * 0.036 + 0.43, sMid);

        const covRaw = sMacro[0] * 0.48 + sMid[1] * 0.52 + 0.05 + weatherBias;
        const coverage = smoothstepCpu(0.02, 0.74, covRaw);
        const hSig = sMacro[3] * 0.52 + sMid[1] * 0.56 + weatherBias * 0.45;
        const clusterH = 0.85 + smoothstepCpu(0.08, 0.86, hSig) * 2.75;
        const hFrac = py / Math.max(0.40, clusterH);

        const bottomGrad = smoothstepCpu(0.0, 0.12, hFrac);
        const topGrad = smoothstepCpu(1.03, 0.35, hFrac);
        const heightGrad = bottomGrad * topGrad;
        if (coverage * heightGrad < 0.015) return 0;

        sample3D(wx * 0.045, py * 0.22, wz * 0.045, sVol);
        const lo = 0.12 + 0.24 * hFrac;
        const baseCloud = Math.max(0, Math.min(1, (sVol[1] - lo) / Math.max(1e-5, 0.84 - lo)));
        let d = baseCloud * coverage * heightGrad;

        if (d > 0.005) {
            sample3D(wx * 0.115 + 0.31, py * 0.42, wz * 0.115 + 0.17, sVol);
            const edgeW = smoothstepCpu(0.0, 0.28, d) * (1.0 - smoothstepCpu(0.32, 0.82, d));
            d -= (1.0 - sVol[2]) * 0.24 * (0.25 + 0.75 * edgeW) * smoothstepCpu(0.06, 0.82, hFrac);
        }
        return Math.max(0, Math.min(1, d * 3.80));
    };

    const maxDist = 152.0;
    const tEnter = Math.max(1.5, Math.min(maxDist, (3.65 - camY) / rdy));
    const tExit = Math.max(tEnter + 0.1, Math.min(maxDist, (0.0 - camY) / rdy));
    const tSpan = tExit - tEnter;

    let trans = 1.0;
    let weightedT = 0;
    let totalWeight = 0;
    const STEPS = 44;
    for (let i = 0; i < STEPS; i++) {
        if (trans < 0.015) break;
        const u0 = (i + 0.42) / STEPS;
        const u1 = (i + 1.42) / STEPS;
        const t0 = tEnter + tSpan * (u0 * 0.72 + u0 * u0 * 0.28);
        const t1 = tEnter + tSpan * (u1 * 0.72 + u1 * u1 * 0.28);
        const tMid = 0.5 * (t0 + t1);
        const dt = Math.max(0.05, t1 - t0);

        const px = camX + rdx * tMid;
        const py = camY + rdy * tMid;
        const pz = camZ + rdz * tMid;
        const dens = sampleDensity(px, py, pz) * smoothstepCpu(maxDist, 75.0, tMid);
        if (dens > 0.005) {
            const stepA = 1 - Math.exp(-dens * dt * 1.75);
            const weight = trans * stepA;
            weightedT += tMid * weight;
            totalWeight += weight;
            trans *= (1 - stepA);
        }
    }

    const fallbackT = Math.max(4.0, Math.min(88.0, (1.5 - camY) / rdy));
    const tHit = totalWeight > 0.06 ? weightedT / totalWeight : fallbackT;
    return {
        hitX: camX + rdx * tHit,
        hitY: Math.max(0.35, Math.min(3.55, camY + rdy * tHit)),
        hitZ: camZ + rdz * tHit,
        tHit,
    };
}

/** 预烘焙 256x256 无缝 Nubis Perlin-Worley 4 通道体积云纹理 */
function createVolumetricCloudNoiseData(size: number): Uint8Array {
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
        // 五次平滑插值（C2 连续，杜绝任何网格折痕）
        const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
        const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
        const a = hash2(ix, iy, period, seed);
        const b = hash2(ix + 1, iy, period, seed);
        const c = hash2(ix, iy + 1, period, seed);
        const d = hash2(ix + 1, iy + 1, period, seed);
        return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
    };

    const fbm = (u: number, v: number, basePeriod: number, octaves: number, seed: number): number => {
        let sum = 0;
        let amp = 0.5;
        let norm = 0;
        let p = basePeriod;
        for (let o = 0; o < octaves; o++) {
            sum += amp * valueNoise(u, v, p, seed + o * 23);
            norm += amp;
            p *= 2;
            amp *= 0.5;
        }
        return sum / norm;
    };

    const buildWorleyInv = (cells: number, seed: number): Float32Array => {
        const ptsX = new Float32Array(cells * cells);
        const ptsY = new Float32Array(cells * cells);
        for (let cy = 0; cy < cells; cy++) {
            for (let cx = 0; cx < cells; cx++) {
                const idx = cy * cells + cx;
                ptsX[idx] = hash2(cx, cy, cells, seed);
                ptsY[idx] = hash2(cx, cy, cells, seed + 101);
            }
        }
        const out = new Float32Array(size * size);
        let minV = 1;
        let maxV = 0;
        for (let y = 0; y < size; y++) {
            const fy = (y / size) * cells;
            const iy = Math.floor(fy);
            for (let x = 0; x < size; x++) {
                const fx = (x / size) * cells;
                const ix = Math.floor(fx);
                let minD2 = 10;
                for (let dy = -1; dy <= 1; dy++) {
                    const cy = ((iy + dy) % cells + cells) % cells;
                    for (let dx = -1; dx <= 1; dx++) {
                        const cx = ((ix + dx) % cells + cells) % cells;
                        const cIdx = cy * cells + cx;
                        const px = ix + dx + ptsX[cIdx];
                        const py = iy + dy + ptsY[cIdx];
                        const d2 = (fx - px) * (fx - px) + (fy - py) * (fy - py);
                        if (d2 < minD2) minD2 = d2;
                    }
                }
                const d = Math.max(0, Math.min(1, 1 - Math.sqrt(minD2) * 0.94));
                const i = y * size + x;
                out[i] = d;
                if (d < minV) minV = d;
                if (d > maxV) maxV = d;
            }
        }
        const span = Math.max(1e-4, maxV - minV);
        for (let i = 0; i < out.length; i++) {
            out[i] = (out[i] - minV) / span;
        }
        return out;
    };

    const w4 = buildWorleyInv(4, 41);
    const w8 = buildWorleyInv(8, 73);
    const w16 = buildWorleyInv(16, 107);
    const w5 = buildWorleyInv(5, 131);
    const w10 = buildWorleyInv(10, 163);
    const w20 = buildWorleyInv(20, 197);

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
            const r = fbm(u, v, 3, 4, 19);
            const wfBody = w4[i] * 0.60 + w8[i] * 0.28 + w16[i] * 0.12;
            const pfBody = fbm(u, v, 4, 4, 59);
            const g = pfBody * 0.48 + wfBody * 0.52;
            const b = w5[i] * 0.55 + w10[i] * 0.30 + w20[i] * 0.15;
            const a = fbm(u, v, 2, 4, 229);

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

interface CloudSeaPalette {
    sun: RgbTuple;
    skyAmb: RgbTuple;
    deep: RgbTuple;
    haze: RgbTuple;
    bottom: RgbTuple;
    skyTop: RgbTuple;
    skyMid: RgbTuple;
    skyHorizon: RgbTuple;
    drawSky: number;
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

/** 从 gradients.ts 当前时段的 6 色标连续推导天空与云海配色，彻底消除时段跳变与地平线色差 */
function getCloudSeaPalette(skyTimeMode: SkyTimeMode, isDefaultSky: boolean): CloudSeaPalette {
    if (!isDefaultSky) {
        return {
            sun: [1.000, 0.998, 0.994],
            skyAmb: [0.740, 0.836, 0.946],
            deep: [0.575, 0.708, 0.878],
            haze: [0.875, 0.928, 0.986],
            bottom: [0.995, 0.997, 1.000],
            skyTop: [0.27, 0.52, 0.78],
            skyMid: [0.64, 0.80, 0.94],
            skyHorizon: [0.875, 0.928, 0.986],
            drawSky: 0,
        };
    }

    const [c0, c1, c2, c3, c4, c5] = getSkyColorsForMode(skyTimeMode).map(hexToRgb01);
    const luma = c5[0] * 0.299 + c5[1] * 0.587 + c5[2] * 0.114;
    const dayFactor = Math.max(0, Math.min(1, (luma - 0.52) / 0.38));

    // 天空渐变：天顶 -> 清透中空 -> 地平线辉光（正好落于云海天际线 y=0.31，完全无缝融合）
    const skyTop = mixRgb(c0, c1, 0.72);
    const skyMid = mixRgb(c2, c3, 0.68);
    const skyHorizon = mixRgb(c4, c5, 0.55);

    // 远景雾色与地平线天色保持一致，使远方云海自然化入天空
    const haze = mixRgb(skyHorizon, [1.0, 1.0, 1.0], 0.10 * dayFactor);
    // 日光受光云顶：白天为纯净微暖雪白，晨昏带柔和暖霞，夜晚为清冷月光蓝白
    const sun = mixRgb(
        mixRgb(c5, [0.96, 0.97, 1.00], 0.42),
        [1.000, 0.998, 0.994],
        0.58 * dayFactor,
    );
    // 云腹环境散射光与深阴影：紧密跟随当前天空色调，避免发灰或色相冲突
    const skyAmb = mixRgb(mixRgb(c3, c4, 0.42), [0.82, 0.89, 0.97], 0.22 * dayFactor);
    const deep = mixRgb(mixRgb(c2, c3, 0.48), [0.62, 0.75, 0.90], 0.18 * dayFactor);
    const bottom = mixRgb(sun, haze, 0.22);

    return {
        sun,
        skyAmb,
        deep,
        haze,
        bottom,
        skyTop,
        skyMid,
        skyHorizon,
        drawSky: 1,
    };
}

export const CloudSeaEffect: React.FC<CloudSeaEffectProps> = React.memo(({
    skyTimeMode,
    isDefaultSky,
    className,
    style,
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const paletteRef = useRef(getCloudSeaPalette(skyTimeMode, isDefaultSky));

    useEffect(() => {
        paletteRef.current = getCloudSeaPalette(skyTimeMode, isDefaultSky);
        if (!isDefaultSky || skyTimeMode !== 'auto') return;
        const timer = window.setInterval(() => {
            paletteRef.current = getCloudSeaPalette('auto', true);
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
                console.error('CloudSeaEffect shader compile error:', gl.getShaderInfoLog(shader));
                gl.deleteShader(shader);
                return null;
            }
            return shader;
        };

        const createProgram = (vSrc: string, fSrc: string): WebGLProgram | null => {
            const vs = compile(gl.VERTEX_SHADER, vSrc);
            const fs = compile(gl.FRAGMENT_SHADER, fSrc);
            if (!vs || !fs) {
                if (vs) gl.deleteShader(vs);
                if (fs) gl.deleteShader(fs);
                return null;
            }
            const prog = gl.createProgram();
            if (!prog) {
                gl.deleteShader(vs);
                gl.deleteShader(fs);
                return null;
            }
            gl.attachShader(prog, vs);
            gl.attachShader(prog, fs);
            gl.bindAttribLocation(prog, 0, 'a_pos');
            gl.linkProgram(prog);
            gl.deleteShader(vs);
            gl.deleteShader(fs);
            if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
                console.error('CloudSeaEffect program link error:', gl.getProgramInfoLog(prog));
                gl.deleteProgram(prog);
                return null;
            }
            return prog;
        };

        const volProg = createProgram(QUAD_VERT_SRC, VOLUMETRIC_FRAG_SRC);
        const blurHProg = createProgram(QUAD_VERT_SRC, BLUR_H_FRAG_SRC);
        const compositeProg = createProgram(QUAD_VERT_SRC, COMPOSITE_FRAG_SRC);
        if (!volProg || !blurHProg || !compositeProg) {
            if (volProg) gl.deleteProgram(volProg);
            if (blurHProg) gl.deleteProgram(blurHProg);
            if (compositeProg) gl.deleteProgram(compositeProg);
            return;
        }

        const quadBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
        gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
            gl.STATIC_DRAW,
        );
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.disable(gl.BLEND);
        gl.clearColor(0, 0, 0, 0);

        // 预烘焙 256x256 无缝 Nubis Perlin-Worley 4 通道体积云纹理（模块级缓存，避免重挂载重复计算）
        const noiseSize = VOLUMETRIC_NOISE_SIZE;
        const noiseData = getCachedVolumetricCloudNoiseData();
        const noiseTex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, noiseTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, noiseSize, noiseSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseData);

        const createFboTarget = (): { fbo: WebGLFramebuffer; tex: WebGLTexture } | null => {
            const tex = gl.createTexture();
            const fbo = gl.createFramebuffer();
            if (!tex || !fbo) {
                if (tex) gl.deleteTexture(tex);
                if (fbo) gl.deleteFramebuffer(fbo);
                return null;
            }
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            return { fbo, tex };
        };

        const fboA = createFboTarget();
        const fboB = createFboTarget();
        if (!fboA || !fboB) {
            if (fboA) { gl.deleteFramebuffer(fboA.fbo); gl.deleteTexture(fboA.tex); }
            if (fboB) { gl.deleteFramebuffer(fboB.fbo); gl.deleteTexture(fboB.tex); }
            gl.deleteBuffer(quadBuffer);
            gl.deleteTexture(noiseTex);
            gl.deleteProgram(volProg);
            gl.deleteProgram(blurHProg);
            gl.deleteProgram(compositeProg);
            return;
        }

        const volLoc = {
            noise: gl.getUniformLocation(volProg, 'u_noise'),
            res: gl.getUniformLocation(volProg, 'u_res'),
            timeBreath: gl.getUniformLocation(volProg, 'u_timeBreath'),
            camPos: gl.getUniformLocation(volProg, 'u_camPos'),
            sunColor: gl.getUniformLocation(volProg, 'u_sunColor'),
            skyAmbColor: gl.getUniformLocation(volProg, 'u_skyAmbColor'),
            deepColor: gl.getUniformLocation(volProg, 'u_deepColor'),
            hazeColor: gl.getUniformLocation(volProg, 'u_hazeColor'),
            hasClicks: gl.getUniformLocation(volProg, 'u_hasClicks'),
            clickPos: gl.getUniformLocation(volProg, 'u_clickPos[0]'),
            clickMeta: gl.getUniformLocation(volProg, 'u_clickMeta[0]'),
        };

        const blurHLoc = {
            tex: gl.getUniformLocation(blurHProg, 'u_tex'),
            step: gl.getUniformLocation(blurHProg, 'u_step'),
        };

        const compLoc = {
            tex: gl.getUniformLocation(compositeProg, 'u_tex'),
            step: gl.getUniformLocation(compositeProg, 'u_step'),
            bottomColor: gl.getUniformLocation(compositeProg, 'u_bottomColor'),
            skyTop: gl.getUniformLocation(compositeProg, 'u_skyTop'),
            skyMid: gl.getUniformLocation(compositeProg, 'u_skyMid'),
            skyHorizon: gl.getUniformLocation(compositeProg, 'u_skyHorizon'),
            drawSky: gl.getUniformLocation(compositeProg, 'u_drawSky'),
        };

        gl.useProgram(volProg);
        gl.uniform1i(volLoc.noise, 0);
        gl.useProgram(blurHProg);
        gl.uniform1i(blurHLoc.tex, 0);
        gl.useProgram(compositeProg);
        gl.uniform1i(compLoc.tex, 0);

        let viewW = window.innerWidth;
        let viewH = window.innerHeight;
        let fboW = 1;
        let fboH = 1;

        const currentSun: RgbTuple = [...paletteRef.current.sun];
        const currentSkyAmb: RgbTuple = [...paletteRef.current.skyAmb];
        const currentDeep: RgbTuple = [...paletteRef.current.deep];
        const currentHaze: RgbTuple = [...paletteRef.current.haze];
        const currentBottom: RgbTuple = [...paletteRef.current.bottom];
        const currentSkyTop: RgbTuple = [...paletteRef.current.skyTop];
        const currentSkyMid: RgbTuple = [...paletteRef.current.skyMid];
        const currentSkyHorizon: RgbTuple = [...paletteRef.current.skyHorizon];

        const clicks: ClickImpulse[] = Array.from({ length: MAX_CLICKS }, () => ({
            worldX: 0,
            worldY: 2.0,
            worldZ: 0,
            baseRadius: 2.0,
            seedX: 0,
            seedY: 0,
            age: 0,
            strength: 0,
            decaySpeed: 1.0,
            active: false,
        }));
        const clickPosData = new Float32Array(MAX_CLICKS * 4);
        const clickMetaData = new Float32Array(MAX_CLICKS * 4);

        const computeClickEnv = (age: number, strength: number): number => {
            if (age <= 0 || age >= CLICK_LIFETIME) return 0;
            const rise = 1 - Math.exp(-age * 4.8);
            const recondense = age <= 2.0
                ? 1.0
                : Math.max(0, 1 - (age - 2.0) / (CLICK_LIFETIME - 2.0));
            return rise * recondense * recondense * strength;
        };

        const allocateClickSlot = (worldX: number, worldZ: number, baseRadius: number): ClickImpulse | null => {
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
                // 连续点击同一块云附近时直接平滑合并，避免挤占槽位
                const ddx = c.worldX - worldX;
                const ddz = c.worldZ - worldZ;
                const mergeDist = Math.min(c.baseRadius, baseRadius) * 0.45;
                if (ddx * ddx + ddz * ddz < mergeDist * mergeDist) {
                    c.age = Math.min(c.age, 0.35);
                    c.strength = 1.0;
                    c.decaySpeed = 1.0;
                    return null;
                }
                activeCount++;
                if (c.age > 0.65 && c.decaySpeed < 3.8 && c.age > oldestAge) {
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
                clicks[oldestIdx].decaySpeed = 3.8;
            }
            return freeSlot ?? clicks[weakestIdx];
        };

        // 仅在真正绘制前同步调整画布与 FBO 尺寸，避免 resize 事件提前清空 WebGL 绘图缓冲区导致窗口缩放闪烁
        let needsResize = true;
        const applyResizeIfNeeded = () => {
            if (!needsResize) return;
            needsResize = false;
            viewW = window.innerWidth;
            viewH = window.innerHeight;
            const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
            const w = Math.max(1, Math.round(viewW * dpr));
            const h = Math.max(1, Math.round(viewH * dpr));
            // 提高体积云离屏渲染分辨率（上限 1280x720 兼顾高分屏性能），消除低分辨率双线性放大产生的像素块网格
            const fboScale = Math.min(0.65, 1280 / Math.max(1, viewW), 720 / Math.max(1, viewH));
            const nextFboW = Math.max(1, Math.round(viewW * fboScale));
            const nextFboH = Math.max(1, Math.round(viewH * fboScale));

            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
            }
            if (fboW !== nextFboW || fboH !== nextFboH) {
                fboW = nextFboW;
                fboH = nextFboH;
                gl.bindTexture(gl.TEXTURE_2D, fboA.tex);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fboW, fboH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
                gl.bindTexture(gl.TEXTURE_2D, fboB.tex);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fboW, fboH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
                gl.bindTexture(gl.TEXTURE_2D, null);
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

        let rafId: number | null = null;
        let lastRenderTime = performance.now();
        let isFirstFrame = true;
        let simTime = 0;
        const seedOffsetX = Math.random() * 64;
        const seedOffsetZ = Math.random() * 64;

        const handlePointerUp = (e: PointerEvent) => {
            if (downPointerId !== e.pointerId) return;
            downPointerId = null;

            const dx = e.clientX - downX;
            const dy = e.clientY - downY;
            if (dx * dx + dy * dy > 36) return;
            if (isInteractiveTarget(e.target)) return;

            const uvX = e.clientX / Math.max(1, viewW);
            const uvY = e.clientY / Math.max(1, viewH);
            if (uvY < 0.28) return;

            // 沿与 GPU 完全一致的相机射线做体积光线步进，精确命中人眼点击的那一块云体表面
            const aspect = fboW / Math.max(1, fboH);
            const fovScale = 0.82;
            const rayUvY = Math.max(uvY, 0.312);
            const rx = (uvX - 0.5) * 2.0 * aspect * fovScale;
            const ry = (0.30 - rayUvY) * 1.04;
            const rz = 1.0;
            const rLen = Math.hypot(rx, ry, rz);
            const rdx = rx / rLen;
            const rdy = ry / rLen;
            const rdz = rz / rLen;

            const timeBreath =
                Math.sin(simTime * 0.042 + seedOffsetX) * 0.11 +
                Math.sin(simTime * 0.019 + seedOffsetZ) * 0.07;
            const camX = seedOffsetX + Math.sin(simTime * 0.016 + seedOffsetZ) * 16.0;
            const camY = 5.05;
            const camZ = seedOffsetZ + simTime * 0.48;
            const { hitX, hitY, hitZ, tHit } = raycastCloudSeaHit(
                noiseData,
                noiseSize,
                camX,
                camY,
                camZ,
                rdx,
                rdy,
                rdz,
                timeBreath,
            );

            const baseRadius = Math.max(1.25, Math.min(9.5, tHit * 0.155));
            const slot = allocateClickSlot(hitX, hitZ, baseRadius);
            if (slot) {
                slot.worldX = hitX;
                slot.worldY = hitY;
                slot.worldZ = hitZ;
                slot.baseRadius = baseRadius;
                slot.seedX = Math.random() * 7.0;
                slot.seedY = Math.random() * 7.0;
                slot.age = 0.01;
                slot.strength = 1.0;
                slot.decaySpeed = 1.0;
                slot.active = true;
            }
        };

        const resetPointerDown = () => {
            downPointerId = null;
        };
        let isHidden = document.visibilityState === 'hidden';
        let isContextLost = false;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
                    Math.abs(targetPalette.sun[k] - currentSun[k]) > 0.0005 ||
                    Math.abs(targetPalette.skyAmb[k] - currentSkyAmb[k]) > 0.0005 ||
                    Math.abs(targetPalette.skyHorizon[k] - currentSkyHorizon[k]) > 0.0005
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
                    currentSun[k] += (targetPalette.sun[k] - currentSun[k]) * colorLerp;
                    currentSkyAmb[k] += (targetPalette.skyAmb[k] - currentSkyAmb[k]) * colorLerp;
                    currentDeep[k] += (targetPalette.deep[k] - currentDeep[k]) * colorLerp;
                    currentHaze[k] += (targetPalette.haze[k] - currentHaze[k]) * colorLerp;
                    currentBottom[k] += (targetPalette.bottom[k] - currentBottom[k]) * colorLerp;
                    currentSkyTop[k] += (targetPalette.skyTop[k] - currentSkyTop[k]) * colorLerp;
                    currentSkyMid[k] += (targetPalette.skyMid[k] - currentSkyMid[k]) * colorLerp;
                    currentSkyHorizon[k] += (targetPalette.skyHorizon[k] - currentSkyHorizon[k]) * colorLerp;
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
                // 快速轻柔化散（0~0.5s），留白片刻后极缓慢重新凝结，无回弹变形
                const env = computeClickEnv(c.age, c.strength);
                if (env <= 0.001) {
                    c.active = false;
                    c.strength = 0;
                    c.decaySpeed = 1.0;
                    continue;
                }
                if (c.age > 0.65 && c.decaySpeed < 5.5 && c.age > oldestActiveAge) {
                    oldestActiveAge = c.age;
                    oldestActiveIdx = i;
                }
                const curRadius = c.baseRadius * (1 + 0.34 * (1 - Math.exp(-c.age * 0.95)));
                const base = activeWriteIdx * 4;
                clickPosData[base] = c.worldX;
                clickPosData[base + 1] = c.worldY;
                clickPosData[base + 2] = c.worldZ;
                clickPosData[base + 3] = curRadius;
                clickMetaData[base] = env;
                clickMetaData[base + 1] = c.seedX;
                clickMetaData[base + 2] = c.seedY;
                clickMetaData[base + 3] = 0;
                activeWriteIdx++;
            }
            if (activeWriteIdx >= MAX_CLICKS - 2 && oldestActiveIdx >= 0) {
                clicks[oldestActiveIdx].decaySpeed = 5.5;
            }
            if (activeWriteIdx < MAX_CLICKS) {
                clickMetaData[activeWriteIdx * 4] = 0;
            }
            hasActiveClicks = activeWriteIdx > 0;

            const timeBreath =
                Math.sin(simTime * 0.042 + seedOffsetX) * 0.11 +
                Math.sin(simTime * 0.019 + seedOffsetZ) * 0.07;
            const camX = seedOffsetX + Math.sin(simTime * 0.016 + seedOffsetZ) * 16.0;
            const camZ = seedOffsetZ + simTime * 0.48;

            // --- Pass 1: 半分辨率真 3D 体积云海光线步进 -> FBO A ---
            gl.bindFramebuffer(gl.FRAMEBUFFER, fboA.fbo);
            gl.viewport(0, 0, fboW, fboH);

            gl.useProgram(volProg);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, noiseTex);
            gl.uniform2f(volLoc.res, fboW, fboH);
            gl.uniform1f(volLoc.timeBreath, timeBreath);
            gl.uniform3f(volLoc.camPos, camX, 5.05, camZ);
            gl.uniform3fv(volLoc.sunColor, currentSun);
            gl.uniform3fv(volLoc.skyAmbColor, currentSkyAmb);
            gl.uniform3fv(volLoc.deepColor, currentDeep);
            gl.uniform3fv(volLoc.hazeColor, currentHaze);
            gl.uniform1f(volLoc.hasClicks, hasActiveClicks ? 1.0 : 0.0);
            if (hasActiveClicks) {
                gl.uniform4fv(volLoc.clickPos, clickPosData);
                gl.uniform4fv(volLoc.clickMeta, clickMetaData);
            }
            gl.drawArrays(gl.TRIANGLES, 0, 6);

            // 精确匹配 9-tap 双线性高斯核步长 1.0：保证连续覆盖 [-4, +4] 纹素无采样空隙，杜绝跳格振铃网格
            const blurSpread = 1.0;

            // --- Pass 2: 水平高斯光学柔焦 (FBO A -> FBO B) ---
            gl.bindFramebuffer(gl.FRAMEBUFFER, fboB.fbo);
            gl.viewport(0, 0, fboW, fboH);

            gl.useProgram(blurHProg);
            gl.bindTexture(gl.TEXTURE_2D, fboA.tex);
            gl.uniform2f(blurHLoc.step, blurSpread / fboW, 0);
            gl.drawArrays(gl.TRIANGLES, 0, 6);

            // --- Pass 3: 垂直高斯光学柔焦 + 底部雪白提亮 + 全分辨率静态微粒 ---
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, canvas.width, canvas.height);
            if (targetPalette.drawSky < 0.5) {
                gl.clear(gl.COLOR_BUFFER_BIT);
            }

            gl.useProgram(compositeProg);
            gl.bindTexture(gl.TEXTURE_2D, fboB.tex);
            gl.uniform2f(compLoc.step, 0, blurSpread / fboH);
            gl.uniform3fv(compLoc.bottomColor, currentBottom);
            gl.uniform3fv(compLoc.skyTop, currentSkyTop);
            gl.uniform3fv(compLoc.skyMid, currentSkyMid);
            gl.uniform3fv(compLoc.skyHorizon, currentSkyHorizon);
            gl.uniform1f(compLoc.drawSky, targetPalette.drawSky);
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

            gl.deleteFramebuffer(fboA.fbo);
            gl.deleteTexture(fboA.tex);
            gl.deleteFramebuffer(fboB.fbo);
            gl.deleteTexture(fboB.tex);
            gl.deleteBuffer(quadBuffer);
            gl.deleteTexture(noiseTex);
            gl.deleteProgram(volProg);
            gl.deleteProgram(blurHProg);
            gl.deleteProgram(compositeProg);
        };
    }, []);

    return (
        <canvas
            ref={canvasRef}
            className={className}
            style={style}
            data-bg-layer="cloud-sea"
            aria-hidden="true"
        />
    );
});
CloudSeaEffect.displayName = 'CloudSeaEffect';
