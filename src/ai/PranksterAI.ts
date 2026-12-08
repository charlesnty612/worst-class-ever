import { HEIGHTS } from '../data/maps';
import { ITEM_SLOTS } from '../data/items';
import { PRANKSTER_AI, type TeacherDifficulty } from '../data/teachers';
import { isPointVisible } from '../core/Physics3D';
import { buildVisibilityTarget } from '../core/Visibility';
import { isBoardWriting, isEscapeWindowOpen, type StudentIntent } from '../core/DetentionSystem';
import type { ItemSystem } from '../core/ItemSystem';
import type { World } from '../core/World';
import type { StudentEntity, Vec3 } from '../types/game';

type Mode = 'seat' | 'flee' | 'rescue' | 'decoy';

/**
 * AI 捣蛋队友（方案 §4.2）。
 *
 * 1. **视线反侦察**：实时用射线实测自己是否被老师看见（与老师感知同一套几何，不读老师内部状态）。
 *    被直视立即停手；只有老师写板书 / 走进盲区 / 被书堆遮挡超过 1s 才下手。
 * 2. **协同逃生与互救**：被锁定时趴下钻桌底；队友罚站后，远的扔纸飞机引开老师，近的摸到讲台旁拍肩。
 * 3. **逃生道具**：被追捕且老师贴近时朝老师扔烟雾弹 / 闪光弹（方案 §4.2「扔烟雾弹绕后门」）。
 *
 * 公平性：只读老师**位置 / 朝向 / 是否在写板书 / targetId** 这些玩家肉眼也能看到的东西，
 * 以及自身采样点几何与自身暴露度（HUD 上玩家也看得到）。
 * 随机数走独立随机流，绝不消耗老师的 RNG。
 */
export class PranksterAI {
  private mode: Mode = 'seat';
  private safeSeconds = 0;
  private path: Vec3[] = [];
  private pathIdx = 0;
  private pathGoal = '';
  private stuckTimer = 0;
  private stuckContext = '';
  private lastPos: Vec3;
  private decoyCooldown = 0;
  private itemCooldown = 0;
  /** 烟雾弹「丢脚下」的冷却 */
  private blindCooldown = 0;
  /** 烟雾弹已扔出、还没落地的那一小段时间（落地前探头仍看得见） */
  private smokePending = 0;
  private pranking = false;
  private reacting = false;
  private prankHold = 0;
  private mistakeTimer = 0;
  private restTimer = 0;
  private wasDoing = false;
  /** 上一 tick 是否已到达当前目标；已到达就不算卡死 */
  private arrived = true;

  /**
   * 卡死次数：连续 2s 位移 < 0.05m 且**仍在尝试移动**（flee / rescue 且未到位）。
   * 无头仿真的回归门统计这个数字（方案 Slice 2 DoD）。
   */
  stuckCount = 0;
  /** 卡死现场（诊断用，最多留 20 条） */
  stuckLog: string[] = [];
  /** 当前模式（无头仿真计时探针用） */
  get currentMode(): Mode {
    return this.mode;
  }
  /** 已在座位上待了多久（角色承诺的滞回计时） */
  private seatTimer = 0;

  /** 供引擎读取的姿态切换请求（边沿）。 */
  wantStand = false;
  wantCrawl = false;
  wantSit = false;

  constructor(
    private readonly world: World,
    private readonly me: StudentEntity,
    private readonly cfg: TeacherDifficulty,
    private readonly rng: () => number,
    private readonly items: ItemSystem,
  ) {
    this.lastPos = { ...me.position };
  }

  /** 老师眼位（玩家也看得见）。 */
  private eye(): Vec3 {
    const t = this.world.teacher;
    return { x: t.position.x, y: t.position.y + HEIGHTS.teacherEyeGround, z: t.position.z };
  }

  private inCone(p: Vec3): boolean {
    const t = this.world.teacher;
    const dx = p.x - t.position.x;
    const dz = p.z - t.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-3) return true;
    const fx = -Math.sin(t.rotationY);
    const fz = -Math.cos(t.rotationY);
    return (dx * fx + dz * fz) / d >= Math.cos((this.cfg.fovDeg * Math.PI) / 360);
  }

  /** 老师此刻能否看见我的**作案部位**（手 / 头）。与 TeacherAI.perceive 同一套几何。 */
  private isSeenDoing(): boolean {
    if (this.world.match.playerRole === 'teacher' && this.world.teacher.blindTimer > 0) return false;
    // 隐身喷雾生效中：老师看不见我（与 Visibility.suspicionRate 同一判定）
    if (this.me.invisibleTimer > 0) return false;
    const hypo =
      this.world.match.playerRole === 'teacher'
        ? {
            ...this.me,
            handRaised: this.me.posture === 'seated',
            headLowered: this.me.posture === 'crawling',
          }
        : this.me;
    const target = buildVisibilityTarget(hypo);
    const eye = this.eye();
    const part = target.samples.find((x) => x.part === 'hand') ?? target.samples[0];
    if (!part) return false;
    if (!this.inCone(part.point)) return false;
    return isPointVisible(eye, part.point, this.cfg.visionRange, this.world.colliders, this.world.smokes);
  }

  private teacherDist(): number {
    const t = this.world.teacher;
    return Math.hypot(this.me.position.x - t.position.x, this.me.position.z - t.position.z);
  }

  /** 沿路径走一步；返回是否已到终点。 */
  private moveTo(goal: Vec3, speed: number, dt: number): boolean {
    const me = this.me;
    const key = goal.x.toFixed(2) + ',' + goal.z.toFixed(2);
    const layer = me.posture === 'crawling' ? 'crawling' : 'standing';
    const teacherMode = this.world.match.playerRole === 'teacher';
    const needsPath =
      key !== this.pathGoal ||
      this.path.length === 0 ||
      (!teacherMode && this.pathIdx >= this.path.length);
    if (needsPath) {
      const p = this.world.nav.findPath(me.position, goal, layer);
      if (teacherMode) {
        this.path = p ? [...p] : [];
        // A* 终点是最近网格中心，不是 goal 本身。把可走的精确终点接上，
        // 消除走完网格路径后每 tick 重算同一条路径的原地抖动隐患。
        if (p && p.length > 0 && this.world.nav.isPointWalkable(goal.x, goal.z, layer)) {
          const last = p[p.length - 1];
          if (this.world.nav.lineWalkable(last, goal, layer)) this.path.push({ ...goal });
        }
      } else {
        // 学生模式保留 Slice 2 的逐 tick 行为，避免扰动既有标定随机流。
        this.path = p ?? [{ x: goal.x, y: 0, z: goal.z }];
      }
      this.pathIdx = this.path.length > 1 ? 1 : 0;
      this.pathGoal = key;
    }
    let budget = speed * dt;
    while (budget > 1e-6 && this.pathIdx < this.path.length) {
      const wp = this.path[this.pathIdx];
      const dx = wp.x - me.position.x;
      const dz = wp.z - me.position.z;
      const d = Math.hypot(dx, dz);
      if (d <= budget) {
        me.position.x = wp.x;
        me.position.z = wp.z;
        budget -= d;
        this.pathIdx++;
      } else {
        me.position.x += (dx / d) * budget;
        me.position.z += (dz / d) * budget;
        me.rotationY = Math.atan2(-dx, -dz);
        budget = 0;
      }
    }
    return Math.hypot(goal.x - me.position.x, goal.z - me.position.z) < 0.25;
  }

  /** 离老师最远的课桌底（躲藏点）。 */
  private hideSpot(): Vec3 {
    const t = this.world.teacher;
    let best: Vec3 = { ...this.me.position };
    let bestScore = -Infinity;
    for (const seat of this.world.seats) {
      const p = seat.position;
      if (this.world.match.playerRole === 'teacher') {
        const hypo: StudentEntity = { ...this.me, position: { ...p }, posture: 'crawling' };
        // 逃跑也不能躲进持续被探头覆盖的桌底，否则怀疑度永远降不到 30 以下。
        if (this.world.cctvWouldFlag(hypo)) continue;
      }
      const d = Math.hypot(p.x - t.position.x, p.z - t.position.z);
      const mine = Math.hypot(p.x - this.me.position.x, p.z - this.me.position.z);
      // 越远越好，但别为了躲而横穿整个教室
      const score = d - mine * 0.35;
      if (score > bestScore) {
        bestScore = score;
        best = { x: p.x, y: 0, z: p.z };
      }
    }
    return best;
  }

  /** 队友罚站时的分工：远的扔纸飞机，近的去拍肩。 */
  private assignRole(): Mode {
    const detained = this.world.pranksters.filter((s) => s.posture === 'detention');
    if (detained.length === 0) return 'seat';
    const target = detained[0];
    const mine = Math.hypot(this.me.position.x - target.position.x, this.me.position.z - target.position.z);
    let closerTeammate = false;
    for (const o of this.world.pranksters) {
      if (o.id === this.me.id) continue;
      if (o.posture === 'detention' || o.posture === 'escort' || o.posture === 'expelled') continue;
      const d = Math.hypot(o.position.x - target.position.x, o.position.z - target.position.z);
      if (d < mine) closerTeammate = true;
    }
    if (!closerTeammate) return 'rescue';
    // 有更近的队友去救：自己扔纸飞机引开老师；没飞机或冷却中就老实坐着，别两个人同时去送
    if ((this.me.inventory.paper_plane ?? 0) > 0 && this.decoyCooldown <= 0) return 'decoy';
    return 'seat';
  }

  /** 烟雾弹丢在脚下遮监控；最后一颗始终留给逃生，不能为作案消耗光库存。 */
  private tryBlindCameras(): boolean {
    if (this.blindCooldown > 0) return false;
    const slot = ITEM_SLOTS.indexOf('smoke_grenade');
    if (slot < 0) return false;
    if ((this.me.inventory.smoke_grenade ?? 0) <= 1) return false;
    if (!this.items.use(this.me, slot, { atFeet: true })) return false;
    this.blindCooldown = PRANKSTER_AI.cameraSmokeCooldownSec;
    this.smokePending = 0.8;
    return true;
  }

  /**
   * 逃生道具（v1.0 起五件）。触发条件刻意保守（D43）：
   * - 隐身喷雾：老师贴到 3m 内且自己还没隐身；
   * - 麻醉针：被老师锁定且 2.5m 内；
   * - 烟雾弹 / 闪光弹：沿用 Slice 2 的规则。
   * 有 8s 冷却，不会一口气烧光。
   */
  private tryEscapeItem(): boolean {
    if (this.itemCooldown > 0) return false;
    const me = this.me;
    const t = this.world.teacher;
    const d = this.teacherDist();
    if (d > 5) return false;

    // 喷雾只在**已经被老师锁定追捕**时才用（D43「保守使用」）：
    // 2026-12-09 标定实测——只要老师进 3m 就喷，会把老师模式的学生胜场从 22 推到 25/32（超 24 的上界）。
    if (t.targetId === me.id && d <= 3 && me.invisibleTimer <= 0 && (me.inventory.invisible_spray ?? 0) > 0) {
      const slot = ITEM_SLOTS.indexOf('invisible_spray');
      if (slot >= 0 && this.items.use(me, slot)) {
        this.itemCooldown = 8;
        return true;
      }
    }

    if (t.targetId === me.id && d <= 2.5 && (me.inventory.sleep_dart ?? 0) > 0) {
      const slot = ITEM_SLOTS.indexOf('sleep_dart');
      me.rotationY = Math.atan2(-(t.position.x - me.position.x), -(t.position.z - me.position.z));
      if (slot >= 0 && this.items.use(me, slot)) {
        this.itemCooldown = 8;
        return true;
      }
    }

    let slot = -1;
    if ((me.inventory.smoke_grenade ?? 0) > 0) slot = ITEM_SLOTS.indexOf('smoke_grenade');
    else if ((me.inventory.flashbang ?? 0) > 0 && d <= 3.5) slot = ITEM_SLOTS.indexOf('flashbang');
    if (slot < 0) return false;
    // 朝着老师扔，落点才能挡在两人之间
    me.rotationY = Math.atan2(-(t.position.x - me.position.x), -(t.position.z - me.position.z));
    if (!this.items.use(me, slot)) return false;
    this.itemCooldown = 8;
    return true;
  }

  update(dt: number): StudentIntent {
    const me = this.me;
    const t = this.world.teacher;
    const intent: StudentIntent = { interact: false, pretend: false };
    this.smokePending = Math.max(0, this.smokePending - dt);
    this.decoyCooldown = Math.max(0, this.decoyCooldown - dt);
    this.itemCooldown = Math.max(0, this.itemCooldown - dt);
    this.blindCooldown = Math.max(0, this.blindCooldown - dt);

    // 刚做完一票就装乖一会儿（真人不会一直吃）
    const doing = me.activeTaskId !== null;
    if (this.wasDoing && !doing) this.restTimer = PRANKSTER_AI.restAfterTaskSec;
    this.wasDoing = doing;
    this.restTimer = Math.max(0, this.restTimer - dt);

    // 卡死检测：只有同一目标下连续 2s 尝试移动且净位移 < 0.05m 才算。
    // 到位、换目标或换姿态都会重新计时，避免把「躲藏到位 → 回座位」的切换误报成卡死。
    const stuckContext = this.mode + '|' + this.pathGoal + '|' + me.posture;
    if (stuckContext !== this.stuckContext || this.arrived) {
      this.stuckContext = stuckContext;
      this.stuckTimer = 0;
      this.lastPos = { ...me.position };
    } else {
      this.stuckTimer += dt;
    }
    if (this.stuckTimer >= 2) {
      const moved = Math.hypot(me.position.x - this.lastPos.x, me.position.z - this.lastPos.z);
      // seat 模式也算：回座位途中（含从桌底爬出来）卡住同样是缺陷
      if (moved < 0.05) {
        this.stuckCount++;
        if (this.stuckLog.length < 20) {
          const next = this.path[this.pathIdx];
          this.stuckLog.push(
            this.mode + ' @' + me.position.x.toFixed(2) + ',' + me.position.z.toFixed(2) +
              ' posture=' + me.posture + ' goal=' + this.pathGoal +
              ' pathIdx=' + this.pathIdx + '/' + this.path.length +
              ' next=' + (next ? next.x.toFixed(2) + ',' + next.z.toFixed(2) : '—') +
              ' path=' + this.path.map((p) => p.x.toFixed(2) + ',' + p.z.toFixed(2)).join(' > '),
          );
        }
        this.path = [];
        this.pathGoal = '';
        this.pathIdx = 0;
      }
      this.lastPos = { ...me.position };
      this.stuckTimer = 0;
    }

    // 罚站中：趁板书窗口开溜
    if (me.posture === 'detention') {
      intent.interact = isEscapeWindowOpen(t);
      intent.pretend = !intent.interact && this.world.hasFreeTeammate(me);
      this.arrived = true;
      return intent;
    }
    if (me.posture !== 'seated' && me.posture !== 'walking' && me.posture !== 'crawling') {
      this.arrived = true;
      return intent;
    }

    // 被老师锁定 / 怀疑度过高 ⇒ 立刻趴下钻桌底
    const targeted = t.targetId === me.id;
    if (targeted || me.suspicionLevel >= 80) {
      this.mode = 'flee';
      this.safeSeconds = 0;
    } else if (this.mode === 'flee' && me.suspicionLevel < 30 && !targeted) {
      this.mode = 'seat';
    }
    if (this.mode !== 'flee') {
      // 角色承诺：已经在救人就一路救到底，只有目标失效才退出。
      // 否则「玩家走近罚站区」会让「谁更近」每 tick 翻转，AI 在自己座位和罚站区之间反复横跳
      // （无头仿真实测：stu_p3 在座位旁 2s 净位移 < 0.05m，被记为卡死）。
      if (this.mode === 'rescue' || this.mode === 'decoy') {
        const detained = this.world.pranksters.find((s) => s.posture === 'detention');
        const decoySpent =
          this.mode === 'decoy' && (this.decoyCooldown > 0 || (me.inventory.paper_plane ?? 0) <= 0);
        if (!detained || decoySpent) {
          this.mode = 'seat';
          this.seatTimer = 0;
        }
      } else {
        this.seatTimer += dt;
        if (this.seatTimer >= PRANKSTER_AI.roleHoldSec) {
          const role = this.assignRole();
          if (role !== 'seat') {
            this.mode = role;
            this.seatTimer = 0;
          }
        }
      }
    }

    if (this.mode === 'flee') {
      this.tryEscapeItem();
      if (me.posture === 'seated') {
        this.wantStand = true;
        this.arrived = false;
        return intent;
      }
      if (me.posture === 'walking') {
        this.wantCrawl = true;
        this.arrived = false;
        return intent;
      }
      this.arrived = this.moveTo(this.hideSpot(), 1.4, dt);
      return intent;
    }

    if (this.mode === 'rescue') {
      const detained = this.world.pranksters.find((s) => s.posture === 'detention');
      if (!detained) {
        this.mode = 'seat';
        this.arrived = true;
        return intent;
      }
      if (me.posture === 'seated') {
        this.wantStand = true;
        this.arrived = false;
        return intent;
      }
      if (me.posture === 'crawling') this.wantStand = true;
      const arrived = this.moveTo({ x: detained.position.x, y: 0, z: detained.position.z + 0.8 }, 2.8, dt);
      this.arrived = arrived;
      intent.interact = arrived;
      return intent;
    }

    if (this.mode === 'decoy') {
      // 往远离罚站区的方向扔纸飞机，把老师引开
      const detained = this.world.pranksters.find((s) => s.posture === 'detention');
      if (!detained || this.decoyCooldown > 0 || (me.inventory.paper_plane ?? 0) <= 0) {
        this.mode = 'seat';
        this.arrived = true;
        return intent;
      }
      me.rotationY = Math.atan2(
        -(me.position.x - detained.position.x),
        -(me.position.z - detained.position.z),
      );
      this.items.use(me, 0);
      this.decoyCooldown = PRANKSTER_AI.decoyDelaySec;
      this.mode = 'seat';
      this.arrived = true;
      return intent;
    }

    // mode === 'seat'：回座位 / 坐着找机会
    if (me.posture === 'walking' || me.posture === 'crawling') {
      const seat = this.world.seats[me.seatIndex];
      if (me.posture === 'crawling') {
        // 桌底站不起来（canStandUp 必然失败），所以必须**先匍匐爬出桌底**再起身。
        // 仿真实测：只请求起身时，逃进桌底的队友会永远趴在里面不出来（seed 3 三个队友匍匐 230s）。
        this.wantStand = true;
        this.arrived = this.moveTo(seat.standPoint, 1.4, dt);
        return intent;
      }
      const arrived = this.moveTo(seat.standPoint, 2.8, dt);
      this.arrived = arrived;
      if (arrived) this.wantSit = true;
      return intent;
    }

    // 端坐：只有安全窗口攒够 1s 才下手
    this.arrived = true;
    const seen = this.isSeenDoing();
    const boardWindow = isBoardWriting(t);
    const farEnough = this.teacherDist() > PRANKSTER_AI.nervousDist;
    // 监控探头是教室里的可见实体。先累计「老师视线之外」的准备时间；
    // 只有已经准备作案、且除此之外窗口安全时，才值得消耗一颗烟雾弹。
    let camWatched = this.smokePending <= 0 && this.world.cctvWouldFlag(me);
    const teacherWindow = boardWindow || (!seen && farEnough);
    this.safeSeconds = teacherWindow ? this.safeSeconds + dt : 0;
    // 老师走近 2.5m 内一律装乖；先清零再判断，避免贴近的这一 tick 白丢烟雾。
    if (!farEnough) this.safeSeconds = 0;
    const prepared =
      this.restTimer <= 0 &&
      this.mistakeTimer <= 0 &&
      this.safeSeconds >= PRANKSTER_AI.safeWindowSec;
    if (camWatched && prepared && this.tryBlindCameras()) {
      camWatched = false;
      // 等烟雾真正落地后再累计作案窗口，避免还在抛射途中就抬手暴露。
      this.safeSeconds = 0;
    }

    // 失手：真人也会有判断失误。触发后不管安不安全都继续作案一小段
    if (this.mistakeTimer <= 0 && this.rng() < PRANKSTER_AI.mistakePerSec * dt) {
      this.mistakeTimer =
        PRANKSTER_AI.mistakeMinSec +
        this.rng() * (PRANKSTER_AI.mistakeMaxSec - PRANKSTER_AI.mistakeMinSec);
    }
    this.mistakeTimer = Math.max(0, this.mistakeTimer - dt);

    const want =
      (this.restTimer <= 0 && !camWatched && this.safeSeconds >= PRANKSTER_AI.safeWindowSec) ||
      this.mistakeTimer > 0;

    if (want) {
      this.reacting = false;
      this.pranking = true;
      intent.interact = true;
    } else if (this.pranking) {
      // 窗口刚关闭：反应不过来，还会再作案一小段（这是 AI 被抓的主要来源）
      if (!this.reacting) {
        this.reacting = true;
        this.prankHold =
          PRANKSTER_AI.reactionMinSec +
          this.rng() * (PRANKSTER_AI.reactionMaxSec - PRANKSTER_AI.reactionMinSec);
      }
      this.prankHold -= dt;
      if (this.prankHold > 0) {
        intent.interact = true;
      } else {
        this.pranking = false;
        this.reacting = false;
        intent.interact = false;
      }
    }

    intent.pretend = !intent.interact && me.suspicionLevel >= 30;
    return intent;
  }

  /** 取走姿态切换请求。 */
  consumeWants(): { stand: boolean; crawl: boolean; sit: boolean } {
    const out = { stand: this.wantStand, crawl: this.wantCrawl, sit: this.wantSit };
    this.wantStand = false;
    this.wantCrawl = false;
    this.wantSit = false;
    return out;
  }
}
