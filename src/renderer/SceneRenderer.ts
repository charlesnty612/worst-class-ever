import * as THREE from 'three';
import { buildClassroom } from './ClassroomBuilder';
import { buildDesks } from './DeskInstancer';
import type { PlayerBody } from '../core/GameEngine';
import type { ColliderBox, DeskDef } from '../types/game';

export class SceneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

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
  }

  setSize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(height, 1);
    this.camera.updateProjectionMatrix();
  }

  render(player: PlayerBody, eyeHeight: number): void {
    this.camera.position.set(player.position.x, player.position.y + eyeHeight, player.position.z);
    this.camera.rotation.set(player.pitch, player.yaw, 0);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.renderer.dispose();
  }
}
