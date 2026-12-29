/**
 * 从纯绿幕反求覆盖率及前景色。工作缓存按 0xAARRGGBB 存储直通颜色，
 * 只有在滤波与 4:2:0 色度采样时使用覆盖率加权，避免把绿幕或黑底混进轮廓。
 */
function byte(v: number): number {
  return Math.max(0, Math.min(255, (v + 0.5) | 0));
}

function pixel(r: number, g: number, b: number): number {
  const peak = Math.max(r, b);
  if (g <= peak) return (255 << 24) | (r << 16) | (g << 8) | b;
  const deficit = 255 - g;
  const distance = Math.max(peak, deficit);
  // 码流量化造成的近绿底噪不应被放大成彩点。
  if (distance <= 12) return 0;
  // 明亮的透明粒子通常至少有一个通道接近满值。直接相加会让粉色气泡变灰。
  // 暗物体的遮挡量主要来自绿通道缺口，按两者比例平滑补回，避免硬色相边界。
  const dark = Math.max(
    0,
    Math.min(1, (deficit - 0.55 * peak) / Math.max(1, 0.9 * peak)),
  );
  const base = distance + 0.62 * Math.min(peak, deficit) * dark;
  const coverage = Math.min(
    255,
    base + Math.max(0, 1 - (g - peak) / 20) * (255 - base),
  );
  const a = byte(coverage * Math.min(1, (distance - 12) / 18));
  if (a < 3) return 0;
  // C = a F + (1-a) (0,255,0)。低透明度区用未降噪的覆盖率解色。
  const inv = 255 / coverage;
  const red = byte(r * inv);
  const blue = byte(b * inv);
  let green = Math.min(Math.max(red, blue), 255 - deficit * inv);
  if (r > b + 10) green = Math.min(green, 0.86 * red + 0.14 * blue);
  if (b > r + 9) green = Math.min(green, 0.77 * blue + 0.23 * red);
  return (a << 24) | (red << 16) | (byte(green) << 8) | blue;
}

export function alphaOf(r: number, g: number, b: number): number {
  return pixel(r, g, b) >>> 24;
}

// 3×3 羽化只作用于边缘。5×5 高置信邻域补色，保留独立的烟雾、气泡和光点。
const weights = [1, 3, 5, 3, 1];
function refine(
  src: Uint32Array,
  dst: Uint32Array,
  w: number,
  h: number,
): void {
  dst.set(src);
  for (let y = 2; y < h - 2; y++) {
    const end = (y + 1) * w - 2;
    for (let i = y * w + 2; i < end; i++) {
      const p = src[i];
      const a = p >>> 24;
      if (!p && !(src[i - 1] | src[i + 1] | src[i - w] | src[i + w])) continue;
      if (
        a === 255 &&
        (src[i - 1] & src[i + 1] & src[i - w] & src[i + w]) >>> 24 === 255
      )
        continue;
      let sum = 0,
        peak = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const n = src[i + dy * w + dx] >>> 24;
          sum += n * (dx ? 1 : 3) * (dy ? 1 : 3);
          peak = Math.max(peak, n);
        }
      const av = sum / 25;
      const alpha = byte(
        peak > 215 ? ((av - 12) * 261) / 255 : (3 * a + av) / 4,
      );
      if (alpha < 3) {
        dst[i] = 0;
        continue;
      }
      let rr = 0,
        gg = 0,
        bb = 0,
        total = 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const q = src[i + dy * w + dx];
          const v = q >>> 24;
          if (v < 4) continue;
          const weight =
            weights[dy + 2] * weights[dx + 2] * v * (1 + ((v * v) >>> 9));
          total += weight;
          rr += ((q >>> 16) & 255) * weight;
          gg += ((q >>> 8) & 255) * weight;
          bb += (q & 255) * weight;
        }
      if (!total) {
        dst[i] = 0;
        continue;
      }
      const blend =
        peak <= 215 && a > 12 ? 0.25 : Math.min(1, (510 - a - alpha) / 127.5);
      const k = blend / total;
      const red = byte(rr * k + ((p >>> 16) & 255) * (1 - blend));
      const green = byte(gg * k + ((p >>> 8) & 255) * (1 - blend));
      const blue = byte(bb * k + (p & 255) * (1 - blend));
      dst[i] =
        (alpha << 24) |
        (red << 16) |
        (Math.min(green, Math.max(red, blue)) << 8) |
        blue;
    }
  }
}

// 每个 2×2 块共享 U/V。透明像素不参与色度平均，外扩一格以免缩放时出现黑线。
function planes(pixels: Uint32Array, w: number, h: number): Buffer {
  const n = w * h,
    u = n,
    v = n + n / 4,
    alpha = n + n / 2;
  const data = Buffer.alloc((n * 5) / 2);
  data.fill(16, 0, n);
  data.fill(128, u, alpha);
  let block = 0;
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2, block++) {
      const i = y * w + x;
      if (!(pixels[i] | pixels[i + 1] | pixels[i + w] | pixels[i + w + 1]))
        continue;
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let dy = 0; dy <= w; dy += w)
        for (let j = i + dy; j <= i + dy + 1; j++) {
          const p = pixels[j],
            weight = p >>> 24;
          const red = (p >>> 16) & 255,
            green = (p >>> 8) & 255,
            blue = p & 255;
          data[alpha + j] = weight;
          data[j] = 16 + ((66 * red + 129 * green + 25 * blue + 128) >>> 8);
          r += red * weight;
          g += green * weight;
          b += blue * weight;
          a += weight;
        }
      data[u + block] = byte(128 + (-38 * r - 74 * g + 112 * b) / (256 * a));
      data[v + block] = byte(128 + (112 * r - 94 * g - 18 * b) / (256 * a));
      if (a < 1020) {
        const luma =
          16 + (((66 * r + 129 * g + 25 * b + 128 * a) / (256 * a)) | 0);
        for (let dy = 0; dy <= w; dy += w)
          for (let j = i + dy; j <= i + dy + 1; j++) {
            if (!pixels[j]) data[j] = luma;
          }
      }
    }
  for (let y = 2; y < h - 2; y += 2)
    for (let x = 2; x < w - 2; x += 2) {
      const i = y * w + x;
      if (pixels[i] | pixels[i + 1] | pixels[i + w] | pixels[i + w + 1])
        continue;
      if (
        !(
          pixels[i - 1] |
          pixels[i + 2] |
          pixels[i - w] |
          pixels[i - w + 1] |
          pixels[i + 2 * w] |
          pixels[i + 2 * w + 1] |
          pixels[i + w - 1] |
          pixels[i + w + 2]
        )
      )
        continue;
      const here = ((y * w) / 2 + x) / 2;
      let best = 0,
        neighbor = here,
        index = i;
      for (let dy = -2; dy <= 2; dy += 2)
        for (let dx = -2; dx <= 2; dx += 2) {
          const j = i + dy * w + dx;
          const score =
            ((pixels[j] >>> 24) +
              (pixels[j + 1] >>> 24) +
              (pixels[j + w] >>> 24) +
              (pixels[j + w + 1] >>> 24)) *
            (dx && dy ? 1 : 2);
          if (score > best) {
            best = score;
            index = j;
            neighbor = here + ((dy * w) / 2 + dx) / 2;
          }
        }
      data[u + here] = data[u + neighbor];
      data[v + here] = data[v + neighbor];
      data[i] =
        data[i + 1] =
        data[i + w] =
        data[i + w + 1] =
          (data[index] +
            data[index + 1] +
            data[index + w] +
            data[index + w + 1] +
            2) >>>
          2;
    }
  return data;
}

// 大片独立道具在淡入淡出时可能同时含深浅两色。对远离主体、亮度一致变化的
// 区域做低分辨率连通域分析，以最饱和的色块估计整体覆盖率，防止红色穿越
// 绿幕色相分界时突然变成不透明的橄榄色。细小粒子和主角沿用逐像素解色。
const tile = 8;
function fadeRegions(sample: Uint8Array, cols: number, rows: number) {
  const n = cols * rows;
  const active = new Uint8Array(n);
  const queue = new Int32Array(n);
  const regions = [];
  for (let i = 0, j = 0; i < n; i++, j += 3)
    active[i] =
      Math.max(sample[j], 255 - sample[j + 1], sample[j + 2]) > 22 ? 1 : 0;
  for (let start = 0; start < n; start++) {
    if (!active[start]) continue;
    let left = cols,
      right = 0,
      top = rows,
      bottom = 0,
      peak = 0,
      sum = 0,
      cool = 0,
      warm = 0,
      red = 0;
    let tail = 1;
    queue[0] = start;
    active[start] = 0;
    for (let head = 0; head < tail; head++) {
      const at = queue[head],
        x = at % cols,
        y = (at / cols) | 0;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      const r = sample[at * 3],
        b = sample[at * 3 + 2],
        d = Math.max(r, b, 255 - sample[at * 3 + 1]);
      if (b > r * 1.2) cool++;
      peak = Math.max(peak, d);
      sum += d;
      if (r > 1.45 * b && r > d * 0.55) warm++;
      if (r > b * 1.65 && r > d * 0.72 && 255 - sample[at * 3 + 1] > r * 0.68)
        red++;
      for (let dy = Math.max(0, y - 1); dy <= Math.min(rows - 1, y + 1); dy++)
        for (
          let dx = Math.max(0, x - 1);
          dx <= Math.min(cols - 1, x + 1);
          dx++
        ) {
          const next = dy * cols + dx;
          if (active[next]) {
            active[next] = 0;
            queue[tail++] = next;
          }
        }
    }
    const denseRed = tail >= Math.max(10, n * 0.0007) && red > tail * 0.46;
    if (!denseRed && (tail < Math.max(64, n * 0.008) || warm < tail * 0.15))
      continue;
    // 多色道具上偶尔有独立的高光。用第 98 百分位避免几颗亮点抬高整层不透明度。
    const mixed = tail >= Math.max(96, n * 0.018) && cool > tail * 0.35;
    if (mixed) {
      const hist = new Uint32Array(256);
      for (let i = 0; i < tail; ++i) {
        const j = queue[i] * 3;
        hist[Math.max(sample[j], 255 - sample[j + 1], sample[j + 2])]++;
      }
      for (let strongest = 0; peak > 0; peak--) {
        strongest += hist[peak];
        if (strongest > tail * 0.02) break;
      }
    }
    if (peak >= 243 || peak < 35 || sum < tail * peak * 0.6) continue;
    regions.push({
      left: left * tile,
      top: top * tile,
      right: (right + 1) * tile,
      bottom: (bottom + 1) * tile,
      peak,
      mixed,
    });
  }
  return regions;
}

export function detectFades(rgb: Uint8Array, w: number, h: number) {
  const cols = Math.floor(w / tile),
    rows = Math.floor(h / tile);
  const sample = new Uint8Array(cols * rows * 3);
  let warmArea = 0;
  const reds: number[] = [];

  for (let y = 0, k = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const i = ((y * tile + 4) * w + x * tile + 4) * 3;
      if (
        rgb[i] > 70 &&
        rgb[i + 1] > rgb[i] &&
        rgb[i + 1] < 235 &&
        rgb[i] > rgb[i + 2] * 1.35
      )
        warmArea++;
      const r = rgb[i],
        deficit = 255 - rgb[i + 1];
      const d = Math.max(r, deficit, rgb[i + 2]);
      if (
        r > 44 &&
        r > rgb[i + 2] * 1.65 &&
        r > d * 0.72 &&
        deficit > r * 0.68 &&
        d < 223
      )
        reds.push(d);
      sample[k++] = rgb[i];
      sample[k++] = rgb[i + 1];
      sample[k++] = rgb[i + 2];
    }
  const area = cols * rows;
  const broad = warmArea > area * 0.025;
  // 道具和主体相接时无法单靠连通域找到边界。强红色群的中值对高光与阴影更稳健。
  let layer = 0;
  if (reds.length > Math.max(32, area * 0.025)) {
    reds.sort((a, b) => a - b);
    const median = reds[reds.length >>> 1];
    // 接近实色时，整体提亮会把透明轮廓误补成实体。
    if (median < 166 && (warmArea > area * 0.016 || median < 115))
      layer = byte(median * 1.28);
  }
  return { regions: fadeRegions(sample, cols, rows), broad, layer };
}

function restoreFades(
  rgb: Uint8Array,
  pixels: Uint32Array,
  w: number,
  h: number,
) {
  const { regions, broad, layer } = detectFades(rgb, w, h);
  // 当大块暖色半透明物体与主体重叠，或多件道具一起淡入时，中性色上的
  // 绿光缺口与红通道之和给出更可靠的覆盖率。保留原始高光与低透明度柔边。
  if (broad || layer || regions.length > 1) {
    for (let i = 0, j = 0; i < pixels.length; i++, j += 3) {
      const r = rgb[j],
        g = rgb[j + 1],
        b = rgb[j + 2];
      if (layer) {
        const d = Math.max(r, 255 - g, b);
        if (d > layer * 0.42 && d <= layer + 8) {
          const a = Math.max(layer, d),
            k = 255 / a;
          const red = byte(r * k),
            blue = byte(b * k);
          const green = Math.min(
            Math.max(red, blue),
            byte(255 - (255 - g) * k),
          );
          pixels[i] = (a << 24) | (red << 16) | (green << 8) | blue;
          continue;
        }
      }
      if (
        g <= r ||
        r <= b ||
        r < 36 ||
        g >= 249 ||
        b < r * (broad ? 0.1 : 0.72)
      )
        continue;
      const a = Math.min(255, r + 255 - g);
      const inv = 255 / a;
      const red = byte(r * inv);
      const green = byte((255 - (255 - g) * inv) * (broad ? 0.96 : 1));
      pixels[i] = (a << 24) | (red << 16) | (green << 8) | byte(b * inv);
    }
  }
  for (const region of regions) {
    const opacity = byte(region.peak * 1.045);
    for (
      let y = Math.max(0, region.top - tile);
      y < Math.min(h, region.bottom + tile);
      y++
    )
      for (
        let x = Math.max(0, region.left - tile);
        x < Math.min(w, region.right + tile);
        x++
      ) {
        const i = y * w + x,
          j = 3 * i;
        const r = rgb[j],
          g = rgb[j + 1],
          b = rgb[j + 2];
        const d = Math.max(r, b, 255 - g);
        if (d <= 12 || d > opacity + 10) continue;
        // 多色道具周围的光晕有自己的透明度。整体补色会把光晕压暗成一圈灰边。
        if (region.mixed && 255 - g < 0.4 * d && d < opacity * 0.92) continue;
        const a = Math.max(d, opacity);
        const k = 255 / a;
        const red = byte(r * k),
          blue = byte(b * k);
        const green = Math.min(Math.max(red, blue), byte(255 - (255 - g) * k));
        const alpha = byte(
          a * Math.min(1, (d - 12) / Math.max(18, 0.54 * a - 12)),
        );
        pixels[i] = (alpha << 24) | (red << 16) | (green << 8) | blue;
      }
  }
}

export function createKeyer(
  width: number,
  height: number,
): (rgb: Uint8Array) => Buffer {
  if (width <= 0 || height <= 0 || width % 2 || height % 2)
    throw new Error('4:2:0 画面宽高必须为正偶数');
  const n = width * height;
  const src = new Uint32Array(n),
    dst = new Uint32Array(n);
  return (rgb) => {
    if (rgb.length !== 3 * n) throw new Error('RGB 帧不完整');
    for (let i = 0, j = 0; i < n; i++, j += 3)
      src[i] = pixel(rgb[j], rgb[j + 1], rgb[j + 2]);
    restoreFades(rgb, src, width, height);
    refine(src, dst, width, height);
    return planes(dst, width, height);
  };
}
