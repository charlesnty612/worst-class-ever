import * as THREE from 'three';
import { FURNITURE } from './palette';

/**
 * 程序化贴图：全部用 2D canvas 现画，不依赖任何外部图片资产。
 * 随机数走确定性种子，避免每次刷新贴图抖动。
 *
 * 2026-12-11 美术重构：新增墙面漆、窗外景色、窗帘、阳光光斑 / 光柱、公告栏、门牌、
 * 挂历、笔记本屏幕、喇叭网罩、书页、纸张等贴图；地板 / 水磨石 / 黑板 / 黑板报重画得更细。
 */

type Ctx = CanvasRenderingContext2D;

const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';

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

/** 不平铺的贴图（海报、门牌、屏幕这类整张贴一次的）。 */
function clamp(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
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

/**
 * 教室木地板：八条错缝木板 + 色差 + 长木纹 + 偶发木节 + 板缝。
 * 浅枫木色（2026-12-12 第二轮）：压低饱和度、提亮，把橙棕让给课桌、把深色让给椅子。
 */
export function woodFloorTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 1024);
  const r = rnd(7);
  ctx.fillStyle = FURNITURE.floor;
  ctx.fillRect(0, 0, 1024, 1024);
  const plankH = 128;
  for (let y = 0; y < 1024; y += plankH) {
    const offset = Math.floor(r() * 512);
    for (let x = -512; x < 1024; x += 512) {
      const shade = 0.94 + r() * 0.1;
      const warm = (r() - 0.5) * 8;
      ctx.fillStyle =
        'rgb(' +
        Math.round((204 + warm) * shade) +
        ',' +
        Math.round(176 * shade) +
        ',' +
        Math.round((134 - warm) * shade) +
        ')';
      ctx.fillRect(x + offset, y, 510, plankH - 2);
      ctx.strokeStyle = 'rgba(120, 90, 58, 0.18)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 9; i++) {
        const gy = y + 8 + r() * (plankH - 18);
        ctx.beginPath();
        ctx.moveTo(x + offset, gy);
        ctx.bezierCurveTo(
          x + offset + 160,
          gy + (r() - 0.5) * 10,
          x + offset + 340,
          gy + (r() - 0.5) * 10,
          x + offset + 510,
          gy + (r() - 0.5) * 6,
        );
        ctx.stroke();
      }
      if (r() < 0.35) {
        const kx = x + offset + 60 + r() * 380;
        const ky = y + 22 + r() * (plankH - 44);
        ctx.fillStyle = 'rgba(112, 80, 48, 0.24)';
        ctx.beginPath();
        ctx.ellipse(kx, ky, 9 + r() * 6, 5 + r() * 3, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(96, 70, 44, 0.32)';
      ctx.fillRect(x + offset + 508, y, 2, plankH);
    }
    ctx.fillStyle = 'rgba(92, 68, 42, 0.42)';
    ctx.fillRect(0, y + plankH - 2, 1024, 2);
  }
  return finish(c, repeatX, repeatY);
}

/** 走廊 / 办公室水磨石：灰底 + 大小不一的彩色碎石 + 铜条分格。 */
export function terrazzoTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 512);
  const r = rnd(21);
  ctx.fillStyle = '#b4b1a9';
  ctx.fillRect(0, 0, 512, 512);
  const palette = ['#8f8c85', '#cfccc3', '#75726c', '#dedad1', '#a39887', '#9aa3a8', '#c2b29b'];
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = palette[Math.floor(r() * palette.length)];
    const x = r() * 512;
    const y = r() * 512;
    const s = 1.5 + r() * 5;
    ctx.beginPath();
    ctx.ellipse(x, y, s, s * (0.6 + r() * 0.5), r() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(150, 128, 84, 0.7)';
  ctx.fillRect(0, 0, 512, 3);
  ctx.fillRect(0, 0, 3, 512);
  return finish(c, repeatX, repeatY);
}

/** 墙面乳胶漆：米白底 + 细颗粒 + 竖向刷痕。按世界坐标平铺（3m 一张）。 */
export function wallPaintTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 512);
  const r = rnd(101);
  ctx.fillStyle = '#f4efe4';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 7000; i++) {
    const v = r() < 0.5 ? 255 : 168;
    ctx.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.018 + r() * 0.03).toFixed(3) + ')';
    ctx.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2);
  }
  for (let i = 0; i < 46; i++) {
    ctx.fillStyle = 'rgba(168, 156, 138, ' + (0.012 + r() * 0.02).toFixed(3) + ')';
    ctx.fillRect(r() * 512, 0, 2 + r() * 7, 512);
  }
  return finish(c);
}

/** 黑板：墨绿底 + 擦痕 + 三栏板书（值日 / 作业 / 通知）+ 公式 + 角落涂鸦。 */
export function blackboardTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 320);
  const r = rnd(3);
  const grad = ctx.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, '#254c3e');
  grad.addColorStop(1, '#1b392f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 320);
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = 'rgba(255,255,255,' + (0.012 + r() * 0.028).toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(r() * 1024, r() * 320, 60 + r() * 130, 18 + r() * 40, r() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 26;
  for (let i = 0; i < 9; i++) {
    const sx = r() * 1024;
    const sy = 40 + r() * 240;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + 90 + r() * 80, sy + (r() - 0.5) * 70, sx + 180 + r() * 120, sy + (r() - 0.5) * 40);
    ctx.stroke();
  }
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(246, 246, 238, 0.9)';
  ctx.font = 'bold 44px ' + FONT;
  ctx.fillText('今日值日生', 44, 52);
  ctx.fillRect(44, 80, 214, 3);
  ctx.font = '28px ' + FONT;
  ctx.fillText('第三组 全体', 54, 112);
  ctx.fillText('（擦黑板别偷懒）', 44, 152);
  ctx.font = 'bold 44px ' + FONT;
  ctx.fillText('作业', 372, 52);
  ctx.fillRect(372, 80, 96, 3);
  ctx.font = '28px ' + FONT;
  ctx.fillText('1. 抄写第 12 课', 384, 112);
  ctx.fillText('2. 数学练习册 P42', 384, 152);
  ctx.fillText('3. 英语单词默写', 384, 192);
  ctx.font = 'bold 44px ' + FONT;
  ctx.fillText('通知', 730, 52);
  ctx.fillRect(730, 80, 96, 3);
  ctx.font = '28px ' + FONT;
  ctx.fillText('下午班会课', 742, 112);
  ctx.fillText('调座位', 742, 152);
  ctx.fillStyle = 'rgba(255, 216, 110, 0.92)';
  ctx.font = 'italic 34px "Times New Roman", serif';
  ctx.fillText('y = ax² + bx + c', 48, 232);
  ctx.fillText('E = mc²', 48, 282);
  ctx.fillStyle = 'rgba(255, 168, 168, 0.88)';
  ctx.font = '26px ' + FONT;
  ctx.fillText('距离下课还有 —— 别被抓到', 560, 268);
  const edge = ctx.createLinearGradient(0, 0, 0, 320);
  edge.addColorStop(0, 'rgba(0,0,0,0.22)');
  edge.addColorStop(0.08, 'rgba(0,0,0,0)');
  edge.addColorStop(0.92, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 1024, 320);
  return clamp(c);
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
  ctx.font = 'bold 68px ' + FONT;
  const chars = text.split('');
  const step = 880 / chars.length;
  chars.forEach((ch, i) => ctx.fillText(ch, 72 + step * (i + 0.5), 66));
  return clamp(c);
}

/** 墙上的纸质挂图（奖状 / 课程表 / 校训）。 */
export function posterTexture(kind: 'award' | 'schedule' | 'motto'): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 320);
  ctx.fillStyle = '#f7f1e1';
  ctx.fillRect(0, 0, 256, 320);
  if (kind === 'award') {
    ctx.fillStyle = '#c9a227';
    ctx.fillRect(0, 0, 256, 44);
    ctx.fillStyle = '#8a1f1f';
    ctx.textAlign = 'center';
    ctx.font = 'bold 30px ' + FONT;
    ctx.fillText('奖  状', 128, 32);
    ctx.fillStyle = '#3a3a3a';
    ctx.font = '18px ' + FONT;
    ctx.fillText('流动红旗', 128, 96);
    ctx.fillStyle = '#b8322b';
    ctx.beginPath();
    ctx.arc(128, 190, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f7e08a';
    ctx.font = 'bold 22px ' + FONT;
    ctx.fillText('优胜', 128, 198);
  } else if (kind === 'schedule') {
    ctx.fillStyle = '#2f5d8a';
    ctx.fillRect(0, 0, 256, 40);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 22px ' + FONT;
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
    ctx.font = '15px ' + FONT;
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
    ctx.font = 'bold 46px ' + FONT;
    ctx.fillText('勤学', 128, 110);
    ctx.fillText('善思', 128, 190);
    ctx.fillText('笃行', 128, 270);
  }
  return clamp(c);
}

/** 后墙黑板报：彩色粉笔画（标题 + 花边 + 主题字 + 学习园地 + 笑脸）。 */
export function blackboardReportTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 384);
  const r = rnd(11);
  const grad = ctx.createLinearGradient(0, 0, 0, 384);
  grad.addColorStop(0, '#25483c');
  grad.addColorStop(1, '#1c372e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 384);
  for (let i = 0; i < 50; i++) {
    ctx.fillStyle = 'rgba(255,255,255,' + (0.01 + r() * 0.025).toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(r() * 1024, r() * 384, 50 + r() * 120, 16 + r() * 36, r() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255, 226, 138, 0.95)';
  ctx.font = 'bold 58px ' + FONT;
  ctx.fillText('黑 板 报', 512, 56);
  ctx.strokeStyle = 'rgba(255, 226, 138, 0.75)';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 8]);
  ctx.strokeRect(24, 22, 976, 340);
  ctx.setLineDash([]);
  const colors = [
    'rgba(255,170,170,0.92)',
    'rgba(170,220,255,0.92)',
    'rgba(190,240,180,0.92)',
    'rgba(255,226,138,0.92)',
  ];
  ctx.font = 'bold 40px ' + FONT;
  '春风十里不如你'.split('').forEach((w, i) => {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillText(w, 96 + i * 54, 148);
  });
  ctx.font = '24px ' + FONT;
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.fillText('本期主题：期中考试倒计时', 250, 216);
  ctx.strokeStyle = 'rgba(170,220,255,0.7)';
  ctx.lineWidth = 2;
  ctx.strokeRect(430, 112, 250, 180);
  ctx.fillStyle = 'rgba(170,220,255,0.92)';
  ctx.font = 'bold 26px ' + FONT;
  ctx.fillText('学习园地', 555, 138);
  ctx.font = '20px ' + FONT;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('数学小组  进步之星', 555, 182);
  ctx.fillText('英语角    每天十个词', 555, 214);
  ctx.fillText('错题本    记得常翻', 555, 246);
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(840, 176, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(812, 190);
  ctx.quadraticCurveTo(840, 226, 868, 190);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.beginPath();
  ctx.arc(822, 162, 7, 0, Math.PI * 2);
  ctx.arc(858, 162, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(190,240,180,0.9)';
  ctx.font = '24px ' + FONT;
  ctx.fillText('卫生评比：本周第一', 840, 268);
  ctx.fillStyle = 'rgba(255,170,170,0.88)';
  ctx.font = '22px ' + FONT;
  ctx.fillText('值日生记得关窗', 250, 320);
  return clamp(c);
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

/** 书页侧面：一摞纸的横纹（比封面略小一圈，露在封面三面之外）。 */
export function bookPagesTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  ctx.fillStyle = '#f4f0e6';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(120, 110, 95, 0.3)';
  for (let y = 2; y < 64; y += 4) ctx.fillRect(0, y, 64, 1);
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
    g.addColorStop(0, 'rgba(255, 255, 255, ' + alpha + ')');
    g.addColorStop(0.55, 'rgba(255, 255, 255, ' + alpha * 0.45 + ')');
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
  return clamp(c);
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
  ctx.fillRect(-size / 2, -size / 0.78, size, (size / 0.78) * 2);
  ctx.restore();
  return clamp(c);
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
    ctx.fillStyle = 'rgba(120, 112, 100, ' + (0.03 + r() * 0.05).toFixed(3) + ')';
    const s = 1 + r() * 2;
    ctx.fillRect(r() * 256, r() * 256, s, s);
  }
  ctx.fillStyle = 'rgba(128, 122, 110, 0.55)';
  ctx.fillRect(0, 0, 256, 3);
  ctx.fillRect(0, 0, 3, 256);
  return finish(c, repeatX, repeatY);
}

/** 窗外景色：天空渐变 + 云 + 远处教学楼 + 树 + 操场。贴窗玻璃（不受光，自带亮度）。 */
export function windowViewTexture(mirror = false): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 384);
  const r = rnd(77);
  const sky = ctx.createLinearGradient(0, 0, 0, 300);
  sky.addColorStop(0, '#62a8e4');
  sky.addColorStop(0.6, '#a6d2f2');
  sky.addColorStop(1, '#e2f1fb');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 384);
  for (let i = 0; i < 7; i++) {
    const cx = r() * 512;
    const cy = 36 + r() * 150;
    const s = 28 + r() * 46;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    const lobes = [
      [0, 0, 1],
      [-0.9, 0.15, 0.7],
      [0.9, 0.2, 0.75],
      [0.3, -0.35, 0.7],
      [-0.4, -0.3, 0.6],
    ];
    for (const l of lobes) {
      ctx.beginPath();
      ctx.ellipse(cx + l[0] * s, cy + l[1] * s, s * l[2] * 1.2, s * l[2] * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#cdd6de';
  ctx.fillRect(36, 186, 268, 198);
  ctx.fillStyle = '#bcc8d2';
  ctx.fillRect(318, 216, 176, 168);
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 8; col++) {
      ctx.fillStyle = (row + col) % 3 === 0 ? '#8fb4d6' : '#a9c7e3';
      ctx.fillRect(54 + col * 30, 202 + row * 32, 20, 18);
    }
  }
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      ctx.fillStyle = '#9bbcd8';
      ctx.fillRect(334 + col * 32, 232 + row * 32, 20, 18);
    }
  }
  ctx.fillStyle = '#b9c7a8';
  ctx.fillRect(0, 340, 512, 44);
  for (let i = 0; i < 9; i++) {
    const x = i * 62 + r() * 28;
    const h = 58 + r() * 52;
    ctx.fillStyle = i % 2 === 0 ? '#5e9d63' : '#4f8f58';
    ctx.beginPath();
    ctx.ellipse(x, 384 - h * 0.5, 46, h * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = clamp(c);
  if (mirror) {
    t.repeat.x = -1;
    t.offset.x = 1;
  }
  return t;
}

/** 窗帘布：竖褶明暗 + 细布纹 + 下摆压暗。 */
export function curtainTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 256);
  const r = rnd(55);
  for (let x = 0; x < 256; x++) {
    const fold = 0.5 + 0.5 * Math.sin((x / 256) * Math.PI * 2 * 4);
    const v = Math.round(190 + fold * 50);
    ctx.fillStyle = 'rgb(' + (v - 20) + ',' + v + ',' + (v + 12) + ')';
    ctx.fillRect(x, 0, 1, 256);
  }
  for (let i = 0; i < 1500; i++) {
    ctx.fillStyle = 'rgba(255,255,255,' + (0.03 + r() * 0.05).toFixed(3) + ')';
    ctx.fillRect(r() * 256, r() * 256, 1, 3);
  }
  const g = ctx.createLinearGradient(0, 256, 0, 196);
  g.addColorStop(0, 'rgba(60, 80, 100, 0.2)');
  g.addColorStop(1, 'rgba(60, 80, 100, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 196, 256, 60);
  return clamp(c);
}

/** 地面阳光光斑：四格窗影 + 软边（加色贴花用）。 */
export function sunPatchTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 128);
  ctx.clearRect(0, 0, 256, 128);
  ctx.shadowColor = 'rgba(255, 238, 200, 0.9)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = 'rgba(255, 240, 205, 0.85)';
  const panes = [
    [16, 12, 100, 46],
    [140, 12, 100, 46],
    [16, 70, 100, 46],
    [140, 70, 100, 46],
  ];
  for (const p of panes) ctx.fillRect(p[0], p[1], p[2], p[3]);
  return clamp(c);
}

/** 窗边光柱：上亮下淡 + 两侧软边（加色薄片用）。贴图顶边 = 窗口一侧。 */
export function lightShaftTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255, 244, 214, 0.55)');
  g.addColorStop(0.5, 'rgba(255, 244, 214, 0.22)');
  g.addColorStop(1, 'rgba(255, 244, 214, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  const side = ctx.createLinearGradient(0, 0, 64, 0);
  side.addColorStop(0, 'rgba(0, 0, 0, 1)');
  side.addColorStop(0.2, 'rgba(0, 0, 0, 0)');
  side.addColorStop(0.8, 'rgba(0, 0, 0, 0)');
  side.addColorStop(1, 'rgba(0, 0, 0, 1)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, 64, 256);
  ctx.globalCompositeOperation = 'source-over';
  return clamp(c);
}

/** 走廊公告栏：软木板 + 图钉 + 几张通知 / 值周表 / 光荣榜。 */
export function noticeBoardTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 320);
  const r = rnd(31);
  ctx.fillStyle = '#b98d5c';
  ctx.fillRect(0, 0, 512, 320);
  for (let i = 0; i < 2500; i++) {
    ctx.fillStyle = 'rgba(' + (r() < 0.5 ? '90,62,34' : '226,190,140') + ',' + (0.08 + r() * 0.12).toFixed(3) + ')';
    ctx.fillRect(r() * 512, r() * 320, 2, 2);
  }
  ctx.fillStyle = '#8a5a3a';
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillRect(0, 310, 512, 10);
  ctx.fillRect(0, 0, 10, 320);
  ctx.fillRect(502, 0, 10, 320);
  const sheets: Array<[number, number, number, number, string]> = [
    [28, 30, 150, 200, '#fbfaf4'],
    [196, 26, 130, 96, '#fff7d6'],
    [196, 134, 130, 96, '#e8f4ff'],
    [344, 30, 140, 120, '#fde8e8'],
    [344, 162, 140, 68, '#fbfaf4'],
    [28, 240, 150, 58, '#eaf7e6'],
  ];
  for (const s of sheets) {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(s[0] + 3, s[1] + 4, s[2], s[3]);
    ctx.fillStyle = s[4];
    ctx.fillRect(s[0], s[1], s[2], s[3]);
    ctx.fillStyle = 'rgba(60, 70, 90, 0.55)';
    for (let y = s[1] + 34; y < s[1] + s[3] - 10; y += 13) ctx.fillRect(s[0] + 10, y, s[2] - 20 - r() * 30, 3);
    ctx.fillStyle = '#c23a2e';
    ctx.beginPath();
    ctx.arc(s[0] + s[2] / 2, s[1] + 7, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#3a3a3a';
  ctx.textAlign = 'center';
  ctx.font = 'bold 22px ' + FONT;
  ctx.fillText('通  知', 103, 66);
  ctx.fillText('值周表', 261, 56);
  ctx.fillText('光荣榜', 414, 60);
  return clamp(c);
}

/** 门牌 / 桌牌：深色底 + 描边 + 白字。 */
export function signTexture(text: string, bg = '#1f4d3d', fg = '#f7f1dc'): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 160);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 5;
  ctx.strokeRect(12, 12, 488, 136);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 72px ' + FONT;
  ctx.fillText(text, 256, 84);
  return clamp(c);
}

/** 办公室挂历：红头 + 大日期 + 记事横线。 */
export function calendarTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 360);
  ctx.fillStyle = '#fbfaf4';
  ctx.fillRect(0, 0, 256, 360);
  ctx.fillStyle = '#c23a2e';
  ctx.fillRect(0, 0, 256, 78);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 30px ' + FONT;
  ctx.fillText('12 月', 128, 40);
  ctx.fillStyle = '#2b2b2b';
  ctx.font = 'bold 120px "Times New Roman", serif';
  ctx.fillText('11', 128, 170);
  ctx.font = '20px ' + FONT;
  ctx.fillStyle = '#6b6b6b';
  ctx.fillText('星期五 · 宜认真听讲', 128, 250);
  ctx.strokeStyle = '#c9c4b8';
  ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(16, 276 + i * 13);
    ctx.lineTo(240, 276 + i * 13);
    ctx.stroke();
  }
  return clamp(c);
}

/** 办公桌上的笔记本屏幕：成绩表。 */
export function laptopScreenTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 160);
  const r = rnd(9);
  ctx.fillStyle = '#eef3f8';
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = '#3f76b5';
  ctx.fillRect(0, 0, 256, 22);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 13px ' + FONT;
  ctx.textBaseline = 'middle';
  ctx.fillText('高二（3）班  成绩表', 8, 12);
  ctx.strokeStyle = '#c7d2de';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 7; i++) {
    ctx.beginPath();
    ctx.moveTo(8, 30 + i * 17);
    ctx.lineTo(248, 30 + i * 17);
    ctx.stroke();
  }
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(8 + i * 60, 30);
    ctx.lineTo(8 + i * 60, 149);
    ctx.stroke();
  }
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 4; col++) {
      ctx.fillStyle = r() < 0.2 ? '#d9452f' : '#4a5a6b';
      ctx.fillRect(14 + col * 60, 37 + row * 17, 22 + r() * 22, 5);
    }
  }
  return clamp(c);
}

/** 广播喇叭网罩。 */
export function speakerGrilleTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 96);
  ctx.fillStyle = '#2f3338';
  ctx.fillRect(0, 0, 128, 96);
  ctx.fillStyle = '#111418';
  for (let y = 6; y < 92; y += 8) {
    for (let x = 6; x < 124; x += 8) {
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return clamp(c);
}

/** 散落的文件纸：红标题 + 文字行。 */
export function paperTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 180);
  const r = rnd(17);
  ctx.fillStyle = '#fbfaf4';
  ctx.fillRect(0, 0, 128, 180);
  ctx.fillStyle = '#c23a2e';
  ctx.fillRect(12, 8, 46, 5);
  ctx.fillStyle = 'rgba(70, 80, 100, 0.6)';
  for (let y = 24; y < 172; y += 11) ctx.fillRect(12, y, 70 + r() * 34, 3);
  return clamp(c);
}

/** 灯盘在天花板上的光晕：中心亮、边缘淡出（加色贴花用，贴到长条形面上自然成椭圆）。 */
export function lampGlowTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255, 250, 238, 1)');
  g.addColorStop(0.3, 'rgba(255, 250, 238, 0.42)');
  g.addColorStop(1, 'rgba(255, 250, 238, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return clamp(c);
}

/** 光柱里的浮尘：软边小亮点（Points 贴图）。 */
export function dustTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(32, 32);
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.4, 'rgba(255, 255, 255, 0.5)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return clamp(c);
}

/** 办公室地毯：深蓝灰底 + 织纹 + 米色回纹边 + 中央菱形。 */
export function rugTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 384);
  const r = rnd(63);
  ctx.fillStyle = '#3f5568';
  ctx.fillRect(0, 0, 512, 384);
  for (let i = 0; i < 9000; i++) {
    const v = r() < 0.5 ? 255 : 0;
    ctx.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.02 + r() * 0.03).toFixed(3) + ')';
    ctx.fillRect(r() * 512, r() * 384, 2, 1);
  }
  ctx.strokeStyle = '#2c3d4d';
  ctx.lineWidth = 26;
  ctx.strokeRect(13, 13, 486, 358);
  ctx.strokeStyle = '#d9c9a3';
  ctx.lineWidth = 5;
  ctx.strokeRect(34, 34, 444, 316);
  ctx.strokeStyle = 'rgba(217, 201, 163, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(46, 46, 420, 292);
  ctx.strokeStyle = 'rgba(217, 201, 163, 0.28)';
  ctx.lineWidth = 3;
  for (const s of [1, 0.62]) {
    ctx.beginPath();
    ctx.moveTo(256, 192 - 110 * s);
    ctx.lineTo(256 + 170 * s, 192);
    ctx.lineTo(256, 192 + 110 * s);
    ctx.lineTo(256 - 170 * s, 192);
    ctx.closePath();
    ctx.stroke();
  }
  return clamp(c);
}

/** 流动红旗：红色三角旗 + 黄边 + 竖排黄字 + 下沿黄穗。透明底，交给 alphaTest 裁形。 */
export function pennantTexture(text = '流动红旗'): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 384);
  ctx.clearRect(0, 0, 256, 384);
  ctx.beginPath();
  ctx.moveTo(16, 44);
  ctx.lineTo(240, 44);
  ctx.lineTo(240, 250);
  ctx.lineTo(128, 356);
  ctx.lineTo(16, 250);
  ctx.closePath();
  ctx.fillStyle = '#c8281e';
  ctx.fill();
  ctx.strokeStyle = '#f0c64a';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillStyle = '#a81f18';
  ctx.fillRect(8, 20, 240, 26);
  ctx.fillStyle = '#f6d55c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 54px ' + FONT;
  Array.from(text).forEach((ch, i) => ctx.fillText(ch, 128, 96 + i * 60));
  ctx.strokeStyle = '#f0c64a';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const x = 16 + t * 224;
    const y = t < 0.5 ? 250 + t * 212 : 356 - (t - 0.5) * 212;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + 18);
    ctx.stroke();
  }
  return clamp(c);
}
