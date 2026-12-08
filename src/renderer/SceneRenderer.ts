import * as THREE from 'three';
import { buildClassroom } from './ClassroomBuilder';
import { buildDesks } from './DeskInstancer';
import type { ColliderBox, DeskDef, ProjectileEntity, Vec3 } from '../types/game';

/** 渲染层每帧需要的最小快照（渲染层不直接依赖 GameEngine）。 */
export interface SceneView {
  eye: Vec3;
  yaw: number;
  pitch: number;
  teacher: {
    position: Vec3;
    rotationY: number;
    isWritingBoard: boolean;
  };
  projectiles: readonly ProjectileEntity[];
}

const CHALK_POOL = 24;

export class SceneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  private readonly teacherGroup = new THREE.Group();
  private readonly teacherArm: THREE.Mesh;
  private readonly chalkMeshes: THREE.Mesh[] = [];
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(canvas: HTMLCanvasElement, colliders: readonly ColliderBox[], desks: readonly DeskDef[]) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene.background = new THREE.Color(0x20242c);

    // near = 0.06：贴墙/趴桌时避免近裁剪面穿入模型
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.06, 60);
    this.camera.rotation.order = 'YXZ';

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(4, 8, 3);
    this.scene.add(sun);

    buildClassroom(this.scene, colliders);
    buildDesks(this.scene, desks);

    this.teacherArm = this.buildTeacher();
    this.scene.add(this.teacherGroup);

    const chalkGeo = new THREE.SphereGeometry(0.045, 8, 6);
    const chalkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.disposables.push(chalkGeo, chalkMat);
    for (let i = 0; i < CHALK_POOL; i++) {
      const m = new THREE.Mesh(chalkGeo, chalkMat);
      m.visible = false;
      this.chalkMeshes.push(m);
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

  render(view: SceneView): void {
    this.camera.position.set(view.eye.x, view.eye.y, view.eye.z);
    this.camera.rotation.set(view.pitch, view.yaw, 0);

    const t = view.teacher;
    this.teacherGroup.position.set(t.position.x, t.position.y, t.position.z);
    this.teacherGroup.rotation.y = t.rotationY;
    // 写板书时抬手
    this.teacherArm.rotation.x = t.isWritingBoard ? -2.1 : 0;
    this.teacherArm.position.y = t.isWritingBoard ? 1.42 : 1.2;

    for (let i = 0; i < this.chalkMeshes.length; i++) {
      const mesh = this.chalkMeshes[i];
      const p = view.projectiles[i];
      if (p && p.active) {
        mesh.visible = true;
        mesh.position.set(p.position.x, p.position.y, p.position.z);
      } else {
        mesh.visible = false;
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.renderer.dispose();
  }
}
