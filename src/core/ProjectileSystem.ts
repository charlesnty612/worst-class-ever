import { PROJECTILE_PARAMS } from '../data/items';
import { raycast } from './Physics3D';
import type { ColliderBox, ProjectileEntity, ProjectileType, Vec3 } from '../types/game';

export interface HitTarget {
  id: string;
  position: Vec3;
  radius: number;
  height: number;
}

export interface ProjectileHit {
  projectile: ProjectileEntity;
  kind: 'target' | 'world' | 'expired';
  targetId?: string;
}

export class ProjectileSystem {
  readonly active: ProjectileEntity[] = [];
  private nextId = 1;

  spawn(type: ProjectileType, ownerId: string, position: Vec3, velocity: Vec3): ProjectileEntity {
    const p: ProjectileEntity = {
      id: 'prj_' + this.nextId++,
      type,
      ownerId,
      position: { ...position },
      velocity: { ...velocity },
      travelled: 0,
      active: true,
    };
    this.active.push(p);
    return p;
  }

  /** 推进所有抛射物，返回本 tick 发生的命中/消失。 */
  update(dt: number, colliders: readonly ColliderBox[], targets: readonly HitTarget[]): ProjectileHit[] {
    const hits: ProjectileHit[] = [];
    for (const p of this.active) {
      if (!p.active) continue;
      const param = PROJECTILE_PARAMS[p.type];
      const prev = { ...p.position };
      p.velocity.y -= param.gravity * dt;
      const nx = p.position.x + p.velocity.x * dt;
      const ny = p.position.y + p.velocity.y * dt;
      const nz = p.position.z + p.velocity.z * dt;
      const dx = nx - prev.x;
      const dy = ny - prev.y;
      const dz = nz - prev.z;
      const stepLen = Math.hypot(dx, dy, dz);

      // 世界遮挡
      if (stepLen > 1e-6) {
        const dir = { x: dx / stepLen, y: dy / stepLen, z: dz / stepLen };
        const blocked = raycast(prev, dir, stepLen, colliders);
        if (blocked <= stepLen) {
          p.position.x = prev.x + dir.x * blocked;
          p.position.y = prev.y + dir.y * blocked;
          p.position.z = prev.z + dir.z * blocked;
          p.active = false;
          hits.push({ projectile: p, kind: 'world' });
          continue;
        }
      }

      p.position.x = nx;
      p.position.y = ny;
      p.position.z = nz;
      p.travelled += stepLen;

      // 只有老师的粉笔 / 黑板擦会击晕学生；学生自己扔的道具不会误伤。
      //
      // 范围伤害（黑板擦）**不在这里做逐目标判定**：按「目标半径 + hitRadius」提前引爆，
      // 落点会比真正的 AOE 中心早约 2m，结果只打得到最近的一个人（单测抓到的缺陷）。
      // 范围伤害统一由 GameEngine.onProjectileHit 在落地处按 hitRadius 结算。
      if (param.hitsStudents && !param.areaDamage) {
        for (const t of targets) {
          const ox = p.position.x - t.position.x;
          const oz = p.position.z - t.position.z;
          const r = t.radius + param.hitRadius;
          if (ox * ox + oz * oz > r * r) continue;
          if (p.position.y < t.position.y || p.position.y > t.position.y + t.height) continue;
          p.active = false;
          hits.push({ projectile: p, kind: 'target', targetId: t.id });
          break;
        }
      }

      if (p.active && (p.travelled > param.range || p.position.y < 0)) {
        p.active = false;
        hits.push({ projectile: p, kind: 'expired' });
      }
    }
    if (this.active.some((p) => !p.active)) {
      this.active.splice(0, this.active.length, ...this.active.filter((p) => p.active));
    }
    return hits;
  }

  clear(): void {
    this.active.length = 0;
  }
}
