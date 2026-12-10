import * as THREE from 'three';
import { CCTV } from '../data/teachers';
import { buildClassroom } from './ClassroomBuilder';
import { buildOffice, type OfficeView } from './OfficeBuilder';
import { buildDesks } from './DeskInstancer';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type {
  ColliderBox,
  DeskDef,
  DoorEntity,
  ProjectileEntity,
  ProjectileType,
  RadarPing,
  SmokeZone,
  Vec3,
} from '../types/game';
import {
  createStudentParts,
  updateStudentParts,
  type StudentParts,
  type StudentView,
} from './characters';
import { createProjectileKit, createSmokePuffs, type ProjectileKit, type SmokePuffs } from './effects';
import { createPostFx, type PostFx } from './postfx';

export type { StudentView };

export interface SceneView {
  eye: Vec3;
  yaw: number;
  pitch: number;
  teacher: {
    position: Vec3;
    rotationY: number;
    isWritingBoard: boolean;
    /** 玩家老师第一人称不画自己的身体 */
    visible: boolean;
  };
  students: readonly StudentView[];
  /** 老师模式统一学生配色，不能靠模型颜色直接看穿捣蛋学生身份 */
  disguisePranksters: boolean;
  projectiles: readonly ProjectileEntity[];
  smokes: readonly SmokeZone[];
  /** 办公室两扇门的开合状态（驱动门扇角度） */
  doors: readonly DoorEntity[];
  /** 声源雷达捕捉到的声波（画成地面扩散圆环） */
  radarPings: readonly RadarPing[];
  /** 引擎时间（秒），用来算圆环年龄 */
  time: number;
}

export interface CctvFeedView {
  position: Vec3;
  yaw: number;
  pitch: number;
}

const PROJECTILE_POOL = 24;
const SMOKE_POOL = 6;
/** 隐身幽灵实例上限（隐身喷雾每局每人 1 次，同时生效的人不会多） */
const GHOST_POOL = 8;
/** 雷达圆环池 */
const RING_POOL = 8;
/** 学生实例上限：36 个座位 */
const STUDENT_POOL = 40;

/** 抛射物统一缩放（几何本身是单位尺寸，前进方向 +Y）。颜色与形状在 effects.ts 的 kit 里。 */
const PROJECTILE_SCALE: Record<ProjectileType, number> = {
  chalk: 0.03,
  eraser: 0.055,
  paper_plane: 0.09,
  smoke_grenade: 0.06,
  flashbang: 0.06,
  sleep_dart: 0.05,
  note: 0.06,
};

/** 触屏布局下 CCTV 小窗的逻辑宽度与距顶偏移（与 HudOverlay 的边框一致） */
const CCTV_COMPACT = { width: 176, top: 60 };

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const vDir = new THREE.Vector3();

export class SceneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  private readonly teacherGroup = new THREE.Group();
  private readonly teacherArm: THREE.Mesh;
  private readonly studentParts: StudentParts;
  private readonly ghostParts: StudentParts;
  private readonly office: OfficeView;
  private readonly radarRings: THREE.Mesh[] = [];
  private readonly projectileMeshes: THREE.Mesh[] = [];
  private readonly projectileKit: ProjectileKit;
  private readonly smokePuffs: SmokePuffs;
  private readonly postFx: PostFx;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly cctvCamera = new THREE.PerspectiveCamera(CCTV.verticalFovDeg, CCTV.width / CCTV.height, 0.06, 60);
  private readonly cctvTarget = new THREE.WebGLRenderTarget(CCTV.width, CCTV.height, {
    depthBuffer: true,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  private readonly cctvBlitScene = new THREE.Scene();
  private readonly cctvBlitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  private readonly cctvBlitMaterial = new THREE.MeshBasicMaterial({
    map: this.cctvTarget.texture,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly cctvSize = new THREE.Vector2();
  private readonly cctvViewport = new THREE.Vector4();
  private readonly cctvScissor = new THREE.Vector4();
  private cctvLastMs = -Infinity;
  private cctvSwitchMs = -Infinity;
  private cctvFeedIndex = 0;
  private cctvCompact = false;
  private readonly solidStudents: StudentView[] = [];
  private readonly ghostStudents: StudentView[] = [];

  constructor(canvas: HTMLCanvasElement, colliders: readonly ColliderBox[], desks: readonly DeskDef[]) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    // three 0.187 已移除 PCFSoftShadowMap（会告警并静默降级），直接用 PCFShadowMap。
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.scene.background = new THREE.Color(0x9cc4e4);

    // near = 0.06：贴墙/趴桌时避免近裁剪面穿入模型
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.06, 60);
    this.camera.rotation.order = 'YXZ';

    // CCTV 先渲染到固定分辨率纹理，再每帧贴到主画布；否则主画面的 autoClear 会抹掉 8Hz 小窗。
    this.cctvCamera.rotation.order = 'YXZ';
    this.cctvTarget.texture.colorSpace = THREE.SRGBColorSpace;
    this.cctvBlitCamera.position.z = 1;
    const cctvQuadGeo = new THREE.PlaneGeometry(2, 2);
    this.cctvBlitScene.add(new THREE.Mesh(cctvQuadGeo, this.cctvBlitMaterial));
    this.disposables.push(this.cctvTarget, cctvQuadGeo, this.cctvBlitMaterial);

    // 天空 / 地面半球光：室内漫反射的底色。
    this.scene.add(new THREE.HemisphereLight(0xfff6e8, 0x9a8f80, 1.0));
    // 太阳从外墙窗户方向斜射进来：桌椅和人会在地板上投下软阴影。
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.5);
    sun.position.set(15, 12, 5.5);
    sun.target.position.set(5, 0, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -9;
    sun.shadow.camera.right = 9;
    sun.shadow.camera.top = 9;
    sun.shadow.camera.bottom = -9;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 40;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    // 改过 left/right/top/bottom/near/far 之后必须重建投影矩阵，否则阴影范围仍是默认 ±5。
    sun.shadow.camera.updateProjectionMatrix();
    this.scene.add(sun, sun.target);
    // 天花板灯的补光：让背光面不至于死黑。
    const fill = new THREE.PointLight(0xfff3e0, 8, 18, 1.8);
    fill.position.set(5.1, 2.7, 6);
    this.scene.add(fill);
    // 黑板灯：前墙背对太阳，没有这盏灯黑板和讲台会一直发暗。
    const boardLight = new THREE.PointLight(0xfff6e6, 12, 9, 1.6);
    boardLight.position.set(5.1, 2.55, 1.3);
    this.scene.add(boardLight);

    this.disposables.push({ dispose: buildClassroom(this.scene, colliders) });
    this.disposables.push({ dispose: buildDesks(this.scene, desks) });

    this.teacherArm = this.buildTeacher();
    this.scene.add(this.teacherGroup);

    // 学生：6 个 InstancedMesh（躯干 / 头 / 头发 / 手臂 / 腿 / 鞋）画完整个教室的人
    this.studentParts = createStudentParts(this.scene, STUDENT_POOL);
    this.disposables.push(this.studentParts);
    // 隐身中的学生单独一组半透明实例（同一个 InstancedMesh 没法逐实例改透明度）
    this.ghostParts = createStudentParts(this.scene, GHOST_POOL, 0.35);
    this.disposables.push(this.ghostParts);

    // 办公室：房间内部 + 两扇门扇
    this.office = buildOffice(this.scene);
    this.disposables.push(this.office);

    // 声源雷达圆环：贴地扩散的红色圆环
    const ringGeo = new THREE.RingGeometry(0.9, 1, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.disposables.push(ringGeo);
    for (let i = 0; i < RING_POOL; i++) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xff4d4d,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.visible = false;
      ring.renderOrder = 4;
      this.disposables.push(ringMat);
      this.radarRings.push(ring);
      this.scene.add(ring);
    }

    // 抛射物：每种道具一个专属几何 + 材质，池子里的网格按帧换 geometry / material。
    this.projectileKit = createProjectileKit();
    this.disposables.push(this.projectileKit);
    for (let i = 0; i < PROJECTILE_POOL; i++) {
      const m = new THREE.Mesh(this.projectileKit.geometries.chalk, this.projectileKit.materials.chalk);
      m.visible = false;
      m.castShadow = true;
      this.projectileMeshes.push(m);
      this.scene.add(m);
    }

    // 烟雾：软边烟团簇（旧的单个半透明白球硬边、糊满整屏，已废弃）。
    this.smokePuffs = createSmokePuffs(this.scene, SMOKE_POOL);
    this.disposables.push(this.smokePuffs);

    // 后处理：泛光 + 暗角 + 暖色校色，ACES 与 sRGB 交给 OutputPass。
    this.postFx = createPostFx(this.renderer, this.scene, this.camera);
    this.disposables.push(this.postFx);
  }

  /**
   * 程序化老师：西装 + 衬衫领口 + 头 / 头发 / 眼镜 / 鼻子 + 双臂 + 腿鞋。
   * **正面朝 -z**，与引擎的朝向约定一致（forward = (-sin yaw, -cos yaw)）；
   * 鼻子与眼镜是给玩家判断「背身 / 回头」用的朝向标记，**不能删**。
   */
  private buildTeacher(): THREE.Mesh {
    const suit = new THREE.MeshStandardMaterial({ color: 0x33415c, roughness: 0.75 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xe8c39e, roughness: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.7 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x241c18, roughness: 0.85 });
    this.disposables.push(suit, shirt, skin, dark, hairMat);

    const add = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.disposables.push(geo);
      this.teacherGroup.add(mesh);
      return mesh;
    };

    for (const sx of [-0.1, 0.1]) {
      add(new RoundedBoxGeometry(0.16, 0.82, 0.18, 2, 0.05), dark, sx, 0.41, 0);
      add(new RoundedBoxGeometry(0.16, 0.08, 0.26, 2, 0.03), dark, sx, 0.04, -0.03);
    }
    add(new RoundedBoxGeometry(0.46, 0.62, 0.26, 3, 0.07), suit, 0, 1.13, 0);
    add(new THREE.BoxGeometry(0.14, 0.3, 0.02), shirt, 0, 1.26, -0.135);
    add(new THREE.SphereGeometry(0.17, 20, 16), skin, 0, 1.6, 0);
    add(new THREE.SphereGeometry(0.178, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat, 0, 1.61, 0.012);
    add(new THREE.BoxGeometry(0.26, 0.05, 0.02), dark, 0, 1.63, -0.165);
    add(new THREE.BoxGeometry(0.06, 0.06, 0.09), skin, 0, 1.58, -0.19);
    add(new RoundedBoxGeometry(0.11, 0.52, 0.11, 2, 0.04), suit, -0.29, 1.16, 0);
    return add(new RoundedBoxGeometry(0.11, 0.52, 0.11, 2, 0.04), suit, 0.29, 1.2, -0.02);
  }

  setSize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    const aspect = width / Math.max(height, 1);
    this.camera.aspect = aspect;
    // 竖屏/窄屏下固定 70° 纵向 FOV 会把横向视野压到约 39°（以椅背看世界）；
    // 按目标横向 80° 反推纵向 FOV，上限 100° 防广角畸变（D54）。
    if (aspect < 1) {
      const targetHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(40)) / aspect);
      this.camera.fov = THREE.MathUtils.radToDeg(Math.min(targetHalf * 2, THREE.MathUtils.degToRad(100)));
    } else {
      this.camera.fov = 70;
    }
    this.camera.updateProjectionMatrix();
    this.postFx.setSize(width, height);
  }

  /** 移动渲染策略（D54）：压 DPR 上限（按逻辑像素算的回退尺寸会变小）并可关泛光。 */
  setQuality(dprCap: number, bloomEnabled: boolean): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    this.postFx.setBloomEnabled(bloomEnabled);
  }

  /** 触屏布局：CCTV 小窗缩小并移到右上（D54）。 */
  setCctvCompact(compact: boolean): void {
    this.cctvCompact = compact;
  }

  private renderCctv(feeds: readonly CctvFeedView[], nowMs: number): void {
    if (feeds.length === 0) return;
    // 探头轮巡周期（3.5s）与 8Hz 画面刷新解耦，避免每秒切换 8 次频闪
    if (this.cctvSwitchMs === -Infinity) {
      this.cctvSwitchMs = nowMs;
    } else if (feeds.length > 1 && nowMs - this.cctvSwitchMs >= 3500) {
      this.cctvSwitchMs = nowMs;
      this.cctvFeedIndex = (this.cctvFeedIndex + 1) % feeds.length;
    }
    if (nowMs - this.cctvLastMs >= 1000 / CCTV.fps) {
      this.cctvLastMs = nowMs;
      const feed = feeds[this.cctvFeedIndex % feeds.length];
      this.cctvCamera.position.set(feed.position.x, feed.position.y, feed.position.z);
      this.cctvCamera.rotation.set(feed.pitch, feed.yaw, 0);
      this.renderer.setRenderTarget(this.cctvTarget);
      const teacherVisible = this.teacherGroup.visible;
      // 第一人称主画面隐藏玩家老师身体，但监控里应能看到讲台上的老师。
      this.teacherGroup.visible = true;
      this.renderer.render(this.scene, this.cctvCamera);
      this.teacherGroup.visible = teacherVisible;
      this.renderer.setRenderTarget(null);
    }
    this.blitCctv();
  }

  /** 把 8Hz 更新的纹理每个主帧贴到右下角，避免闪烁。 */
  private blitCctv(): void {
    const size = this.renderer.getSize(this.cctvSize);
    // 触屏布局：小窗缩到 176×99 并挪到右上（暂停键下方），避开右下按键簇（D54）。
    // HudOverlay 的红色边框用同一组数字（距顶 60 / 距右 12），两边必须一起改。
    const width = Math.min(this.cctvCompact ? CCTV_COMPACT.width : CCTV.width, Math.max(1, size.x - 24));
    const height = width * (CCTV.height / CCTV.width);
    const x = Math.max(12, size.x - width - 12);
    const y = this.cctvCompact ? Math.max(12, size.y - CCTV_COMPACT.top - height) : 12;
    const viewport = this.renderer.getViewport(this.cctvViewport);
    const scissor = this.renderer.getScissor(this.cctvScissor);
    const scissorTest = this.renderer.getScissorTest();

    this.renderer.setScissorTest(true);
    this.renderer.setViewport(x, y, width, height);
    this.renderer.setScissor(x, y, width, height);
    this.renderer.render(this.cctvBlitScene, this.cctvBlitCamera);

    this.renderer.setViewport(viewport);
    this.renderer.setScissor(scissor);
    this.renderer.setScissorTest(scissorTest);
  }

  render(view: SceneView, cctvFeeds: readonly CctvFeedView[] = [], nowMs = performance.now()): void {
    this.camera.position.set(view.eye.x, view.eye.y, view.eye.z);
    this.camera.rotation.set(view.pitch, view.yaw, 0);

    const t = view.teacher;
    this.teacherGroup.visible = t.visible;
    this.teacherGroup.position.set(t.position.x, t.position.y, t.position.z);
    this.teacherGroup.rotation.y = t.rotationY;
    // 写板书时抬手
    this.teacherArm.rotation.x = t.isWritingBoard ? -2.1 : 0;
    this.teacherArm.position.y = t.isWritingBoard ? 1.42 : 1.2;

    // 隐身的进幽灵组，其余照常（复用缓冲区避免每帧两次 filter 分配）
    this.solidStudents.length = 0;
    this.ghostStudents.length = 0;
    for (let i = 0; i < view.students.length; i++) {
      const st = view.students[i];
      if (st.invisible) this.ghostStudents.push(st);
      else this.solidStudents.push(st);
    }
    updateStudentParts(this.studentParts, this.solidStudents, view.disguisePranksters, STUDENT_POOL);
    updateStudentParts(this.ghostParts, this.ghostStudents, view.disguisePranksters, GHOST_POOL);

    this.office.update(view.doors);

    for (let i = 0; i < this.radarRings.length; i++) {
      const ring = this.radarRings[i];
      const ping = view.radarPings[i];
      if (!ping) {
        ring.visible = false;
        continue;
      }
      const age = Math.max(0, view.time - ping.time);
      const grow = Math.min(1, age / 0.5);
      ring.position.set(ping.position.x, ping.position.y + 0.03, ping.position.z);
      ring.scale.setScalar(Math.max(0.05, ping.radius * grow));
      (ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.75 * (1 - age / 1.2));
      ring.visible = true;
    }

    for (let i = 0; i < this.projectileMeshes.length; i++) {
      const mesh = this.projectileMeshes[i];
      const p = view.projectiles[i];
      if (p && p.active) {
        mesh.geometry = this.projectileKit.geometries[p.type];
        mesh.material = this.projectileKit.materials[p.type];
        mesh.scale.setScalar(PROJECTILE_SCALE[p.type]);
        mesh.position.set(p.position.x, p.position.y, p.position.z);
        // 所有抛射物几何的前进方向都是 +Y，对齐速度方向
        vDir.set(p.velocity.x, p.velocity.y, p.velocity.z);
        if (vDir.lengthSq() > 1e-6) mesh.quaternion.setFromUnitVectors(UP_AXIS, vDir.normalize());
        mesh.visible = true;
      } else {
        mesh.visible = false;
      }
    }

    this.smokePuffs.update(view.smokes, nowMs / 1000);

    this.postFx.render(this.scene, this.camera);
    if (cctvFeeds.length > 0) this.renderCctv(cctvFeeds, nowMs);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.renderer.dispose();
  }
}
