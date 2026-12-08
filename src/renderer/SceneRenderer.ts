import * as THREE from 'three';
import { CCTV } from '../data/teachers';
import { buildClassroom } from './ClassroomBuilder';
import { buildDesks } from './DeskInstancer';
import type {
  ColliderBox,
  DeskDef,
  NpcPose,
  ProjectileEntity,
  ProjectileType,
  SmokeZone,
  StudentPosture,
  Vec3,
} from '../types/game';

/** 渲染层每帧需要的最小快照（渲染层不直接依赖 GameEngine）。 */
export interface StudentView {
  id: string;
  position: Vec3;
  rotationY: number;
  posture: StudentPosture;
  handRaised: boolean;
  headLowered: boolean;
  role: 'prankster' | 'npc';
  npcPose: NpcPose;
  /** 玩家当前控制的角色：第一人称，不画身体 */
  isActive: boolean;
}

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
}

export interface CctvFeedView {
  position: Vec3;
  yaw: number;
  pitch: number;
}

const PROJECTILE_POOL = 24;
const SMOKE_POOL = 6;
/** 学生实例上限：36 个座位 */
const STUDENT_POOL = 40;

const PROJECTILE_STYLE: Record<ProjectileType, { color: number; scale: number }> = {
  chalk: { color: 0xffffff, scale: 0.045 },
  eraser: { color: 0x4a6fa5, scale: 0.11 },
  paper_plane: { color: 0xf5f5f5, scale: 0.09 },
  smoke_grenade: { color: 0x9aa0a6, scale: 0.07 },
  flashbang: { color: 0xffe066, scale: 0.07 },
  sleep_dart: { color: 0x7ee081, scale: 0.05 },
};

/** 身体尺寸按姿态给（米）。crawling 是趴着：身体沿前进方向拉长。 */
function bodySpec(p: StudentPosture): { w: number; h: number; d: number; headY: number; headFwd: number } {
  switch (p) {
    case 'seated':
      return { w: 0.42, h: 0.95, d: 0.3, headY: 1.12, headFwd: 0 };
    case 'crawling':
      return { w: 0.44, h: 0.34, d: 0.95, headY: 0.38, headFwd: 0.5 };
    case 'expelled':
      return { w: 0, h: 0, d: 0, headY: 0, headFwd: 0 };
    default:
      return { w: 0.42, h: 1.38, d: 0.26, headY: 1.5, headFwd: 0 };
  }
}

/** NPC 表现层姿态只改头部高低（方案 §4.3：纯表现，不影响仿真）。 */
function npcHeadOffset(pose: NpcPose): number {
  switch (pose) {
    case 'writing':
      return -0.07;
    case 'looking':
      return 0.02;
    case 'chin':
      return -0.03;
    case 'stretch':
      return 0.1;
  }
}

export class SceneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  private readonly teacherGroup = new THREE.Group();
  private readonly teacherArm: THREE.Mesh;
  private readonly bodies: THREE.InstancedMesh;
  private readonly heads: THREE.InstancedMesh;
  private readonly hands: THREE.InstancedMesh;
  private readonly projectileMeshes: THREE.Mesh[] = [];
  private readonly projectileMats = new Map<ProjectileType, THREE.MeshBasicMaterial>();
  private readonly smokeMeshes: THREE.Mesh[] = [];
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly dummy = new THREE.Object3D();
  private readonly colorNpc = new THREE.Color(0x6f7f9a);
  private readonly colorPrankster = new THREE.Color(0x2f6fdf);
  private readonly colorSkin = new THREE.Color(0xe8c39e);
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
  private cctvFeedIndex = 0;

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

    // 28 名学生用 InstancedMesh：3 次 draw call 画完整个教室的人
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const headGeo = new THREE.SphereGeometry(0.5, 12, 10);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    this.disposables.push(boxGeo, headGeo, bodyMat, headMat);
    this.bodies = new THREE.InstancedMesh(boxGeo, bodyMat, STUDENT_POOL);
    this.heads = new THREE.InstancedMesh(headGeo, headMat, STUDENT_POOL);
    this.hands = new THREE.InstancedMesh(boxGeo, bodyMat, STUDENT_POOL);
    for (const m of [this.bodies, this.heads, this.hands]) {
      m.count = 0;
      m.frustumCulled = false; // 实例位置每帧都变，包围球不维护
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
    }

    const projGeo = new THREE.SphereGeometry(1, 8, 6);
    this.disposables.push(projGeo);
    for (let i = 0; i < PROJECTILE_POOL; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      this.disposables.push(mat);
      const m = new THREE.Mesh(projGeo, mat);
      m.visible = false;
      this.projectileMeshes.push(m);
      this.scene.add(m);
    }

    const smokeGeo = new THREE.SphereGeometry(1, 16, 12);
    const smokeMat = new THREE.MeshBasicMaterial({
      color: 0xd8d8d8,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.disposables.push(smokeGeo, smokeMat);
    for (let i = 0; i < SMOKE_POOL; i++) {
      const m = new THREE.Mesh(smokeGeo, smokeMat);
      m.visible = false;
      this.smokeMeshes.push(m);
      this.scene.add(m);
    }
  }

  /**
   * 程序化低模老师。**正面朝 -z**，与引擎的朝向约定一致
   * （forward = (-sin yaw, -cos yaw)），鼻子是给玩家判断「背身 / 回头」用的朝向标记。
   */
  private buildTeacher(): THREE.Mesh {
    const suit = new THREE.MeshStandardMaterial({ color: 0x3b4a6b });
    const skin = new THREE.MeshStandardMaterial({ color: 0xe8c39e });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1b1b });
    this.disposables.push(suit, skin, dark);

    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.82, 0.24), dark);
    legs.position.y = 0.41;
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.26), suit);
    torso.position.y = 1.13;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), skin);
    head.position.y = 1.6;
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.1), dark);
    nose.position.set(0, 1.58, -0.2);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.1), suit);
    arm.position.set(0.29, 1.2, -0.02);
    this.disposables.push(legs.geometry, torso.geometry, head.geometry, nose.geometry, arm.geometry);

    this.teacherGroup.add(legs, torso, head, nose, arm);
    return arm;
  }

  setSize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(height, 1);
    this.camera.updateProjectionMatrix();
  }

  private updateStudents(students: readonly StudentView[], disguisePranksters: boolean): void {
    const d = this.dummy;
    let n = 0;
    let hands = 0;
    for (const s of students) {
      if (s.isActive || s.posture === 'expelled' || n >= STUDENT_POOL) continue;
      const spec = bodySpec(s.posture);
      const fx = -Math.sin(s.rotationY);
      const fz = -Math.cos(s.rotationY);

      d.position.set(s.position.x, s.position.y + spec.h / 2, s.position.z);
      d.rotation.set(0, s.rotationY, 0);
      d.scale.set(spec.w, spec.h, spec.d);
      d.updateMatrix();
      this.bodies.setMatrixAt(n, d.matrix);
      this.bodies.setColorAt(
        n,
        !disguisePranksters && s.role === 'prankster' ? this.colorPrankster : this.colorNpc,
      );

      const headY =
        spec.headY +
        (s.role === 'npc' && s.posture === 'seated' ? npcHeadOffset(s.npcPose) : 0) -
        (s.headLowered ? 0.1 : 0);
      d.position.set(
        s.position.x + fx * spec.headFwd,
        s.position.y + headY,
        s.position.z + fz * spec.headFwd,
      );
      d.rotation.set(0, s.rotationY, 0);
      d.scale.set(0.3, 0.3, 0.3);
      d.updateMatrix();
      this.heads.setMatrixAt(n, d.matrix);
      this.heads.setColorAt(n, this.colorSkin);

      // 只有手抬到嘴边（作案中）才画手：这是玩家判断队友是否在整活的可见线索
      if (s.handRaised && hands < STUDENT_POOL) {
        d.position.set(
          s.position.x + fx * 0.26,
          s.position.y + 1.0,
          s.position.z + fz * 0.26,
        );
        d.rotation.set(0, s.rotationY, 0);
        d.scale.set(0.09, 0.09, 0.16);
        d.updateMatrix();
        this.hands.setMatrixAt(hands, d.matrix);
        this.hands.setColorAt(hands, this.colorSkin);
        hands++;
      }
      n++;
    }
    this.bodies.count = n;
    this.heads.count = n;
    this.hands.count = hands;
    this.bodies.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
    this.hands.instanceMatrix.needsUpdate = true;
    if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true;
    if (this.heads.instanceColor) this.heads.instanceColor.needsUpdate = true;
    if (this.hands.instanceColor) this.hands.instanceColor.needsUpdate = true;
  }

  private renderCctv(feeds: readonly CctvFeedView[], nowMs: number): void {
    if (nowMs - this.cctvLastMs >= 1000 / CCTV.fps) {
      this.cctvLastMs = nowMs;
      const feed = feeds[this.cctvFeedIndex++ % feeds.length];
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
    const width = Math.min(CCTV.width, Math.max(1, size.x - 24));
    const height = width * (CCTV.height / CCTV.width);
    const x = Math.max(12, size.x - width - 12);
    const y = 12;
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

    this.updateStudents(view.students, view.disguisePranksters);

    for (let i = 0; i < this.projectileMeshes.length; i++) {
      const mesh = this.projectileMeshes[i];
      const p = view.projectiles[i];
      if (p && p.active) {
        const style = PROJECTILE_STYLE[p.type];
        let mat = this.projectileMats.get(p.type);
        if (!mat) {
          mat = mesh.material as THREE.MeshBasicMaterial;
          this.projectileMats.set(p.type, mat);
        }
        (mesh.material as THREE.MeshBasicMaterial).color.setHex(style.color);
        mesh.scale.setScalar(style.scale);
        mesh.visible = true;
        mesh.position.set(p.position.x, p.position.y, p.position.z);
      } else {
        mesh.visible = false;
      }
    }

    for (let i = 0; i < this.smokeMeshes.length; i++) {
      const mesh = this.smokeMeshes[i];
      const s = view.smokes[i];
      if (s && s.remainingTime > 0) {
        mesh.visible = true;
        mesh.position.set(s.position.x, s.position.y + 1.0, s.position.z);
        mesh.scale.setScalar(s.radius);
      } else {
        mesh.visible = false;
      }
    }

    this.renderer.render(this.scene, this.camera);
    if (cctvFeeds.length > 0) this.renderCctv(cctvFeeds, nowMs);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.bodies.dispose();
    this.heads.dispose();
    this.hands.dispose();
    this.renderer.dispose();
  }
}
