import * as THREE from 'three';
import type { SkinId } from '../data/characters';
import { createStudentParts, updateStudentParts, type StudentView } from './characters';
import { createTeacherFigure } from './teacherFigure';

/**
 * 主菜单 3D 快照预览（批 3，设计 5.3；2026-12-11 目检修正：实体朝 -z 为正面，
 * 相机置于 -z 前方时 rotationY 须为 0，原 Math.PI 会拍成背身）：
 * 用与正局相同的工厂在独立小 renderer 里离屏出图，
 * 每个皮肤只生成一次并缓存 dataURL；失败一律回退文字卡（返回 null），不阻塞菜单。
 * 资源纪律：单次快照用完即 dispose 场景/几何/材质/renderer；缓存只留 dataURL 字符串，不留 GPU 资源。
 */

const W = 240;
const H = 300;

let cache: { student: Record<SkinId, string | null>; teacher: Record<SkinId, string | null> } | null = null;

function makeRenderer(): THREE.WebGLRenderer {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  return renderer;
}

function baseScene(): THREE.Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2b3444);
  scene.add(new THREE.HemisphereLight(0xfff6e8, 0x33415c, 1.1));
  const key = new THREE.DirectionalLight(0xfff1d6, 2.2);
  key.position.set(2.2, 3, -2.5);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfeaff, 0.7);
  fill.position.set(-2.5, 1.5, 2);
  scene.add(fill);
  return scene;
}

function shotStudent(skin: SkinId): string {
  const renderer = makeRenderer();
  let parts: ReturnType<typeof createStudentParts> | null = null;
  try {
    const scene = baseScene();
    parts = createStudentParts(scene, 4);
    const view: StudentView = {
      id: 'stu_p0',
      position: { x: 0, y: 0, z: 0 },
      rotationY: 0,
      posture: 'walking',
      handRaised: false,
      headLowered: false,
      role: 'prankster',
      npcPose: 'looking',
      isActive: false,
      invisible: false,
      species: skin,
    };
    updateStudentParts(parts, [view], false, 4, 0);
    const camera = new THREE.PerspectiveCamera(38, W / H, 0.05, 30);
    camera.position.set(0.55, 1.05, -2.35);
    camera.lookAt(0, 0.82, 0);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  } finally {
    parts?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

function shotTeacher(skin: SkinId): string {
  const renderer = makeRenderer();
  let fig: ReturnType<typeof createTeacherFigure> | null = null;
  try {
    const scene = baseScene();
    fig = createTeacherFigure(skin);
    scene.add(fig.group);
    fig.update({ x: 0, y: 0, z: 0 }, 0, false, 0);
    const camera = new THREE.PerspectiveCamera(38, W / H, 0.05, 30);
    camera.position.set(0.6, 1.25, -2.7);
    camera.lookAt(0, 0.95, 0);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  } finally {
    fig?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

/** 双阵营六款一次性快照；任何一款失败只让该款回 null（文字卡降级）。 */
export function getSkinPreviews(): { student: Record<SkinId, string | null>; teacher: Record<SkinId, string | null> } {
  if (cache) return cache;
  const skins: SkinId[] = ['baby', 'doubao', 'fish'];
  const student = {} as Record<SkinId, string | null>;
  const teacher = {} as Record<SkinId, string | null>;
  for (const skin of skins) {
    try { student[skin] = shotStudent(skin); } catch { student[skin] = null; }
    try { teacher[skin] = shotTeacher(skin); } catch { teacher[skin] = null; }
  }
  cache = { student, teacher };
  return cache;
}

/** 测试/排查用：清缓存以便重拍（产品路径不调用）。 */
export function __clearSkinPreviewCacheForTest(): void {
  cache = null;
}
