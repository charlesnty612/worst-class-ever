import * as THREE from 'three';

/**
 * 程序化贴图：全部用 2D canvas 现画，不依赖任何外部图片资产。
 * 随机数走确定性种子，避免每次刷新贴图抖动。
 */

type Ctx = CanvasRenderingContext2D;

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas 不可用');
  return [c, ctx];
}

function finish(c: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 8;
  return t;
}

/** 确定性伪随机（mulberry32）。 */
function rnd(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 教室木地板：暖色木板 + 色差 + 细木纹 + 板缝。 */
export function woodFloorTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 512);
  const r = rnd(7);
  ctx.fillStyle = '#b98b5e';
  ctx.fillRect(0, 0, 512, 512);
  const plankH = 64;
  for (let y = 0; y < 512; y += plankH) {
    const offset = Math.floor(r() * 256);
    for (let x = -256; x < 512; x += 256) {
      const shade = 0.88 + r() * 0.22;
      ctx.fillStyle = `rgb(${Math.round(188 * shade)}, ${Math.round(142 * shade)}, ${Math.round(96 * shade)})`;
      ctx.fillRect(x + offset, y, 254, plankH - 2);
      ctx.strokeStyle = 'rgba(110, 76, 44, 0.16)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 6; i++) {
        const gy = y + 6 + r() * (plankH - 14);
        ctx.beginPath();
        ctx.moveTo(x + offset, gy);
        ctx.bezierCurveTo(
          x + offset + 80, gy + (r() - 0.5) * 6,
          x + offset + 170, gy + (r() - 0.5) * 6,
          x + offset + 254, gy,
        );
        ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(66, 44, 24, 0.4)';
    ctx.fillRect(0, y + plankH - 2, 512, 2);
  }
  return finish(c, repeatX, repeatY);
}

/** 走廊水磨石：灰底 + 彩色碎石点 + 分格缝。 */
export function terrazzoTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 256);
  const r = rnd(21);
  ctx.fillStyle = '#a9a69f';
  ctx.fillRect(0, 0, 256, 256);
  const palette = ['#8b8882', '#c7c3ba', '#6f6c66', '#d8d4cb', '#9a8f80'];
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = palette[Math.floor(r() * palette.length)];
    const x = r() * 256;
    const y = r() * 256;
    const s = 1 + r() * 3;
    ctx.fillRect(x, y, s, s);
  }
  ctx.fillStyle = 'rgba(60, 58, 54, 0.5)';
  ctx.fillRect(0, 0, 256, 2);
  ctx.fillRect(0, 0, 2, 256);
  return finish(c, repeatX, repeatY);
}

/** 黑板：墨绿底 + 粉笔灰痕 + 板书。 */
export function blackboardTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 320);
  const r = rnd(3);
  const grad = ctx.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, '#234a3c');
  grad.addColorStop(1, '#1c3b30');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 320);
  // 擦过的粉笔灰
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.015 + r() * 0.03})`;
    ctx.beginPath();
    ctx.ellipse(r() * 1024, r() * 320, 60 + r() * 120, 20 + r() * 40, r() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const chalk = 'rgba(245, 245, 238, 0.88)';
  ctx.fillStyle = chalk;
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 46px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('今日值日生', 48, 58);
  ctx.font = '30px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('第三组 全体', 60, 112);
  ctx.font = 'bold 40px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('作业', 520, 58);
  ctx.font = '30px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('1. 抄写第 12 课', 540, 112);
  ctx.fillText('2. 数学练习册 P42', 540, 156);
  ctx.fillStyle = 'rgba(255, 214, 102, 0.9)';
  ctx.font = 'italic 34px "Times New Roman", serif';
  ctx.fillText('y = ax² + bx + c', 60, 214);
  ctx.fillText('E = mc²', 60, 266);
  ctx.fillStyle = 'rgba(255, 160, 160, 0.85)';
  ctx.font = '28px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('距离下课还有 —— 别被抓到', 540, 250);
  return finish(c);
}

/** 黑板上方的横幅。 */
export function bannerTexture(text: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 128);
  ctx.fillStyle = '#b8322b';
  ctx.fillRect(0, 0, 1024, 128);
  ctx.strokeStyle = '#f2d27a';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 1004, 108);
  ctx.fillStyle = '#f7e08a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 68px "Microsoft YaHei", "PingFang SC", sans-serif';
  const chars = text.split('');
  const step = 880 / chars.length;
  chars.forEach((ch, i) => ctx.fillText(ch, 72 + step * (i + 0.5), 66));
  return finish(c);
}

/** 墙上的纸质挂图（奖状 / 课程表 / 标语）。 */
export function posterTexture(kind: 'award' | 'schedule' | 'motto'): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 320);
  ctx.fillStyle = '#f7f1e1';
  ctx.fillRect(0, 0, 256, 320);
  if (kind === 'award') {
    ctx.fillStyle = '#c9a227';
    ctx.fillRect(0, 0, 256, 44);
    ctx.fillStyle = '#8a1f1f';
    ctx.textAlign = 'center';
    ctx.font = 'bold 30px "Microsoft YaHei", sans-serif';
    ctx.fillText('奖  状', 128, 32);
    ctx.fillStyle = '#3a3a3a';
    ctx.font = '18px "Microsoft YaHei", sans-serif';
    ctx.fillText('流动红旗', 128, 96);
    ctx.fillStyle = '#b8322b';
    ctx.beginPath();
    ctx.arc(128, 190, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f7e08a';
    ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
    ctx.fillText('优胜', 128, 198);
  } else if (kind === 'schedule') {
    ctx.fillStyle = '#2f5d8a';
    ctx.fillRect(0, 0, 256, 40);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
    ctx.fillText('课程表', 128, 27);
    ctx.strokeStyle = '#8a9bab';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 6; i++) {
      ctx.beginPath();
      ctx.moveTo(14, 52 + i * 42);
      ctx.lineTo(242, 52 + i * 42);
      ctx.stroke();
    }
    for (let i = 0; i <= 5; i++) {
      ctx.beginPath();
      ctx.moveTo(14 + i * 45.6, 52);
      ctx.lineTo(14 + i * 45.6, 304);
      ctx.stroke();
    }
    ctx.fillStyle = '#3b4a5a';
    ctx.font = '15px "Microsoft YaHei", sans-serif';
    const cells = ['语文', '数学', '英语', '物理', '化学'];
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 5; col++) {
        ctx.fillText(cells[(row + col) % cells.length], 37 + col * 45.6, 78 + row * 42);
      }
    }
  } else {
    ctx.fillStyle = '#3d6b54';
    ctx.fillRect(10, 10, 236, 300);
    ctx.fillStyle = '#f7f1e1';
    ctx.textAlign = 'center';
    ctx.font = 'bold 46px "Microsoft YaHei", sans-serif';
    ctx.fillText('勤学', 128, 110);
    ctx.fillText('善思', 128, 190);
    ctx.fillText('笃行', 128, 270);
  }
  return finish(c);
}

/** 后墙黑板报：彩色粉笔画。 */
export function blackboardReportTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 384);
  const grad = ctx.createLinearGradient(0, 0, 0, 384);
  grad.addColorStop(0, '#24463b');
  grad.addColorStop(1, '#1d382f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 384);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255, 226, 138, 0.92)';
  ctx.font = 'bold 60px "Microsoft YaHei", sans-serif';
  ctx.fillText('黑 板 报', 512, 62);
  const colors = ['rgba(255,170,170,0.9)', 'rgba(170,220,255,0.9)', 'rgba(190,240,180,0.9)', 'rgba(255,226,138,0.9)'];
  ctx.font = '30px "Microsoft YaHei", sans-serif';
  const words = ['春', '风', '十', '里', '不', '如', '你'];
  words.forEach((w, i) => {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillText(w, 150 + i * 60, 170);
  });
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(820, 190, 70, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(790, 205);
  ctx.quadraticCurveTo(820, 245, 850, 205);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(800, 172, 8, 0, Math.PI * 2);
  ctx.arc(840, 172, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(170,220,255,0.85)';
  ctx.font = '26px "Microsoft YaHei", sans-serif';
  ctx.fillText('本期主题：期中考试倒计时', 512, 310);
  return finish(c);
}

/** 通用木纹（课桌 / 讲台 / 门）。 */
export function woodTexture(base: string, dark: string, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 256);
  const r = rnd(base.length * 13 + 5);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = dark;
  for (let i = 0; i < 26; i++) {
    ctx.globalAlpha = 0.08 + r() * 0.14;
    ctx.lineWidth = 1 + r() * 2;
    const y = r() * 256;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(80, y + (r() - 0.5) * 14, 170, y + (r() - 0.5) * 14, 256, y + (r() - 0.5) * 6);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return finish(c, repeatX, repeatY);
}

/**
 * 课本封面 / 书脊：灰底（会被 instanceColor 染成书皮颜色）+ 书名条 + 装饰圆。
 * 底色刻意比书名条暗一档，染色后书名条仍能读出来。
 */
export function bookCoverTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 96);
  ctx.fillStyle = '#c4c4c4';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.fillRect(0, 0, 14, 96);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(40, 24, 112, 48);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.fillRect(52, 38, 62, 7);
  ctx.fillRect(52, 54, 88, 5);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.beginPath();
  ctx.arc(206, 48, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.fillRect(0, 0, 256, 3);
  ctx.fillRect(0, 93, 256, 3);
  return finish(c);
}

/**
 * 烟团：软边径向渐变 + 若干偏心团块，做出「一团粉笔灰」而不是一颗玻璃球。
 * 所有团块的外沿都必须收在画布内（中心偏移 + 半径 <= 0.5 * size），
 * 否则 Sprite 会出现方形硬边。
 */
export function smokePuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = canvas(size, size);
  const r = rnd(41);
  ctx.clearRect(0, 0, size, size);
  const blob = (cx: number, cy: number, rad: number, alpha: number): void => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    g.addColorStop(0.55, `rgba(255, 255, 255, ${alpha * 0.45})`);
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  };
  blob(size / 2, size / 2, size * 0.48, 0.55);
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * size * 0.13;
    blob(size / 2 + Math.cos(a) * d, size / 2 + Math.sin(a) * d, size * (0.18 + r() * 0.16), 0.28);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * 家具接地暗斑：烘焙式环境光遮蔽，垫在课桌 / 椅子脚下的软边椭圆黑影。
 * 纯黑 + alpha，不参与光照；没有它低多边形家具会「浮」在地板上。
 */
export function contactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = canvas(size, size);
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.scale(1, 0.78);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.47);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.9)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.5)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(-size / 2, -size / 0.78, size, size / 0.78 * 2);
  ctx.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * 矿棉板吊顶：浅色底 + 细碎斑点 + 一圈板缝（一张贴图 = 一块 0.6m 的板）。
 * 天花板是自发光材质（太阳照不到背面），所以这张贴图要同时当 map 与 emissiveMap：
 * 只给 map 的话板缝会被自发光冲掉，仍然是一片纯白。
 */
export function ceilingTileTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 256);
  const r = rnd(9041);
  ctx.fillStyle = '#f2efe8';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = `rgba(120, 112, 100, ${0.03 + r() * 0.05})`;
    const s = 1 + r() * 2;
    ctx.fillRect(r() * 256, r() * 256, s, s);
  }
  // 板缝画在贴图边缘，平铺后自然连成网格
  ctx.fillStyle = 'rgba(128, 122, 110, 0.55)';
  ctx.fillRect(0, 0, 256, 3);
  ctx.fillRect(0, 0, 3, 256);
  return finish(c, repeatX, repeatY);
}
