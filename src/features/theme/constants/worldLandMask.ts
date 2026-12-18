/**
 * 世界陆地掩码与地球圆点数据
 *
 * 使用 540×270 (约 0.67° 分辨率) 的 Natural Earth 110m 陆地二值掩码，
 * 通过变长游程编码 (VLQ RLE) 压缩为 ~3.8KB 字符串，零外部依赖。
 */

const WORLD_MASK_WIDTH = 540;
const WORLD_MASK_HEIGHT = 270;
const VLQ_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_';

const WORLD_LAND_MASK_RLE =
    'IJ5ovw1ZdB1h15z1SdB16Z159xd44x14I2y54W7d8j4H2Q1dv3w2bU7d2kbC2I15162aA3aE75ca3ebG2K1fL3715C7425462h4M2N1943P38Q64m3931baJ2Q1545U31G67t38f11aL2P13-38A664354a5656253gF2Z39J1lz6935578567w1X1R39E1z1z1bW4994251jx1U1P37D1D1C1a36w45w3U1M35F1A1Z5cn21228525123y1R1M35z1N12491p3H4b14857436442626vN1N36k1f_118_491f1458226e34vK122M34k6318E2gcz472m75226orO1L36j6321L251bfJ13v4L117kc66qsF114C2213B15f92R21w161w12rkv1mg876tlH1G2bS192x4T1y1ca11336n3425a48fj42E1w2i12F14781y4fatE12s595451123521567dpC1x2tA17563J43hhL286933a36calB1z2y182942j172A5hP22u28634chvD2D1543B12E5fW3dfftE2F1424A13J5823O321fa17drj183F1w145321F12x52c4W311h944emmeE1f4f8O6659T3248hmhrdC1f6e323O692hK337533dkhsaC1h3i3P6f1fG35524cbkfw13E1h3H7pL3t613ldG2h4J7nJ3d241233173pbE2i6R62i31mJ3k129y1aE2i6K6152fvl1R2odv9E2i6G6623dw112j154I2qcA13F2k654-5a922F1d23eB2qc62E3kfZ594Q121amy2pd54D362b8O5e494Y15pz2mf17S23f348cL5q5Y1423r-1omQ2312l7812K5p9W1332ux2knP26g3277M5qbT13D1y2hmQ25g4358L5rbQ14F1B2dqP24f315bJ5saP13L1F25vH2226f2gI5uaB3E25x1F2444e3215R5t7z324D25y1C2545bE6n6B314D25y1C25286M6j4E315C24y1C24484N6j4K3D22y1J2a4J622k2M3D322J282M622B431y341J237N623C422R25273Q2P623D432N23398J2R632J4M21698F2V631H4O2178712G2S641I4M218d122I2X12S452H4V21311V2M1254h6_361I4w3U2l1p533g8-3Q4R235X2l3m633f6w481I4Q233-2l4kfc6w483H4N261S218e454jgc6-396D4N2Y2jb55gja7U31296F4N2Y2i91356eka7R3e221H4N2X2i91465d668b8O3f2K4K2_2ec1753c3d1g8N3f2J4I2y3ec2731217311y14C32ah3J4H2x3ed282546y16z33324j3J4D211z3eo2545y17w3b4i3K4C211z3dx144x18w3a6g3M4D2A3ck4936x17x33175e3O4B2B3217c2221142927z15D364b6O4B2F328fs2233_385a7P4A2F316iC1-3a47127Q4z2E3ql2933Z3b35cT4_1G3pD1-3h332-4X1G3sB1w4f12311w5V1G3vz1w4d411A5T1H3B175hy4e2D5R1I3B178ez4c2E532M1H3F14d161A4T523A11127I3G11V4V522s211393H3T24H3V522pj3F3U24H3W522ml3E3y21n4G3V533km3B3C23k5D3Y533jm4A3D23k641w3-523in3z3E24k911-2w613io2y3G23k11aY2x624gY3G24l53fL231-515eu1Z2I23l44gJ232_524dX3J25ueG242x615cm5w3J25vfC262D6ck226Y2M24vew12w1Q6cr3X2M24ufs6uS6cb5c5T2O23ti21m7n32T6e95f5S2N24rml9l51I42G2d95l5M2N25qmjcj43I41I2d76m5M2M26pmiei43X6d19f23742H2N25npgfi51g2I6lI3O25krfhil2K6jH3P26htdjjk3M6fI3Q25fvdi41gi3V6eB3Q25ex19qhh2X6ez3T23cz19rgh2Y6dz3U239C18rhh2-6aA3U226F18rhj3_66A3V213I18s21dh131w75h1O2W2M17s23bn1-65g2P2U2b2A17s24an1_63daM2U266B16s168k131_64c5182312B2y3C15t184h15211x73a61fD2x3D1321r183o1C72242oD2w3D1322p372h1b1y753rC2_2F1132p3y16A723tB2-2J13q2w1214F7tC2Y2K13q2z1211G7uC2W2K12s3m1a2I7z1y2g6y2J24k4S7B1x2543ax2C2444h6S7C1T213X1E2344g6T7D1X2V1G2424f6T7F1X2T1I2423e7S7G1W2T1K2423baR7H1V2R1N25128de1B7I1V2Q1O26ae323142z7I1W2P1Q268d414152y7M1T2O1S259c31L7M112P2O1T268c3212c5W6S1N2M1V268a44f3W6S1N2L1X258a44i126O6Y1H2J1Y2771173212933429e1_5_1G2I1Z26d25561811fc1Z5x2G2G1_25k212ig93Y5z2F2F1x33k231ld81_5A2D2E1z32M1d3451W5A2D2E1B33D116eb1W5A2D2E1A3aD1de1V5z2D2E1D38B1eh1S5z2E2D1J35a161f22543h1S5x2E2E1Q31b2m453i1Q5x2F2E1T3251y14f1S5_1G2E1Z31C12B6Z1J2E1U41O6Y1J2E1G41d1O6X1J2F1c1W3982O6V1J2G1c2U3a73O6V1J2G1c2U3983P6U1I2H1b3O332a85O6T1I2H1a5L3ga5w11N5S1I2G1a6L3i76Q6P1J2G178L3l56x11h1y5N1J2E188K311m47S6M1J2C1a8J3A1L12C5L1J2B1b8J3A1U6J1L2z1c8I3C1T6J1L2x1f6I3F1R6J1M2w1e7F3J1n1Y5I1N2x1d7B3O1n2W5I1O2w1c7B3P1o2V5G1Q2w1c7A3R1O6E1T2vc7z3T1M6C1W2vd5z3V1L6A1Y2vd5z3W1K6y1-2tf4B3W1J6y1-2rW3W1J6x1w3qW3X1I6x1w3qW3X1I6x1w3qW3X1H6y1x3pX3W1H6x1z3nY3W1H6w1A3m-3V1H6w1B3k_3V1H6vD3iw4V1H6uE3hy4k3w1I6tF3gz4fcsI6sG3fA4cfrI6sH3cC4dg41kJ6k16J34J46o12lJ6mB82t11ix11H5nC9hz12F5oC9gA11E5pD9fB12C5oE9eC1231y5nI9314F16y5hU91F16z5hyb4A5iAb2A5d22T9212A1222B5dY95z13E511c11V94z14E511cX94y14G5cwb5F5e-a5H5eZa6H5b_a6H5cxb3K5bLgeKgdLgcI62yabJ62yaaOg9Pgac4zg8Qg11413Qg116Rg9Rg612RX63Sg121Qg2Vg3U71M11J75H59y25a5s4H74I5cI13gr5B1Y63D5m43ox3Y63A5C1fE3P6136O438I1cQ3D6419K492J1aZ3x6519D353f9Y18A4-551aO21dz36M4K5a29H251N35S4z47B1349G2O8x47d2ucB2R8w3235ov274kz2S8P213151dahX1C2N8N2K1535S1C2O8E2V3B2Q8H2O3y2Y8V11dI3E2x9W1-3_1C9N127T3H17dM9K156Q3G1abJ9D2H3C1cl-8K2I3d4239eoY8I2S3s2mB9A2E4x1N9B2H49Cax2K42MaY1Afh22229sAf154qtFB4';

export interface CartesianPoint {
    x: number;
    y: number;
    z: number;
}

export interface GlobePoint extends CartesianPoint {
    /** 是否为陆地圆点（false 表示海洋小圆点） */
    isLand: boolean;
    /** 距离海洋的归一化内陆深度：0 表示紧邻海岸线或海洋，1 表示深入大陆腹地 */
    inland: number;
}

export interface GeoLocation {
    lat: number;
    lon: number;
}

let decodedMaskCache: Uint8Array | null = null;
let oceanDistCache: Uint8Array | null = null;
let globePointsCache: Map<number, GlobePoint[]> | null = null;

function decodeLandMask(): Uint8Array {
    if (decodedMaskCache) return decodedMaskCache;

    const total = WORLD_MASK_WIDTH * WORLD_MASK_HEIGHT;
    const mask = new Uint8Array(total);
    let idx = 0;
    let val = 0;
    let shift = 0;
    let bit = 0;

    for (let i = 0; i < WORLD_LAND_MASK_RLE.length; i++) {
        const code = VLQ_ALPHABET.indexOf(WORLD_LAND_MASK_RLE[i]);
        if (code < 0) continue;
        val |= (code & 31) << shift;
        if (code & 32) {
            shift += 5;
        } else {
            if (bit === 1) {
                const end = Math.min(total, idx + val);
                mask.fill(1, idx, end);
            }
            idx += val;
            bit ^= 1;
            val = 0;
            shift = 0;
        }
    }

    decodedMaskCache = mask;
    return mask;
}

/**
 * 计算每个陆地栅格到最近海洋格子的网格距离（多源 BFS，含经度首尾回绕，带缓存）
 * 海洋格子为 0，海岸线陆地为 1，越深入内陆值越大（上限 24）
 */
function getOceanDistanceMap(): Uint8Array {
    if (oceanDistCache) return oceanDistCache;

    const mask = decodeLandMask();
    const total = WORLD_MASK_WIDTH * WORLD_MASK_HEIGHT;
    const dist = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    for (let i = 0; i < total; i++) {
        if (mask[i] === 0) {
            dist[i] = 0;
            queue[tail++] = i;
        } else {
            dist[i] = 255;
        }
    }

    const MAX_DIST = 24;
    while (head < tail) {
        const curr = queue[head++];
        const nextDist = dist[curr] + 1;
        if (nextDist > MAX_DIST) continue;

        const cx = curr % WORLD_MASK_WIDTH;
        const cy = (curr - cx) / WORLD_MASK_WIDTH;

        // 左、右（经度首尾回绕）
        const leftIdx = cy * WORLD_MASK_WIDTH + (cx === 0 ? WORLD_MASK_WIDTH - 1 : cx - 1);
        if (dist[leftIdx] === 255) {
            dist[leftIdx] = nextDist;
            queue[tail++] = leftIdx;
        }
        const rightIdx = cy * WORLD_MASK_WIDTH + (cx === WORLD_MASK_WIDTH - 1 ? 0 : cx + 1);
        if (dist[rightIdx] === 255) {
            dist[rightIdx] = nextDist;
            queue[tail++] = rightIdx;
        }
        // 上、下
        if (cy > 0) {
            const upIdx = curr - WORLD_MASK_WIDTH;
            if (dist[upIdx] === 255) {
                dist[upIdx] = nextDist;
                queue[tail++] = upIdx;
            }
        }
        if (cy < WORLD_MASK_HEIGHT - 1) {
            const downIdx = curr + WORLD_MASK_WIDTH;
            if (dist[downIdx] === 255) {
                dist[downIdx] = nextDist;
                queue[tail++] = downIdx;
            }
        }
    }

    for (let i = 0; i < total; i++) {
        if (dist[i] === 255) dist[i] = MAX_DIST;
    }

    oceanDistCache = dist;
    return dist;
}

/**
 * 获取给定经纬度的海洋距离（0 表示海洋，>=1 表示陆地距离海岸的格数）
 */
function getOceanDistance(lat: number, lon: number): number {
    const distMap = getOceanDistanceMap();
    const normLon = ((lon + 180) % 360 + 360) % 360;
    const x = Math.min(WORLD_MASK_WIDTH - 1, Math.floor((normLon / 360) * WORLD_MASK_WIDTH));
    const y = Math.min(WORLD_MASK_HEIGHT - 1, Math.max(0, Math.floor(((90 - lat) / 180) * WORLD_MASK_HEIGHT)));
    return distMap[y * WORLD_MASK_WIDTH + x];
}

/**
 * 判断给定经纬度是否为陆地
 */
export function isLand(lat: number, lon: number): boolean {
    const mask = decodeLandMask();
    const normLon = ((lon + 180) % 360 + 360) % 360;
    const x = Math.min(WORLD_MASK_WIDTH - 1, Math.floor((normLon / 360) * WORLD_MASK_WIDTH));
    const y = Math.min(WORLD_MASK_HEIGHT - 1, Math.max(0, Math.floor(((90 - lat) / 180) * WORLD_MASK_HEIGHT)));
    return mask[y * WORLD_MASK_WIDTH + x] === 1;
}

/**
 * 生成斐波那契球面均匀分布的全球三维单位向量点集（含陆地/海洋标记与海岸距离因子，带缓存）
 */
export function getGlobePoints(totalSpherePoints: number = 7200): GlobePoint[] {
    if (!globePointsCache) {
        globePointsCache = new Map();
    }
    const cached = globePointsCache.get(totalSpherePoints);
    if (cached) return cached;

    const points: GlobePoint[] = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const radToDeg = 180 / Math.PI;

    for (let i = 0; i < totalSpherePoints; i++) {
        const y = 1 - ((i + 0.5) / totalSpherePoints) * 2;
        const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = goldenAngle * i;

        const x = ringRadius * Math.sin(theta);
        const z = ringRadius * Math.cos(theta);

        const lat = Math.asin(y) * radToDeg;
        const lon = Math.atan2(x, z) * radToDeg;

        const oceanDist = getOceanDistance(lat, lon);
        if (oceanDist > 0) {
            // 海岸线 (dist=1) -> 0，内陆 (dist>=5) -> 1，收紧海陆过渡带让轮廓更利落
            const normalized = Math.min(1, Math.max(0, (oceanDist - 1) / 4));
            let inland = Math.pow(normalized, 0.62);
            // 适度收敛南极洲高纬度的内陆权重，避免极地圆点过重
            if (lat < -62) {
                inland *= 0.45;
            }
            points.push({ x, y, z, isLand: true, inland });
        } else {
            points.push({ x, y, z, isLand: false, inland: 0 });
        }
    }

    globePointsCache.set(totalSpherePoints, points);
    return points;
}

/**
 * 将经纬度转换为单位球面三维坐标 (x=东, y=北, z=本初子午线方向)
 */
export function latLonToCartesian(latDeg: number, lonDeg: number): CartesianPoint {
    const degToRad = Math.PI / 180;
    const lat = latDeg * degToRad;
    const lon = lonDeg * degToRad;
    const cosLat = Math.cos(lat);
    return {
        x: cosLat * Math.sin(lon),
        y: Math.sin(lat),
        z: cosLat * Math.cos(lon),
    };
}

/**
 * 常见 IANA 时区到大致经纬度的离线映射表
 * 无需定位权限或网络请求，即可快速推算用户大致位置
 */
const TIMEZONE_COORDS: Record<string, [number, number]> = {
    // 东亚
    'Asia/Tokyo': [35.68, 139.69],
    'Asia/Shanghai': [31.23, 121.47],
    'Asia/Chongqing': [29.56, 106.55],
    'Asia/Harbin': [45.80, 126.53],
    'Asia/Urumqi': [43.83, 87.62],
    'Asia/Hong_Kong': [22.32, 114.17],
    'Asia/Macau': [22.20, 113.54],
    'Asia/Taipei': [25.03, 121.57],
    'Asia/Seoul': [37.57, 126.98],
    'Asia/Pyongyang': [39.04, 125.76],
    'Asia/Ulaanbaatar': [47.89, 106.91],

    // 东南亚与南亚
    'Asia/Singapore': [1.35, 103.82],
    'Asia/Kuala_Lumpur': [3.14, 101.69],
    'Asia/Bangkok': [13.76, 100.50],
    'Asia/Ho_Chi_Minh': [10.82, 106.63],
    'Asia/Saigon': [10.82, 106.63],
    'Asia/Manila': [14.60, 120.98],
    'Asia/Jakarta': [-6.21, 106.85],
    'Asia/Makassar': [-5.14, 119.43],
    'Asia/Kolkata': [22.57, 88.36],
    'Asia/Calcutta': [22.57, 88.36],
    'Asia/Dhaka': [23.81, 90.41],
    'Asia/Karachi': [24.86, 67.00],
    'Asia/Kathmandu': [27.72, 85.32],
    'Asia/Colombo': [6.93, 79.86],
    'Asia/Yangon': [16.87, 96.20],

    // 中亚与中东
    'Asia/Dubai': [25.20, 55.27],
    'Asia/Riyadh': [24.71, 46.68],
    'Asia/Qatar': [25.29, 51.53],
    'Asia/Jerusalem': [31.77, 35.21],
    'Asia/Tehran': [35.69, 51.39],
    'Asia/Baghdad': [33.31, 44.37],
    'Asia/Almaty': [43.24, 76.89],
    'Asia/Tashkent': [41.30, 69.24],
    'Asia/Novosibirsk': [55.01, 82.93],
    'Asia/Vladivostok': [43.12, 131.89],
    'Asia/Yekaterinburg': [56.84, 60.61],

    // 欧洲
    'Europe/London': [51.51, -0.13],
    'Europe/Dublin': [53.35, -6.26],
    'Europe/Lisbon': [38.72, -9.14],
    'Europe/Madrid': [40.42, -3.70],
    'Europe/Paris': [48.86, 2.35],
    'Europe/Brussels': [50.85, 4.35],
    'Europe/Amsterdam': [52.37, 4.90],
    'Europe/Zurich': [47.37, 8.54],
    'Europe/Berlin': [52.52, 13.40],
    'Europe/Vienna': [48.21, 16.37],
    'Europe/Prague': [50.08, 14.44],
    'Europe/Rome': [41.90, 12.50],
    'Europe/Warsaw': [52.23, 21.01],
    'Europe/Stockholm': [59.33, 18.07],
    'Europe/Oslo': [59.91, 10.75],
    'Europe/Copenhagen': [55.68, 12.57],
    'Europe/Helsinki': [60.17, 24.94],
    'Europe/Athens': [37.98, 23.73],
    'Europe/Bucharest': [44.43, 26.10],
    'Europe/Budapest': [47.50, 19.04],
    'Europe/Kyiv': [50.45, 30.52],
    'Europe/Kiev': [50.45, 30.52],
    'Europe/Istanbul': [41.01, 28.98],
    'Europe/Moscow': [55.76, 37.62],
    'Atlantic/Reykjavik': [64.15, -21.94],

    // 北美
    'America/New_York': [40.71, -74.01],
    'America/Toronto': [43.65, -79.38],
    'America/Detroit': [42.33, -83.05],
    'America/Chicago': [41.88, -87.63],
    'America/Winnipeg': [49.90, -97.14],
    'America/Denver': [39.74, -104.99],
    'America/Phoenix': [33.45, -112.07],
    'America/Edmonton': [53.54, -113.49],
    'America/Los_Angeles': [34.05, -118.24],
    'America/Vancouver': [49.28, -123.12],
    'America/Anchorage': [61.22, -149.90],
    'Pacific/Honolulu': [21.31, -157.86],
    'America/Mexico_City': [19.43, -99.13],
    'America/Halifax': [44.65, -63.57],

    // 南美
    'America/Bogota': [4.71, -74.07],
    'America/Lima': [-12.05, -77.04],
    'America/Santiago': [-33.45, -70.67],
    'America/Sao_Paulo': [-23.55, -46.63],
    'America/Argentina/Buenos_Aires': [-34.60, -58.38],
    'America/Buenos_Aires': [-34.60, -58.38],
    'America/Caracas': [10.48, -66.90],

    // 非洲
    'Africa/Cairo': [30.04, 31.24],
    'Africa/Johannesburg': [-26.20, 28.05],
    'Africa/Lagos': [6.52, 3.38],
    'Africa/Nairobi': [-1.29, 36.82],
    'Africa/Casablanca': [33.57, -7.59],
    'Africa/Algiers': [36.75, 3.06],

    // 大洋洲
    'Australia/Sydney': [-33.87, 151.21],
    'Australia/Melbourne': [-37.81, 144.96],
    'Australia/Brisbane': [-27.47, 153.03],
    'Australia/Adelaide': [-34.93, 138.60],
    'Australia/Perth': [-31.95, 115.86],
    'Pacific/Auckland': [-36.85, 174.76],
};

/**
 * 通过浏览器时区推算用户的大致经纬度（纯本地离线、无需权限弹窗）
 */
export function getApproximateUserLocation(): GeoLocation {
    try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (tz && TIMEZONE_COORDS[tz]) {
            const [lat, lon] = TIMEZONE_COORDS[tz];
            return { lat, lon };
        }
    } catch {
        // Fallback to UTC offset below
    }

    // 回退方案：根据 UTC 偏移估算经度
    const offsetHours = -new Date().getTimezoneOffset() / 60;
    const approxLon = Math.max(-180, Math.min(180, offsetHours * 15));
    return { lat: 30, lon: approxLon };
}
