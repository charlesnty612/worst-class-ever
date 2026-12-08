#!/usr/bin/env node
/**
 * 生成 PWA 图标（public/icon-192.png / public/icon-512.png）。
 *
 * 不引入任何外部素材或依赖：纯 Node（zlib）手写 PNG 编码，
 * 画面是几何图形——木框黑板 + 白色粉笔叉 + 一截黄色粉笔。
 * 重新生成：`node scripts/gen-icons.mjs`
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** RGBA 原始像素 → PNG。 */
function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 位深
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 点到线段的距离（归一化坐标）。 */
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function draw(size) {
  const buf = Buffer.alloc(size * size * 4);
  const frame = 0.07; // 木框厚度（归一化）
  const chalk = 0.035; // 粉笔线半宽
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;

      let r = 0x8a;
      let g = 0x6a;
      let b = 0x3c; // 木框
      const inside = u > frame && u < 1 - frame && v > frame && v < 1 - frame;
      if (inside) {
        r = 0x23;
        g = 0x46;
        b = 0x3a; // 黑板绿
      }

      // 粉笔叉
      const d1 = distToSegment(u, v, 0.3, 0.3, 0.7, 0.7);
      const d2 = distToSegment(u, v, 0.7, 0.3, 0.3, 0.7);
      if (Math.min(d1, d2) <= chalk) {
        r = 0xf4;
        g = 0xf4;
        b = 0xee;
      }

      // 一截黄色粉笔
      if (distToSegment(u, v, 0.74, 0.8, 0.86, 0.8) <= 0.03) {
        r = 0xf2;
        g = 0xc9;
        b = 0x4b;
      }

      const i = (y * size + x) * 4;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = 255;
    }
  }
  return encodePng(size, size, buf);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'public');
mkdirSync(outDir, { recursive: true });
for (const size of [192, 512]) {
  const file = resolve(outDir, 'icon-' + size + '.png');
  writeFileSync(file, draw(size));
  console.log('wrote ' + file);
}
