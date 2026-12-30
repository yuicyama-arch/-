import Phaser from 'phaser';
import { DIE_SFX, playSfx, SHOT_SFX, type PlayOptions, type SfxName } from '../audio/sfx';
import {
  BULLET,
  CAMERA,
  CONTROLS,
  EXTRACT,
  FEEL,
  GRUNT,
  HIT,
  MARKSMAN,
  PLAYER,
  RAID,
  RUSHER,
  SOUND,
  TUTORIAL,
  type EnemyKind,
} from '../config/balance';
import mapJson from '../data/map01.json';
import { Enemy } from '../entities/Enemy';
import { Player, type MoveAim } from '../entities/Player';
import { Shadows } from '../entities/Shadows';
import { CombatFx } from '../fx/CombatFx';
import { TouchControls, type ControlState } from '../input/TouchControls';
import { BulletSystem, type Bullet } from '../logic/Bullets';
import type { HitZone } from '../logic/HitShapes';
import { SquadLink, type PlayerView } from '../logic/EnemyBrain';
import { levelPlan, type LevelPlan } from '../logic/Levels';
import { rollLoot, type LootDrop } from '../logic/Loot';
import { NavGrid } from '../logic/NavGrid';
import { ResolutionGuard } from '../logic/ResolutionGuard';
import { rollSetup, tutorialSetup, type RaidSetup } from '../logic/RaidSetup';
import { RaidState, type Outcome } from '../logic/RaidState';
import { TapFire } from '../logic/TapFire';
import { Tutorial, type TutorialFacts, type TutorialStep } from '../logic/Tutorial';
import { weaponAt } from '../logic/Upgrades';
import { commitRun, commitTutorial, loadSave } from '../meta/Save';
import { drawArc, Hud } from '../ui/Hud';
import { resolution, setResolution, useScreenCamera, useZoom } from '../ui/view';
import { Gate } from '../world/Gate';
import { LootField, type Crate } from '../world/LootField';
import { MapData, type RawMap } from '../world/MapData';
import { buildTerrain } from '../world/Terrain';
import { VOID_COLOR } from '../world/Textures';
import type { RaidStartData } from './LoadoutScene';
import type { ResultData } from './ResultScene';

/** 1フレームで進める時間の上限。タブ復帰などで一気に進むのを防ぐ */
const MAX_STEP_MS = 50;
/** 弾倉が空の時の照準線の色。狙撃の予告線の赤より、少し明るくする */
const EMPTY_COLOR = 0xff6a55;
/** 退出ボタンを1回押してから、確定の2回目を待つ時間 */
const EXIT_CONFIRM_MS = 2000;
/** 前回の開始位置を覚えておくキー */
const LAST_SPAWN = 'lastSpawn';

const GUIDE: Record<TutorialStep, string> = {
  move: '左側を押さえて動かすと、移動できる',
  crate: '矢印の木箱に近づくと、自動で開く',
  fight: '右側を押さえて動かすと、狙って撃つ\n軽くタップすると、近くの敵を自動で狙う',
  reload: 'リロードボタンで、弾を込める',
  extract: `緑の円を踏むと警報が鳴り、${EXTRACT.gateMs / 1000}秒後に扉が開く`,
};

/** 細かさを変えても速くならなかったことを、次のランでも覚えておくため、場面の外に置く */
const resolutionGuard = new ResolutionGuard(resolution());

/** 1フレームの間に、1体の敵へ当たった弾の合計 */
interface Hit {
  bullet: Bullet;
  damage: number;
  x: number;
  y: number;
  /** 頭に当たった分のダメージ */
  head: number;
  /** 腕や脚にしか当たっていない */
  limbOnly: boolean;
}

const ZONE_DAMAGE: Record<HitZone, number> = { head: HIT.headDamage, body: 1, limb: HIT.limbDamage };

/** ヘッドショットとして見せるか。散弾は、ダメージの半分以上が頭の時だけ */
const isHeadshot = (hit: Hit) => hit.head * 2 >= hit.damage;

export class RaidScene extends Phaser.Scene {
  private map!: MapData;
  private nav!: NavGrid;
  private raid!: RaidState;
  private loot!: LootField;
  private gate!: Gate;
  private zone!: { x: number; y: number };
  private zoneGfx!: Phaser.GameObjects.Graphics;
  /** 揺れるカメラに映るもの / 画面に固定されるもの */
  private worldLayer!: Phaser.GameObjects.Layer;
  private shadows!: Shadows;
  private uiLayer!: Phaser.GameObjects.Layer;
  private player!: Player;
  private enemies: Enemy[] = [];
  private enemyGroup!: Phaser.Physics.Arcade.Group;
  private bullets!: BulletSystem<Player | Enemy>;
  /** 弾が当たる相手(自機+生きている敵) */
  private targets: (Player | Enemy)[] = [];
  private readonly playerView: PlayerView = {
    screen: { left: 0, top: 0, right: 0, bottom: 0 }, x: 0, y: 0, hidden: false, inBush: false, aim: null, reloading: false, health: 1, vx: 0, vy: 0,
  };
  /** 自機の、物理の前の1歩での位置と、実際に動いた速さ */
  private readonly moved = { x: 0, y: 0, vx: 0, vy: 0 };
  private controls!: TouchControls;
  private fx!: CombatFx;
  private hud!: Hud;
  private aimLine!: Phaser.GameObjects.Graphics;
  private bars!: Phaser.GameObjects.Graphics;
  private lasers!: Phaser.GameObjects.Graphics;
  private aimLineHideAt = 0;
  /** 最後に狙った方向(ラジアン) */
  private aimAngle = 0;
  private tapFire = new TapFire<Enemy>();
  /** 長押しでためている間、離したら撃つ相手 */
  private holdTarget: Enemy | null = null;
  /** タップ射撃のぶれ(ラジアン)。撃つまで照準が震えないよう、タップごとに決める */
  private tapError = 0;
  private volley = 0;
  private readonly hits = new Map<Enemy, Hit>();
  private hitStopMs = 0;
  /** 出撃したレベルと、その内容(敵の編成・激しさ・物資の量) */
  private stage = 1;
  private plan!: LevelPlan;
  private waveSquad = new SquadLink();
  /** チュートリアル中だけある */
  private tutorial: Tutorial | null = null;
  private readonly facts: TutorialFacts = { movedPx: 0, cratesOpened: 0, kills: 0, reloaded: false };
  /** 結果を倉庫に反映済み */
  private committed = false;

  constructor() {
    super('Raid');
  }

  create(data: RaidStartData): void {
    this.raid = new RaidState();
    this.hitStopMs = 0;
    this.committed = false;
    this.aimLineHideAt = 0;
    this.tapFire = new TapFire();
    this.holdTarget = null;
    this.hits.clear();
    this.cameras.main.setBackgroundColor(VOID_COLOR);
    this.worldLayer = this.add.layer();
    this.uiLayer = this.add.layer();

    this.map = new MapData(mapJson as RawMap);
    this.nav = new NavGrid(this.map);

    this.physics.world.setBounds(0, 0, this.map.widthPx, this.map.heightPx);
    const save = loadSave();
    this.tutorial = data.tutorial ? new Tutorial() : null;
    Object.assign(this.facts, { movedPx: 0, cratesOpened: 0, kills: 0, reloaded: false } satisfies TutorialFacts);
    this.stage = data.tutorial ? 1 : save.stage;
    this.plan = levelPlan(this.stage);
    if (data.tutorial) this.plan.wave = { first: [...TUTORIAL.wave], later: [] };
    const setup = data.tutorial
      ? tutorialSetup(this.map)
      : rollSetup(this.map, this.plan.squads, this.registry.get(LAST_SPAWN) ?? null, Math.random);
    this.registry.set(LAST_SPAWN, setup.spawn);
    this.map.setGate(setup.gate);
    buildTerrain(this, this.worldLayer, this.map);
    this.gate = new Gate(this, this.worldLayer, this.map);
    this.shadows = new Shadows(this, this.worldLayer);
    const spawn = this.map.tileCenter(setup.spawn);
    this.player = new Player(this, this.worldLayer, this.shadows, spawn.x, spawn.y, weaponAt(data.weapon, save.weapons[data.weapon]));
    Object.assign(this.moved, { x: spawn.x, y: spawn.y, vx: 0, vy: 0 });
    // 壁ではなく、マップの中央を向いて始める
    this.player.facing = Math.atan2(this.map.heightPx / 2 - spawn.y, this.map.widthPx / 2 - spawn.x);
    this.spawnEnemies(setup.squads);
    // 倒して破棄した敵が衝突判定から自動で外れるよう、グループにまとめる
    this.enemyGroup = this.physics.add.group(this.enemies);
    this.physics.add.collider(this.enemyGroup, this.enemyGroup);
    this.physics.add.collider(this.player, this.enemyGroup);
    // 壁との衝突。押し合いで壁へ押し込まれることもあるので、すべて動かした後に、壁から出す
    this.physics.world.on(Phaser.Physics.Arcade.Events.WORLD_STEP, this.keepOutOfWalls, this);

    this.targets = [this.player, ...this.enemies];
    this.bullets = new BulletSystem<Player | Enemy>(this.map, {
      onWall: (b, x, y) => this.onBulletWall(b, x, y),
      onHit: (b, target, x, y, zone) => this.onBulletHit(b, target, x, y, zone),
    });

    this.aimLine = this.add.graphics().setDepth(9);
    this.lasers = this.add.graphics().setDepth(7.5);
    this.bars = this.add.graphics().setDepth(15);
    this.worldLayer.add([this.aimLine, this.lasers, this.bars]);
    this.fx = new CombatFx(this, this.worldLayer);

    this.loot = new LootField(this, this.worldLayer, this.map, { crate: setup.crates, milcrate: setup.milcrates }, {
      onOpen: (crate) => this.onCrateOpen(crate),
      onCollect: (drop, x, y) => this.onCollect(drop, x, y),
    });
    this.zone = this.map.tileCenter(setup.extract);
    this.zoneGfx = this.add.graphics().setDepth(1);
    this.worldLayer.add(this.zoneGfx);

    this.setupCameras();
    this.controls = new TouchControls(this, this.player.weapon.def.fireOnRelease);
    this.hud = new Hud(this, this.uiLayer, { controls: this.controls, player: this.player, raid: this.raid, map: this.map, zone: this.zone });

    this.addExitButton();
    if (this.tutorial) this.hud.setGuide(GUIDE[this.tutorial.current]);
    else this.hud.showBanner(`レベル ${this.stage}`, '#e6edf3');

    // キーボードでの確認用
    this.input.keyboard?.on('keydown-R', () => this.player.weapon.requestReload());

    // 物理の移動が反映された後に描くと、照準線や銃が自機から1フレーム遅れない
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, this.drawOverlays, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.POST_UPDATE, this.drawOverlays, this);
    });
  }

  /** delta は物理の1歩の秒数 */
  private keepOutOfWalls(delta: number): void {
    for (const target of this.targets) {
      const { body } = target;
      if (!body.enable) continue;
      const { x, y } = body.center;
      const p = { x, y };
      if (!this.map.pushOutOfWalls(p, target === this.player)) continue;
      const dist = Math.hypot(p.x - x, p.y - y);
      // 閉まる扉の所にいる敵は、一瞬で飛ばさず、中へ押し戻す
      const most = this.raid.leaving && this.map.isGateAt(x, y) ? EXTRACT.gateShoveSpeed / this.physics.world.fps : dist;
      const k = dist > most ? most / dist : 1;
      body.position.x += (p.x - x) * k;
      body.position.y += (p.y - y) * k;
      body.updateCenter();
    }
    const { moved } = this;
    const { x, y } = this.player.body.center;
    Object.assign(moved, { x, y, vx: (x - moved.x) / delta, vy: (y - moved.y) / delta });
  }

  /** マップの外をどこまで映すか。扉が開いたら、扉のある側だけ広げる */
  private setCameraBounds(gateOpen: boolean): void {
    const { overscrollX: ox, overscrollY: oy, gateOverscroll } = CAMERA;
    const { x, y } = this.map.gateOut;
    const more = (on: boolean) => (gateOpen && on ? gateOverscroll : 0);
    const [left, right, top, bottom] = [ox + more(x < 0), ox + more(x > 0), oy + more(y < 0), oy + more(y > 0)];
    this.cameras.main.setBounds(-left, -top, this.map.widthPx + left + right, this.map.heightPx + top + bottom);
  }

  private setupCameras(): void {
    const cam = this.cameras.main;
    this.setCameraBounds(false);
    // 画素に丸めると、見た目の 1px 単位でしか動かず、細かい画面ではがたついて見える
    cam.startFollow(this.player, false, CAMERA.lerp, CAMERA.lerp);
    useZoom(this, cam);

    // UI は別カメラに映す。同じカメラだと、画面が自機を追う動きにスティックまでつられてしまう
    const uiCam = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    useScreenCamera(this, uiCam);
    this.uiLayer.cameraFilter |= cam.id;
    this.worldLayer.cameraFilter |= uiCam.id;
  }

  private spawnEnemies(squads: RaidSetup['squads']): void {
    this.enemies = [];
    squads.forEach(({ at, members }) => {
      const squad = new SquadLink();
      this.openTilesNear(at.tx, at.ty, members.length).forEach((p, i) => {
        this.enemies.push(new Enemy(this, this.worldLayer, this.shadows, members[i], p.x, p.y, squad, this.map, this.nav, this.plan.threat));
      });
    });
  }

  /** 中心から見通せる床タイルを近い順に count 個選ぶ(小隊が壁で分断されないように) */
  private openTilesNear(tx: number, ty: number, count: number): { x: number; y: number }[] {
    const center = this.map.tileCenter({ tx, ty });
    const found: { x: number; y: number; d: number }[] = [];
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (this.map.isWall(tx + dx, ty + dy)) continue;
        const p = this.map.tileCenter({ tx: tx + dx, ty: ty + dy });
        if (this.map.hasLineOfSight(center.x, center.y, p.x, p.y)) found.push({ ...p, d: dx * dx + dy * dy });
      }
    }
    return found.sort((a, b) => a.d - b.d).slice(0, count);
  }

  /** 壁タイルを横に連結した矩形ごとに静的ボディを作る(見た目はタイルマップ側) */
  /** 途中でやめるボタン。拾った物資を失うので、2回押して確定する */
  private addExitButton(): void {
    const btn = this.add
      .text(0, 12, '✕', {
        resolution: resolution(),
        fontFamily: 'system-ui, sans-serif',
        fontSize: '16px',
        color: '#9aa4b2',
        backgroundColor: '#00000077',
        padding: { x: 10, y: 6 },
      })
      .setOrigin(1, 0)
      .setDepth(6)
      .setInteractive();
    this.uiLayer.add(btn);
    let confirming = false;
    // 右スティックと競合しないよう、ボタン上の pointerdown は伝播を止める
    btn.on(Phaser.Input.Events.POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      if (this.raid.settled) return;
      if (confirming) {
        this.endRaid('exit', 0);
        return;
      }
      confirming = true;
      btn.setText(this.tutorial ? 'もう一度押すと練習を終える' : 'もう一度押すと撤退(物資は没収)').setColor('#ff6a55');
      this.time.delayedCall(EXIT_CONFIRM_MS, () => {
        confirming = false;
        btn.setText('✕').setColor('#9aa4b2');
      });
    });
    const place = () => btn.setX(this.hud.minimapLeft() - 8);
    place();
    this.scale.on(Phaser.Scale.Events.RESIZE, place);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, place));
  }

  /** ランを終え、少し間を置いてリザルトへ。物資の確定・没収はここで1回だけ行う */
  private endRaid(outcome: Outcome, delayMs: number): void {
    const { raid } = this;
    if (this.committed) return;
    this.committed = true;
    raid.end(outcome);
    this.player.body.stop();
    const extracted = outcome === 'extracted';
    if (this.tutorial && extracted && !loadSave().tutorialDone) raid.loot.scrap += TUTORIAL.reward;
    const secured = extracted ? raid.loot : null;
    const { save: stash, levelUp } = this.tutorial
      ? { save: commitTutorial(secured, extracted || outcome === 'exit'), levelUp: false }
      : commitRun(secured, this.stage);
    const data: ResultData = {
      outcome,
      elapsedMs: raid.elapsedMs,
      kills: raid.kills,
      loot: { ...raid.loot },
      stash: { scrap: stash.scrap, blueprint: stash.blueprint },
      tutorial: this.tutorial !== null,
      stage: this.stage,
      levelUp,
    };
    this.time.delayedCall(delayMs, () => this.scene.start('Result', data));
  }

  update(time: number, delta: number): void {
    const nextRes = resolutionGuard.step(this.game.loop.rawDelta, resolution());
    if (nextRes !== null) setResolution(this.game, nextRes);

    // 入力は時間停止中も読み続ける(指の動きを取りこぼさない)
    this.controls.update();
    this.hud.update();
    const c = this.controls.state;
    if (c.aimTap && this.player.alive && !this.raid.settled) {
      this.tapFire.start(this.nearestTarget());
      this.player.weapon.releaseTrigger();
      this.rollTapError();
    }
    if (c.aimRelease && this.player.alive && !this.raid.settled) {
      // 狙っていた向きへ1発。連射間隔を待っている間に向きが変わらないよう、ここで決める
      this.player.facing = Math.atan2(c.aimY, c.aimX);
      this.tapFire.start(null);
      this.player.weapon.releaseTrigger();
    }

    if (this.hitStopMs > 0) {
      this.hitStopMs -= delta;
      // フレーム単位でしか止められないので、近い方に丸める
      if (this.hitStopMs > delta / 2) return;
      this.hitStopMs = 0;
      this.physics.world.resume();
    }

    const dt = Math.min(delta, MAX_STEP_MS);
    // 決着がついた後は操作を受け付けず、演出だけ続ける
    if (this.raid.leaving) {
      this.stepLeave(dt);
    } else if (this.player.alive && !this.raid.outcome) {
      const autoAim = this.stepAim(time, dt, c);
      this.player.applyControls(c, autoAim);
      this.player.setInBush(this.map.isBushAt(this.player.x, this.player.y));
      this.player.tick(dt);
      this.stepWeapon(dt, c);
      this.updateCameraLead(c);
      this.loot.step(dt, this.player.x, this.player.y);
      this.stepRaid(dt);
      this.stepTutorial(dt, c);
    }
    this.stepEnemies(dt);
    this.bullets.step(dt, this.targets);
    this.resolveHits();
  }

  /** 扉を抜けた後。まっすぐ外の闇へ歩かせ、画面は扉を映したままにする */
  private stepLeave(dt: number): void {
    const { player, raid } = this;
    const { x, y } = this.map.gateOut;
    if (!raid.outcome) this.stepRaid(dt);
    const walk: MoveAim = { moveX: x, moveY: y, moveMag: raid.outcome ? 0 : 1, aiming: false, aimX: 0, aimY: 0 };
    player.applyControls(walk, null);
    player.tick(dt);
    const { center } = this.gate;
    this.cameras.main.setFollowOffset(player.x - center.x, player.y - center.y);
  }

  /** 照準の向きを決める。タップ射撃中なら狙う方向を返す */
  private stepAim(time: number, dt: number, c: ControlState): number | null {
    const { tapFire, player } = this;
    this.holdTarget = c.aimHold && !tapFire.active ? this.nearestTarget() : null;
    if (c.aiming) {
      tapFire.end();
      this.aimAngle = Math.atan2(c.aimY, c.aimX);
      this.aimLineHideAt = time + CONTROLS.aimLineLingerMs;
      return null;
    }
    tapFire.step(dt);
    if (this.holdTarget) {
      this.aimAngle = this.angleTo(this.holdTarget);
      this.aimLineHideAt = time + CONTROLS.aimLineLingerMs;
      return this.aimAngle;
    }
    // 照準線が残っている間は、銃もその向きに構えたままにする
    if (!tapFire.active) return time <= this.aimLineHideAt ? this.aimAngle : null;
    const { target } = tapFire;
    this.aimAngle = target ? this.angleTo(target) + this.tapError : player.facing;
    this.aimLineHideAt = time + CONTROLS.aimLineLingerMs;
    return this.aimAngle;
  }

  private rollTapError(): void {
    this.tapError = Phaser.Math.DegToRad((Math.random() * 2 - 1) * this.player.weapon.def.tapError);
  }

  /** 敵のいる方向(ぶれを除く)。動く先は見越さないので、横に動く敵や遠い敵には外れやすい */
  private angleTo(e: Enemy): number {
    const { x, y, rig } = this.player;
    return rig.aimAt(Math.atan2(e.y - y, e.x - x), Math.hypot(e.x - x, e.y - y));
  }

  /** 画面に見えていて、射程内で、壁に遮られていない最寄りの敵 */
  private nearestTarget(): Enemy | null {
    const { x, y, weapon } = this.player;
    const view = this.cameras.main.worldView;
    let best: Enemy | null = null;
    let bestDist = weapon.def.range;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - x, e.y - y) - e.def.radius;
      if (d < bestDist && view.contains(e.x, e.y) && this.map.hasLineOfSight(x, y, e.x, e.y)) {
        best = e;
        bestDist = d;
      }
    }
    return best;
  }

  private stepRaid(dt: number): void {
    const onZone = Math.hypot(this.player.x - this.zone.x, this.player.y - this.zone.y) <= EXTRACT.radius;
    const e = this.raid.step(dt, onZone, this.map.isOutside(this.player.x, this.player.y));

    if (e.warningStarted) {
      this.hud.startWarning();
      this.hud.showBanner('残り30秒 脱出しろ!', '#ff6a55');
      playSfx(this, 'alarm', { detune: 0 });
    } else if (e.warningBeep && !this.raid.waitingGate) {
      playSfx(this, 'warning', { detune: 0 });
    }
    if (e.alarmStarted) {
      this.hud.showBanner('警報! 敵が来る', '#ff6a55', EXTRACT.alarmMs - 300);
      if (this.tutorial) this.hud.setGuide('扉が開くまで、敵をしのぐ');
      playSfx(this, 'siren', { detune: 0 });
      this.rallyToGate();
    }
    if (e.waveCalled !== null) this.callWave(e.waveCalled);
    // 3・2・1 を同じ調子で鳴らし、0 で扉が開く。ほかの合図は重ねない
    if (e.gateTick) playSfx(this, 'extractTick', { detune: 0 });
    if (e.gateOpened) {
      this.map.openGate();
      this.gate.open();
      this.setCameraBounds(true);
      this.player.body.setCollideWorldBounds(false);
      this.hud.showBanner('扉が開いた! 抜けろ', '#7dffa8');
      if (this.tutorial) this.hud.setGuide('扉から外へ出ると、脱出成功');
      playSfx(this, 'gateOpen', { detune: 0 });
    }

    if (this.raid.leaving) {
      this.tapFire.end();
      this.holdTarget = null;
      this.aimLineHideAt = 0;
      this.hud.hideBanner();
    }
    if (e.gateClosing) {
      this.map.closeGate();
      this.gate.close();
      playSfx(this, 'gateClose', { detune: 0 });
    }

    if (!e.ended) return;
    if (this.raid.outcome === 'extracted') {
      this.hud.showBanner('脱出成功!', '#7dffa8', RAID.endDelayMs);
      playSfx(this, 'extracted', { detune: 0 });
      this.endRaid('extracted', RAID.endDelayMs);
    } else {
      this.hud.showBanner('時間切れ', '#ff6a55', RAID.endDelayMs);
      playSfx(this, 'timeUp', { detune: 0 });
      this.endRaid('timeout', RAID.endDelayMs);
    }
  }

  /** 増援を呼ぶ。警報の後(order が 0)に最初の組、その後は1組ずつ、どれも扉の近くへ。どの組も同じ小隊として動く */
  private callWave(order: number): void {
    const { first, later } = this.plan.wave;
    if (order === 0) {
      this.hud.showBanner('増援が来る! 持ちこたえろ', '#ffd84a');
      this.waveSquad = new SquadLink();
      this.spawnWave(first);
    } else if (later[order - 1]) {
      this.hud.showBanner('さらに増援!', '#ffd84a');
      this.spawnWave(later[order - 1]);
    }
  }

  private spawnWave(kinds: readonly EnemyKind[]): void {
    for (const kind of kinds) {
      const p = this.waveSpot();
      if (!p) continue;
      const g = new Enemy(this, this.worldLayer, this.shadows, kind, p.x, p.y, this.waveSquad, this.map, this.nav, this.plan.threat);
      this.enemies.push(g);
      this.targets.push(g);
      this.enemyGroup.add(g);
      g.brain.facing = Math.atan2(this.player.y - p.y, this.player.x - p.x);
      g.brain.alertTo(this.player.x, this.player.y);
      this.fx.arrival(p.x, p.y);
    }
  }

  /** 残っている敵を全員、扉の近くへ向かわせる。固まらないよう、行き先は1体ずつ別のマスにする */
  private rallyToGate(): void {
    const posts = Phaser.Utils.Array.Shuffle(this.gateFloor().filter((p) => this.nav.findPath(p, this.player).length > 0));
    if (posts.length === 0) return;
    this.enemies.forEach((e, i) => e.brain.rally(posts[i % posts.length]));
  }

  /** 扉の近くの床のマス(中心の座標) */
  private gateFloor(): { x: number; y: number }[] {
    const { x, y } = this.gate.center;
    const floor: { x: number; y: number }[] = [];
    for (let ty = 0; ty < this.map.height; ty++) {
      for (let tx = 0; tx < this.map.width; tx++) {
        const p = this.map.tileCenter({ tx, ty });
        if (Math.hypot(p.x - x, p.y - y) <= EXTRACT.waveFromGate && !this.map.isWall(tx, ty) && !this.map.isGateAt(p.x, p.y)) floor.push(p);
      }
    }
    return floor;
  }

  /** 扉の近くで、歩いて来られる床を選ぶ。自機のそばを避けるのを最優先に、ほかの敵と間隔が取れる所を選ぶ */
  private waveSpot(): { x: number; y: number } | null {
    const spots = this.gateFloor().map((p) => ({
      ...p,
      clear: Math.min(1, Math.hypot(p.x - this.player.x, p.y - this.player.y) / EXTRACT.waveFromPlayer),
      gap: Math.min(EXTRACT.waveSpacing, ...this.enemies.map((o) => Math.hypot(o.x - p.x, o.y - p.y))),
    }));
    // 同じマスに2体は重ねない
    const free = (s: { gap: number }) => Number(s.gap >= this.map.tileSize);
    // 経路探索は重いので、最初に見つかった所で止める
    return (
      Phaser.Utils.Array.Shuffle(spots)
        .sort((a, b) => free(b) - free(a) || b.clear - a.clear || b.gap - a.gap)
        .find((s) => this.nav.findPath(s, this.player).length > 0) ?? null
    );
  }

  private stepTutorial(dt: number, c: ControlState): void {
    const { tutorial, facts, player } = this;
    if (!tutorial || this.raid.settled) return;
    const { weapon } = player;
    facts.movedPx += (PLAYER.speed * c.moveMag * dt) / 1000;
    facts.kills = this.raid.kills;
    facts.reloaded = weapon.reloading || weapon.ammo === weapon.def.magazine;
    // 円を踏んだ後は、扉の案内を優先する
    if (this.raid.waitingGate || this.raid.gateOpen || !tutorial.step(facts)) return;
    this.hud.setGuide(GUIDE[tutorial.current]);
    playSfx(this, 'extractTick', { detune: 500 });
  }

  /** チュートリアルで次に向かう場所 */
  private guideTarget(): { x: number; y: number } | null {
    if (this.tutorial && this.raid.gateOpen) return this.gate.center;
    if (this.raid.waitingGate) return null;
    switch (this.tutorial?.current) {
      case 'crate':
        return this.loot.crates[0] ?? null;
      case 'fight':
        return this.enemies[0] ?? null;
      case 'extract':
        return this.zone;
      default:
        return null;
    }
  }

  private onCrateOpen(crate: Crate): void {
    this.facts.cratesOpened++;
    playSfx(this, 'crateOpen');
    this.loot.scatter(crate.x, crate.y, rollLoot(crate.kind, this.player.weapon.def.magazine, this.plan.scrap, Math.random));
  }

  private onCollect(drop: LootDrop, x: number, y: number): void {
    // 珍しい設計図は高く大きく鳴らし、音だけで分かるようにする
    if (drop.kind === 'blueprint') playSfx(this, 'pickup', { detune: 900, gain: 1.8 });
    else playSfx(this, 'pickup');
    const { loot } = this.raid;
    switch (drop.kind) {
      case 'scrap':
        loot.scrap += drop.amount;
        this.hud.setCounter('scrap', loot.scrap);
        this.fx.collected(x, y, `+${drop.amount}`, '#f2b532');
        break;
      case 'blueprint':
        loot.blueprint += drop.amount;
        this.hud.setCounter('blueprint', loot.blueprint);
        this.fx.collected(x, y, '設計図!', '#7ab8ff');
        break;
      case 'ammo':
        this.player.weapon.addReserve(drop.amount);
        this.fx.collected(x, y, `弾 +${drop.amount}`, '#f4e3b8');
        break;
    }
  }

  private stepWeapon(dt: number, c: ControlState): void {
    const { weapon } = this.player;
    const r = weapon.step(dt, { firing: c.firing, autoFire: this.tapFire.active, holding: c.holding, moving: c.moveMag > 0 });
    for (let i = 0; i < r.shots; i++) this.playerShoot(r.power);
    if (r.shots > 0) this.tapFire.end();

    if (r.chargeStarted) playSfx(this, 'charge', { detune: 0 });

    if (r.dryFire) playSfx(this, 'dryFire');
    if (r.dryFire && weapon.reserve === 0) {
      this.tapFire.end();
      this.hud.showBanner('弾切れ 敵か箱から補充', '#ff6a55', 700);
    }
    if (r.reloadStarted) playSfx(this, 'reloadStart');
    if (r.shellLoaded) playSfx(this, 'shell');
    if (r.reloadFinished) playSfx(this, 'reloadEnd');
  }

  /** power は威力の倍率。ためる武器では、ための割合と、動いているかで変わる */
  private playerShoot(power: number): void {
    const p = this.player;
    const { weapon } = p;
    const { def } = weapon;
    const from = p.rig.bore(p.facing);
    const barrel = this.muzzle(from.x, from.y, p.facing, from.reach);
    this.volley++;
    // オートエイムは、狙わなくても頭に当たることがあるので、ヘッドショットにしない
    const headshots = this.tapFire.target === null;
    for (let i = 0; i < def.pellets; i++) {
      const angle = p.facing + weapon.aimOffset(i, Math.random);
      this.bullets.spawn({
        team: 'player',
        x: from.x,
        y: from.y,
        dx: Math.cos(angle),
        dy: Math.sin(angle),
        speed: def.bulletSpeed,
        radius: BULLET.playerRadius,
        damage: def.damage * power,
        headshots,
        range: def.range,
        pierces: def.pierces,
        volley: this.volley,
        barrel,
        tail: BULLET.playerTracer,
      });
    }
    weapon.recoil();
    p.onFired();
    this.fx.shot(from.x, from.y, p.facing, { barrel, flash: def.flash, casing: true });
    playSfx(this, SHOT_SFX[def.id]);

    this.hud.flashNoise();
    // 連射する銃で出し続けると画面がうるさいので、広がる輪は単発の DMR だけに出す
    if (def.id === 'dmr_heron') this.fx.ping(p.x, p.y, def.noiseRange);
    for (const e of this.enemies) {
      if (Math.hypot(e.x - p.x, e.y - p.y) <= def.noiseRange) e.brain.hear(p.x, p.y);
    }
  }

  /** 銃口までの距離。壁が近い時は、発砲炎や弾道が壁の中から始まらないよう、壁の手前までにする */
  private muzzle(x: number, y: number, angle: number, barrel: number): number {
    const hit = this.map.raycastWall(x, y, Math.cos(angle), Math.sin(angle), barrel);
    return Math.hypot(hit.x - x, hit.y - y);
  }

  private stepEnemies(dt: number): void {
    const view = this.playerView;
    view.x = this.player.x;
    view.y = this.player.y;
    view.vx = this.moved.vx;
    view.vy = this.moved.vy;
    const active = this.player.alive && !this.raid.settled;
    view.inBush = active && this.player.concealed;
    view.hidden = !active || this.player.concealed;
    // 敵が見て避けるのは、画面に出ている照準線
    view.aim = this.time.now <= this.aimLineHideAt ? this.aimAngle : null;
    view.reloading = this.player.weapon.reloading;
    view.health = this.player.hp / PLAYER.hp;
    const { x, y, right, bottom } = this.cameras.main.worldView;
    Object.assign(view.screen, { left: x, top: y, right, bottom });

    for (const e of this.enemies) {
      const intent = e.step(dt, view);
      if (intent.spotted) {
        this.fx.spotted(e.x, e.y);
        this.alertSquad(e);
      }
      switch (intent.action) {
        case 'shoot':
          this.enemyShoot(e, intent.angle, intent.range);
          break;
        case 'aim':
          this.playAt('laser', e.x, e.y, { detune: 0 });
          break;
        case 'swing':
        case 'melee':
          this.fx.slash(e.x, e.y, intent.angle);
          this.playAt('melee', e.x, e.y);
          if (intent.action === 'melee') {
            this.hurtPlayer(RUSHER.damage * this.plan.threat.damage, this.player.x, this.player.y, Math.cos(intent.angle), Math.sin(intent.angle));
          }
          break;
      }
    }
  }

  private enemyShoot(e: Enemy, aim: number, distance: number): void {
    const angle = e.aimShot(aim, distance);
    const sniper = e.kind === 'marksman';
    const gun = sniper ? MARKSMAN : GRUNT;
    const from = e.rig.bore(angle);
    const barrel = this.muzzle(from.x, from.y, angle, from.reach);
    this.bullets.spawn({
      team: 'enemy',
      x: from.x,
      y: from.y,
      dx: Math.cos(angle),
      dy: Math.sin(angle),
      speed: gun.bulletSpeed * this.plan.threat.bulletSpeed,
      radius: BULLET.enemyRadius,
      damage: gun.damage * this.plan.threat.damage,
      headshots: false,
      range: gun.range,
      pierces: false,
      volley: 0,
      barrel,
      tail: sniper ? BULLET.sniperTracer : BULLET.enemyTracer,
    });
    this.fx.shot(from.x, from.y, angle, { barrel, flash: sniper ? 1.2 : 0.75, casing: false });
    this.playAt(sniper ? 'shotSniper' : 'shotEnemy', e.x, e.y);
  }

  /** 発見者と同じ小隊に、自機の位置を伝える */
  private alertSquad(from: Enemy): void {
    for (const g of this.enemies) {
      if (g.squad === from.squad) g.brain.alertTo(this.player.x, this.player.y);
    }
  }

  private onBulletWall(b: Bullet, x: number, y: number): void {
    this.fx.wallHit(x, y, b.dx, b.dy);
    this.playAt('wall', x, y);
  }

  private onBulletHit(b: Bullet, target: Player | Enemy, x: number, y: number, zone: HitZone): void {
    const damage = b.damage * ZONE_DAMAGE[zone];
    if (target instanceof Player) {
      this.hurtPlayer(damage * HIT.bulletToPlayer, x, y, b.dx, b.dy);
      return;
    }
    target.takeDamage(damage, b.dx, b.dy);
    let hit = this.hits.get(target);
    if (!hit) this.hits.set(target, (hit = { bullet: b, damage: 0, x, y, head: 0, limbOnly: true }));
    hit.damage += damage;
    if (zone === 'head') hit.head += damage;
    if (zone !== 'limb') hit.limbOnly = false;
  }

  /** 同じフレームに当たった弾をまとめて、敵1体につき1回だけ演出する(散弾で音や数字が重ならないように) */
  private resolveHits(): void {
    for (const [e, hit] of this.hits) {
      if (!e.alive) {
        this.killEnemy(e, hit);
        continue;
      }
      const { bullet: b, x, y, damage } = hit;
      const zone = hit.limbOnly ? 'limb' : isHeadshot(hit) ? 'head' : 'body';
      this.fx.enemyHit(e, b.volley, x, y, b.dx, b.dy, damage, zone);
      if (zone === 'head') playSfx(this, 'hit', { gain: SOUND.headGain, detune: SOUND.headDetune });
      else playSfx(this, 'hit');
      this.alertSquad(e);
    }
    this.hits.clear();
  }

  private killEnemy(e: Enemy, hit: Hit): void {
    const { bullet: b, x, y, damage } = hit;
    this.raid.kills++;
    this.alertSquad(e);
    this.enemies = this.enemies.filter((o) => o !== e);
    this.targets = [this.player, ...this.enemies];
    this.fx.enemyKilled(e, b.volley, x, y, b.dx, b.dy, damage, isHeadshot(hit));
    this.hud.setCounter('kills', this.raid.kills);
    this.loot.scatter(e.x, e.y, rollLoot(e.kind, this.player.weapon.def.magazine, this.plan.scrap, Math.random));
    playSfx(this, 'kill');
    this.playAt(DIE_SFX[e.kind], e.x, e.y, { delay: SOUND.dieVoiceDelay });
    e.die(b.dx, b.dy);
    this.hitStopMs = FEEL.hitStopKillMs;
    this.physics.world.pause();
  }

  private hurtPlayer(damage: number, x: number, y: number, dx: number, dy: number): void {
    // 脱出が決まった後の攻撃や、同じフレームの追い打ちでは倒れない
    if (this.raid.settled || !this.player.alive) return;
    this.player.takeDamage(this.tutorial ? damage * TUTORIAL.damageTaken : damage);
    this.fx.playerHit(x, y, dx, dy);
    this.hud.flashHurt();
    playSfx(this, 'hurt');
    if (this.player.alive) return;
    this.player.die();
    this.endRaid('dead', PLAYER.deathDelayMs);
  }

  /** マップ上の場所から鳴る音。自機から遠いほど小さく、左右の位置に合わせて振り分ける */
  private playAt(name: SfxName, x: number, y: number, options: PlayOptions = {}): void {
    const dx = x - this.player.x;
    const gain = Math.max(0, 1 - Math.hypot(dx, y - this.player.y) / SOUND.hearRange);
    const pan = Phaser.Math.Clamp(dx / SOUND.panRange, -1, 1) * SOUND.panMax;
    playSfx(this, name, { ...options, gain, pan });
  }

  /** 照準・移動方向に少しカメラを先行させて見通しを良くする */
  private updateCameraLead(c: ControlState): void {
    const cam = this.cameras.main;
    const lead = c.moveMag * CAMERA.moveLead;
    cam.setFollowOffset(-c.moveX * lead, -c.moveY * lead);
  }

  private drawOverlays(time: number, delta: number): void {
    this.player.syncRig(this.map, delta);
    for (const e of this.enemies) e.syncRig(delta);
    this.shadows.draw();
    this.drawAimLine(time);
    this.drawLasers(time);
    this.drawZone(time);
    this.fx.drawBullets(this.bullets.bullets);
    this.drawBars();
  }

  private drawZone(time: number): void {
    const { x, y } = this.zone;
    const { raid } = this;
    this.gate.update(time, raid.alarming);
    const pulse = 0.5 + 0.5 * Math.sin(time / 260);
    const g = this.zoneGfx;
    g.clear();
    // 扉が開いたら、円の役目は終わり
    if (raid.gateOpen) return;
    const [fill, line] = raid.waitingGate ? [0xff4a3a, 0xff7a66] : [0x3fdc7a, 0x5fe08a];
    g.fillStyle(fill, 0.12 + 0.08 * pulse).fillCircle(x, y, EXTRACT.radius);
    g.lineStyle(3, line, 0.5 + 0.4 * pulse).strokeCircle(x, y, EXTRACT.radius);
    if (raid.waitingGate) drawArc(g, x, y, EXTRACT.radius - 8, 1 - raid.gateRemainingMs / EXTRACT.gateMs, 0xffd8d0, 8);
  }

  private drawAimLine(time: number): void {
    const g = this.aimLine;
    g.clear();
    if (time > this.aimLineHideAt || !this.player.alive) return;

    const { weapon, rig } = this.player;
    const { aimAngle } = this;
    const { x, y, reach: barrel } = rig.bore(aimAngle);
    // 弾と同じ所から測るので、射程の短い銃では、線の先がちょうど弾の届く所になる
    const length = Math.min(CONTROLS.aimLineLength, weapon.def.range);
    const hit = this.map.raycastWall(x, y, Math.cos(aimAngle), Math.sin(aimAngle), length);

    // 弾倉が空の間は撃てないので、赤くして知らせる
    const color = weapon.ammo === 0 ? EMPTY_COLOR : 0xffffff;

    // 反動で広がった拡散の幅。連射で開き、離すと閉じる
    const half = (weapon.spread * Math.PI) / 360;
    g.lineStyle(1.5, color, 0.28);
    for (const a of [aimAngle - half, aimAngle + half]) {
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const end = this.map.raycastWall(x, y, dx, dy, length);
      const from = Math.min(barrel, Math.hypot(end.x - x, end.y - y));
      g.lineBetween(x + dx * from, y + dy * from, end.x, end.y);
    }

    // 体の上に線が重ならないよう、銃口から描く
    const start = Math.min(barrel, Math.hypot(hit.x - x, hit.y - y));
    g.lineStyle(2, color, 0.9).lineBetween(x + Math.cos(aimAngle) * start, y + Math.sin(aimAngle) * start, hit.x, hit.y);
    if (hit.hit) g.fillStyle(color, 0.9).fillCircle(hit.x, hit.y, 3);

    // タップ射撃で狙っている相手
    const target = this.tapFire.target ?? this.holdTarget;
    if (target) g.lineStyle(3, 0xffd84a, 0.95).strokeCircle(target.x, target.y, target.def.radius + 9);
  }

  /** 狙撃の予告線。発砲が近いほど太く濃くなり、狙いが固定されると白く点滅する */
  private drawLasers(time: number): void {
    const g = this.lasers;
    g.clear();
    for (const e of this.enemies) {
      const { laser } = e.brain;
      if (!laser) continue;
      const angle = e.rig.aimAt(laser.angle, laser.range);
      const { x, y, reach } = e.rig.bore(angle);
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const end = this.map.raycastWall(x, y, dx, dy, MARKSMAN.range);
      const blink = laser.locked && Math.floor(time / 45) % 2 === 0;
      g.lineStyle(1.5 + laser.progress * 2.5, blink ? 0xffffff : 0xff3b30, 0.35 + laser.progress * 0.6);
      const from = Math.min(reach, Math.hypot(end.x - x, end.y - y));
      g.lineBetween(x + dx * from, y + dy * from, end.x, end.y);
    }
  }

  /** 傷ついた敵の体力と、箱・リロードの進み具合 */
  /** 自機のそばに、行き先を指す矢印を描く */
  private drawArrow(g: Phaser.GameObjects.Graphics, angle: number): void {
    const { x, y } = this.player;
    const at = (r: number, turn: number) => ({ x: x + Math.cos(angle + turn) * r, y: y + Math.sin(angle + turn) * r });
    const r = TUTORIAL.arrowOffset + 5 * Math.sin(this.time.now / 130);
    const [tip, a, b] = [at(r + 26, 0), at(r, 0.19), at(r, -0.19)];
    g.lineStyle(4, 0x14171c, 0.9).strokeTriangle(tip.x, tip.y, a.x, a.y, b.x, b.y);
    g.fillStyle(0xffe066).fillTriangle(tip.x, tip.y, a.x, a.y, b.x, b.y);
  }

  private drawBars(): void {
    const g = this.bars;
    g.clear();
    for (const e of this.enemies) {
      if (e.hp >= e.def.hp) continue;
      const x = e.x - 16;
      const y = e.y - FEEL.overhead;
      g.fillStyle(0x000000, 0.6).fillRect(x - 1, y - 1, 34, 6);
      g.fillStyle(0xff6a55).fillRect(x, y, 32 * (e.hp / e.def.hp), 4);
    }
    for (const c of this.loot.crates) {
      if (c.progress > 0) drawArc(g, c.x, c.y, 32, c.progress, 0xf2d15a, 5);
    }
    const { weapon, alive, x, y } = this.player;
    const goal = alive && !this.raid.settled ? this.guideTarget() : null;
    if (goal && Math.hypot(goal.x - x, goal.y - y) > TUTORIAL.arrowHideWithin) this.drawArrow(g, Math.atan2(goal.y - y, goal.x - x));
    if (this.raid.leaving) return;
    if (alive && weapon.charging) {
      g.lineStyle(4, 0x000000, 0.45).strokeCircle(x, y, 24);
      drawArc(g, x, y, 24, weapon.chargeProgress, weapon.chargeProgress < 1 ? 0x7ab8ff : 0xffd84a, 4);
    }
    if (alive && weapon.reloading) {
      g.lineStyle(4, 0x000000, 0.45).strokeCircle(x, y, 28);
      drawArc(g, x, y, 28, weapon.reloadProgress, 0xf2b532, 4);
    }
  }
}
