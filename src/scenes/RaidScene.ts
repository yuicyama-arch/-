import Phaser from 'phaser';
import { createLoop, playSfx, SHOT_SFX, VOICE_SFX, type PlayOptions, type SfxName } from '../audio/sfx';
import {
  BULLET,
  CAMERA,
  CONTROLS,
  EXTRACT,
  FEEL,
  GRUNT,
  MARKSMAN,
  PLAYER,
  RAID,
  RUSHER,
  SOUND,
  TUTORIAL,
  WORLD,
} from '../config/balance';
import mapJson from '../data/map01.json';
import { Enemy } from '../entities/Enemy';
import { Player } from '../entities/Player';
import { CombatFx } from '../fx/CombatFx';
import { TouchControls, type ControlState } from '../input/TouchControls';
import { BulletSystem, type Bullet } from '../logic/Bullets';
import type { PlayerView } from '../logic/EnemyBrain';
import { levelPlan, type LevelPlan } from '../logic/Levels';
import { rollLoot, type LootDrop } from '../logic/Loot';
import { NavGrid } from '../logic/NavGrid';
import { rollSetup, tutorialSetup, type RaidSetup } from '../logic/RaidSetup';
import { RaidState, type Outcome } from '../logic/RaidState';
import { TapFire } from '../logic/TapFire';
import { Tutorial, type TutorialFacts, type TutorialStep } from '../logic/Tutorial';
import { weaponAt } from '../logic/Upgrades';
import { commitRun, commitTutorial, loadSave } from '../meta/Save';
import { drawArc, Hud } from '../ui/Hud';
import { LootField, type Crate } from '../world/LootField';
import { MapData, type RawMap } from '../world/MapData';
import { TEX, TILE_INDEX } from '../world/Textures';
import type { RaidStartData } from './LoadoutScene';
import type { ResultData } from './ResultScene';

/** 1フレームで進める時間の上限。タブ復帰などで一気に進むのを防ぐ */
const MAX_STEP_MS = 50;
/** 退出ボタンを1回押してから、確定の2回目を待つ時間 */
const EXIT_CONFIRM_MS = 2000;
/** 増援は配置済みの小隊と混ざらない番号を使う */
const WAVE_SQUAD = -1;
/** 前回の開始位置を覚えておくキー */
const LAST_SPAWN = 'lastSpawn';

const GUIDE: Record<TutorialStep, string> = {
  move: '左側を押さえて動かすと、移動できる',
  crate: '矢印の木箱に近づくと、自動で開く',
  fight: '右側を押さえて動かすと、狙って撃つ\n軽くタップすると、近くの敵を自動で狙う',
  reload: 'リロードボタンで、弾を込める',
  extract: '緑の脱出ゾーンへ。3秒とどまれば脱出成功',
};

/** 1フレームの間に、1体の敵へ当たった弾の合計 */
interface Hit {
  bullet: Bullet;
  damage: number;
  x: number;
  y: number;
}

export class RaidScene extends Phaser.Scene {
  private map!: MapData;
  private nav!: NavGrid;
  private raid!: RaidState;
  private loot!: LootField;
  private zone!: { x: number; y: number };
  private zoneGfx!: Phaser.GameObjects.Graphics;
  private heartbeat: Phaser.Sound.BaseSound | null = null;
  /** 揺れるカメラに映るもの / 画面に固定されるもの */
  private worldLayer!: Phaser.GameObjects.Layer;
  private uiLayer!: Phaser.GameObjects.Layer;
  private player!: Player;
  private enemies: Enemy[] = [];
  private enemyGroup!: Phaser.Physics.Arcade.Group;
  private bullets!: BulletSystem<Player | Enemy>;
  /** 弾が当たる相手(自機+生きている敵) */
  private targets: (Player | Enemy)[] = [];
  private readonly playerView: PlayerView = { x: 0, y: 0, hidden: false };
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
  /** タップ射撃のぶれ(ラジアン)。撃つまで照準が震えないよう、1発ごとに決め直す */
  private tapError = 0;
  private volley = 0;
  private readonly hits = new Map<Enemy, Hit>();
  private hitStopMs = 0;
  private nextSpotVoiceAt = 0;
  /** 出撃したレベルと、その内容(敵の編成・激しさ・物資の量) */
  private stage = 1;
  private plan!: LevelPlan;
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
    this.nextSpotVoiceAt = 0;
    this.committed = false;
    this.aimLineHideAt = 0;
    this.tapFire = new TapFire();
    this.holdTarget = null;
    this.hits.clear();
    this.cameras.main.setBackgroundColor('#0b0d10');
    this.worldLayer = this.add.layer();
    this.uiLayer = this.add.layer();

    this.map = new MapData(mapJson as RawMap);
    this.nav = new NavGrid(this.map);
    this.buildTilemap();
    const walls = this.buildWalls();

    this.physics.world.setBounds(0, 0, this.map.widthPx, this.map.heightPx);
    const save = loadSave();
    this.tutorial = data.tutorial ? new Tutorial() : null;
    Object.assign(this.facts, { movedPx: 0, cratesOpened: 0, kills: 0, reloaded: false } satisfies TutorialFacts);
    this.stage = data.tutorial ? 1 : save.stage;
    this.plan = levelPlan(this.stage);
    if (data.tutorial) this.plan.wave = [...TUTORIAL.wave];
    const setup = data.tutorial
      ? tutorialSetup(this.map)
      : rollSetup(this.map, this.plan.squads, this.registry.get(LAST_SPAWN) ?? null, Math.random);
    this.registry.set(LAST_SPAWN, setup.spawn);
    const spawn = this.map.tileCenter(setup.spawn);
    this.player = new Player(this, this.worldLayer, spawn.x, spawn.y, weaponAt(data.weapon, save.weapons[data.weapon]));
    // 壁ではなく、マップの中央を向いて始める
    this.player.facing = Math.atan2(this.map.heightPx / 2 - spawn.y, this.map.widthPx / 2 - spawn.x);
    this.spawnEnemies(setup.squads);
    // 倒して破棄した敵が衝突判定から自動で外れるよう、グループにまとめる
    this.enemyGroup = this.physics.add.group(this.enemies);
    this.physics.add.collider(this.player, walls);
    this.physics.add.collider(this.enemyGroup, walls);
    this.physics.add.collider(this.enemyGroup, this.enemyGroup);
    this.physics.add.collider(this.player, this.enemyGroup);
    // 押し合いは壁との衝突より後に計算されるので、混み合うと壁へ押し込まれる。最後に必ず壁から出す
    this.physics.world.on(Phaser.Physics.Arcade.Events.WORLD_STEP, this.keepOutOfWalls, this);

    this.targets = [this.player, ...this.enemies];
    this.bullets = new BulletSystem<Player | Enemy>(this.map, {
      onWall: (b, x, y) => this.onBulletWall(b, x, y),
      onHit: (b, target, x, y) => this.onBulletHit(b, target, x, y),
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
    this.heartbeat = createLoop(this, 'heartbeat');

    this.setupCameras();
    this.controls = new TouchControls(this, this.player.weapon.def.chargeMs > 0);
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
      this.heartbeat?.destroy();
      this.heartbeat = null;
    });
  }

  private keepOutOfWalls(): void {
    for (const { body } of this.targets) {
      if (!body.enable) continue;
      const p = { x: body.center.x, y: body.center.y };
      if (!this.map.pushOutOfWalls(p, body.halfWidth)) continue;
      body.position.x += p.x - body.center.x;
      body.position.y += p.y - body.center.y;
      body.updateCenter();
    }
  }

  private setupCameras(): void {
    const cam = this.cameras.main;
    const { overscrollX: ox, overscrollY: oy } = CAMERA;
    cam.setBounds(-ox, -oy, this.map.widthPx + ox * 2, this.map.heightPx + oy * 2);
    cam.startFollow(this.player, true, CAMERA.lerp, CAMERA.lerp);
    cam.setRoundPixels(true);

    // UI は別カメラに映す。同じカメラだと画面揺れでスティックまで揺れてしまう
    const uiCam = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    this.uiLayer.cameraFilter |= cam.id;
    this.worldLayer.cameraFilter |= uiCam.id;
  }

  private spawnEnemies(squads: RaidSetup['squads']): void {
    this.enemies = [];
    squads.forEach(({ at, members }, index) => {
      this.openTilesNear(at.tx, at.ty, members.length).forEach((p, i) => {
        this.enemies.push(new Enemy(this, this.worldLayer, members[i], p.x, p.y, index, this.map, this.nav, this.plan.threat));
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

  private buildTilemap(): void {
    const ts = WORLD.tileSize;
    const data: number[][] = this.map.tiles.map((row, ty) =>
      row.map((kind, tx) => {
        switch (kind) {
          case 'wall':
            return TILE_INDEX.wall;
          case 'bush':
            return TILE_INDEX.bush;
          default:
            return (tx + ty) % 2 === 0 ? TILE_INDEX.floorA : TILE_INDEX.floorB;
        }
      }),
    );
    const tilemap = this.make.tilemap({ data, tileWidth: ts, tileHeight: ts });
    const tileset = tilemap.addTilesetImage(TEX.tiles, TEX.tiles, ts, ts, 0, 0);
    if (!tileset) throw new Error('tileset missing');
    const ground = tilemap.createLayer(0, tileset, 0, 0);
    if (ground) this.worldLayer.add(ground);
  }

  /** 壁タイルを横に連結した矩形ごとに静的ボディを作る(見た目はタイルマップ側) */
  private buildWalls(): Phaser.Physics.Arcade.StaticGroup {
    const walls = this.physics.add.staticGroup();
    for (const r of this.map.wallRects()) {
      const zone = this.add.zone(r.x + r.w / 2, r.y + r.h / 2, r.w, r.h);
      walls.add(zone);
    }
    return walls;
  }

  /** 途中でやめるボタン。拾った物資を失うので、2回押して確定する */
  private addExitButton(): void {
    const btn = this.add
      .text(0, 12, '✕', {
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
    this.heartbeat?.stop();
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
    // 入力は時間停止中も読み続ける(指の動きを取りこぼさない)
    this.controls.update();
    this.hud.update();
    const c = this.controls.state;
    if (c.aimTap && this.player.alive && !this.raid.outcome) {
      const { def } = this.player.weapon;
      this.tapFire.start(this.nearestTarget(), def.tapShots);
      this.rollTapError();
    }
    if (c.aimRelease && this.player.alive && !this.raid.outcome) {
      // 狙っていた向きへ1発。連射間隔を待っている間に向きが変わらないよう、ここで決める
      this.player.facing = Math.atan2(c.aimY, c.aimX);
      this.tapFire.start(null, 1);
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
    if (this.player.alive && !this.raid.outcome) {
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

  /** 照準の向きを決める。タップ射撃中なら狙う方向を返す */
  private stepAim(time: number, dt: number, c: ControlState): number | null {
    const { tapFire, player } = this;
    this.holdTarget = c.aimHold && !tapFire.active ? this.nearestTarget() : null;
    if (c.aiming) {
      if (tapFire.active) {
        tapFire.cancel();
        player.weapon.cancelCharge();
      }
      this.aimAngle = Math.atan2(c.aimY, c.aimX);
      this.aimLineHideAt = time + CONTROLS.aimLineLingerMs;
      return null;
    }
    tapFire.step(dt);
    if (this.holdTarget) {
      this.aimAngle = this.leadAngle(this.holdTarget);
      this.aimLineHideAt = time + CONTROLS.aimLineLingerMs;
      return this.aimAngle;
    }
    if (!tapFire.active) return null;
    const { target } = tapFire;
    this.aimAngle = target ? this.leadAngle(target) + this.tapError : player.facing;
    this.aimLineHideAt = time + CONTROLS.aimLineLingerMs;
    return this.aimAngle;
  }

  private rollTapError(): void {
    this.tapError = Phaser.Math.DegToRad((Math.random() * 2 - 1) * this.player.weapon.def.tapError);
  }

  /** オートエイムで敵を狙う方向(ぶれを除く)。動きを見越すかは武器ごとに違う */
  private leadAngle(e: Enemy): number {
    const { x, y, weapon } = this.player;
    const { bulletSpeed, tapLeads } = weapon.def;
    // 弾が届くまでに相手が動く分を見越す
    const seconds = tapLeads ? Math.hypot(e.x - x, e.y - y) / bulletSpeed : 0;
    const dx = e.x + e.body.velocity.x * seconds - x;
    const dy = e.y + e.body.velocity.y * seconds - y;
    return Math.atan2(dy, dx);
  }

  /** 画面に見えていて、射程内で、壁に遮られていない最寄りの敵 */
  private nearestTarget(): Enemy | null {
    const { x, y, weapon } = this.player;
    const view = this.cameras.main.worldView;
    let best: Enemy | null = null;
    let bestDist = weapon.def.range;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - x, e.y - y) - e.hitRadius;
      if (d < bestDist && view.contains(e.x, e.y) && this.map.hasLineOfSight(x, y, e.x, e.y)) {
        best = e;
        bestDist = d;
      }
    }
    return best;
  }

  private stepRaid(dt: number): void {
    const inZone = Math.hypot(this.player.x - this.zone.x, this.player.y - this.zone.y) <= EXTRACT.radius;
    const e = this.raid.step(dt, inZone);

    if (e.warningStarted) {
      this.hud.startWarning();
      this.hud.showBanner('残り30秒 脱出しろ!', '#ff6a55');
      playSfx(this, 'alarm', { detune: 0 });
    } else if (e.warningBeep) {
      playSfx(this, 'warning', { detune: 0 });
    }
    if (e.waveCalled) this.callWave();
    // 3・2・1 と音程を上げて緊張感を出す
    if (e.extractTick) playSfx(this, 'extractTick', { detune: this.raid.extractProgress * 700 });

    if (this.heartbeat && this.raid.extracting !== this.heartbeat.isPlaying) {
      if (this.raid.extracting) this.heartbeat.play();
      else this.heartbeat.stop();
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

  /** 脱出を始めた自機を囲むように、増援を1回だけ呼ぶ */
  private callWave(): void {
    this.hud.showBanner('増援が来る! 持ちこたえろ', '#ffd84a');
    playSfx(this, 'alarm', { detune: 200 });
    this.waveSpots().forEach((p, i) => {
      const g = new Enemy(this, this.worldLayer, this.plan.wave[i], p.x, p.y, WAVE_SQUAD, this.map, this.nav, this.plan.threat);
      this.enemies.push(g);
      this.targets.push(g);
      this.enemyGroup.add(g);
      g.brain.facing = Math.atan2(this.player.y - p.y, this.player.x - p.x);
      g.brain.alertTo(this.player.x, this.player.y);
      this.fx.arrival(p.x, p.y);
    });
  }

  /** 自機から適度に離れ、歩いて来られる床を選ぶ。撃ち合いになるよう見通せる場所を優先する */
  private waveSpots(): { x: number; y: number }[] {
    const { x: px, y: py } = this.player;
    const spots: { x: number; y: number; seen: boolean }[] = [];
    for (let ty = 0; ty < this.map.height; ty++) {
      for (let tx = 0; tx < this.map.width; tx++) {
        const p = this.map.tileCenter({ tx, ty });
        const d = Math.hypot(p.x - px, p.y - py);
        if (d < EXTRACT.waveMinDist || d > EXTRACT.waveMaxDist || this.map.isWall(tx, ty)) continue;
        spots.push({ ...p, seen: this.map.hasLineOfSight(p.x, p.y, px, py) });
      }
    }
    Phaser.Utils.Array.Shuffle(spots);
    spots.sort((a, b) => Number(b.seen) - Number(a.seen));

    const picked: { x: number; y: number }[] = [];
    for (const s of spots) {
      if (picked.length === this.plan.wave.length) break;
      const spaced = picked.every((o) => Math.hypot(o.x - s.x, o.y - s.y) >= EXTRACT.waveSpacing);
      // 経路探索は重いので、実際に使う候補だけ調べる
      if (spaced && this.nav.findPath(s, this.player).length > 0) picked.push(s);
    }
    return picked;
  }

  private stepTutorial(dt: number, c: ControlState): void {
    const { tutorial, facts, player } = this;
    if (!tutorial || this.raid.outcome) return;
    const { weapon } = player;
    facts.movedPx += (PLAYER.speed * c.moveMag * dt) / 1000;
    facts.kills = this.raid.kills;
    facts.reloaded = weapon.reloading || weapon.ammo === weapon.def.magazine;
    if (!tutorial.step(facts)) return;
    this.hud.setGuide(GUIDE[tutorial.current]);
    playSfx(this, 'extractTick', { detune: 500 });
  }

  /** チュートリアルで次に向かう場所 */
  private guideTarget(): { x: number; y: number } | null {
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
    const r = weapon.step(dt, { firing: c.firing, autoFire: this.tapFire.active, holding: c.aimHold || (c.aiming && weapon.def.chargeMs > 0), moving: c.moveMag > 0 });
    for (let i = 0; i < r.shots; i++) this.playerShoot(r.power);
    this.tapFire.onShots(r.shots);
    if (r.shots > 0) this.rollTapError();

    if (r.chargeStarted) playSfx(this, 'charge', { detune: 0 });

    if (r.dryFire) {
      this.tapFire.cancel();
      playSfx(this, 'empty');
      this.hud.showBanner('弾切れ 敵か箱から補充', '#ff6a55', 700);
    }
    if (r.reloadStarted) playSfx(this, 'reloadStart');
    if (r.shellLoaded) playSfx(this, 'shell');
    if (r.reloadFinished) playSfx(this, 'reloadEnd');
  }

  /** power は威力の倍率。ため切らずに撃つと 1 未満になる */
  private playerShoot(power: number): void {
    const p = this.player;
    const { weapon } = p;
    const { def } = weapon;
    this.volley++;
    for (let i = 0; i < def.pellets; i++) {
      const angle = p.facing + weapon.aimOffset(i, Math.random);
      this.bullets.spawn({
        team: 'player',
        x: p.x,
        y: p.y,
        dx: Math.cos(angle),
        dy: Math.sin(angle),
        speed: def.bulletSpeed,
        radius: BULLET.playerRadius,
        damage: def.damage * power,
        range: def.range,
        pierces: def.pierces,
        volley: this.volley,
        barrel: def.barrel,
        tail: BULLET.playerTracer,
      });
    }
    weapon.recoil();
    p.onFired();
    this.fx.shot(p.x, p.y, p.facing, { barrel: def.barrel, flash: def.flash, casing: true });
    this.fx.shake(def.shake);
    playSfx(this, SHOT_SFX[def.id]);

    if (def.noiseRange > 0) {
      this.fx.ping(p.x, p.y, def.noiseRange);
      for (const e of this.enemies) {
        if (Math.hypot(e.x - p.x, e.y - p.y) <= def.noiseRange) e.brain.alertTo(p.x, p.y);
      }
    }
  }

  private stepEnemies(dt: number): void {
    const view = this.playerView;
    view.x = this.player.x;
    view.y = this.player.y;
    view.hidden = !this.player.alive || this.raid.outcome !== null || this.player.concealed;

    for (const e of this.enemies) {
      const intent = e.step(dt, view);
      if (intent.spotted) {
        this.fx.spotted(e.x, e.y);
        this.spotVoice(e);
        this.alertSquad(e);
      }
      switch (intent.action) {
        case 'shoot':
          this.enemyShoot(e, intent.angle);
          break;
        case 'aim':
          this.playAt('laser', e.x, e.y, { detune: 0 });
          break;
        case 'charge':
          this.playAt('rusherCry', e.x, e.y);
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

  private enemyShoot(e: Enemy, angle: number): void {
    const sniper = e.kind === 'marksman';
    const gun = sniper ? MARKSMAN : GRUNT;
    this.bullets.spawn({
      team: 'enemy',
      x: e.x,
      y: e.y,
      dx: Math.cos(angle),
      dy: Math.sin(angle),
      speed: gun.bulletSpeed,
      radius: BULLET.enemyRadius,
      damage: gun.damage * this.plan.threat.damage,
      range: gun.range,
      pierces: false,
      volley: 0,
      barrel: BULLET.enemyBarrel,
      tail: sniper ? BULLET.sniperTracer : BULLET.enemyTracer,
    });
    this.fx.shot(e.x, e.y, angle, { barrel: BULLET.enemyBarrel, flash: sniper ? 1.2 : 0.75, casing: false });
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

  private onBulletHit(b: Bullet, target: Player | Enemy, x: number, y: number): void {
    if (target instanceof Player) {
      this.hurtPlayer(b.damage, x, y, b.dx, b.dy);
      return;
    }
    target.takeDamage(b.damage, b.dx, b.dy);
    const hit = this.hits.get(target);
    if (hit) hit.damage += b.damage;
    else this.hits.set(target, { bullet: b, damage: b.damage, x, y });
  }

  /** 同じフレームに当たった弾をまとめて、敵1体につき1回だけ演出する(散弾で音や数字が重ならないように) */
  private resolveHits(): void {
    for (const [e, hit] of this.hits) {
      if (!e.alive) {
        this.killEnemy(e, hit);
        continue;
      }
      const { bullet: b, x, y, damage } = hit;
      this.fx.enemyHit(e, b.volley, x, y, b.dx, b.dy, damage);
      playSfx(this, 'hit');
      this.alertSquad(e);
    }
    this.hits.clear();
  }

  private killEnemy(e: Enemy, { bullet: b, x, y, damage }: Hit): void {
    this.raid.kills++;
    this.alertSquad(e);
    this.enemies = this.enemies.filter((o) => o !== e);
    this.targets = [this.player, ...this.enemies];
    this.fx.enemyKilled(e, b.volley, x, y, b.dx, b.dy, damage);
    this.fx.shake(FEEL.shakeKill);
    this.hud.setCounter('kills', this.raid.kills);
    this.loot.scatter(e.x, e.y, rollLoot(e.kind, this.player.weapon.def.magazine, this.plan.scrap, Math.random));
    playSfx(this, 'kill');
    this.playAt(VOICE_SFX[e.kind].die, e.x, e.y, { delay: SOUND.dieVoiceDelay });
    e.die(b.dx, b.dy);
    this.hitStopMs = FEEL.hitStopKillMs;
    this.physics.world.pause();
  }

  private hurtPlayer(damage: number, x: number, y: number, dx: number, dy: number): void {
    // 脱出が決まった後の攻撃や、同じフレームの追い打ちでは倒れない
    if (this.raid.outcome || !this.player.alive) return;
    this.player.takeDamage(this.tutorial ? damage * TUTORIAL.damageTaken : damage);
    this.fx.playerHit(x, y, dx, dy);
    this.hud.flashHurt();
    playSfx(this, 'hurt');
    if (this.player.alive) {
      this.fx.shake(FEEL.shakeHurt);
      return;
    }
    this.fx.shake(FEEL.shakeDeath);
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

  /** 発見の声。小隊が同時に気づいても、声は1人分だけにする */
  private spotVoice(e: Enemy): void {
    const { spot } = VOICE_SFX[e.kind];
    if (!spot || this.time.now < this.nextSpotVoiceAt) return;
    this.nextSpotVoiceAt = this.time.now + SOUND.spotVoiceGapMs;
    this.playAt(spot, e.x, e.y);
  }

  /** 照準・移動方向に少しカメラを先行させて見通しを良くする */
  private updateCameraLead(c: ControlState): void {
    const cam = this.cameras.main;
    let ox = 0;
    let oy = 0;
    if (c.aiming) {
      ox += c.aimX * CAMERA.aimLead;
      oy += c.aimY * CAMERA.aimLead;
    }
    ox += c.moveX * c.moveMag * CAMERA.moveLead;
    oy += c.moveY * c.moveMag * CAMERA.moveLead;
    cam.setFollowOffset(-ox, -oy);
  }

  private drawOverlays(time: number): void {
    this.player.syncGun();
    this.drawAimLine(time);
    this.drawLasers(time);
    this.drawZone(time);
    this.fx.drawBullets(this.bullets.bullets);
    this.drawBars();
  }

  private drawZone(time: number): void {
    const { x, y } = this.zone;
    const pulse = 0.5 + 0.5 * Math.sin(time / 260);
    const g = this.zoneGfx;
    g.clear();
    g.fillStyle(0x3fdc7a, 0.12 + 0.08 * pulse).fillCircle(x, y, EXTRACT.radius);
    g.lineStyle(3, 0x5fe08a, 0.5 + 0.4 * pulse).strokeCircle(x, y, EXTRACT.radius);
    drawArc(g, x, y, EXTRACT.radius - 8, this.raid.extractProgress, 0xd8ffe5, 8);
  }

  private drawAimLine(time: number): void {
    const g = this.aimLine;
    g.clear();
    if (time > this.aimLineHideAt || !this.player.alive) return;

    const { x, y, weapon } = this.player;
    const { aimAngle } = this;
    const hit = this.map.raycastWall(x, y, Math.cos(aimAngle), Math.sin(aimAngle), CONTROLS.aimLineLength);

    // 反動で広がった拡散の幅。連射で開き、離すと閉じる
    const half = (weapon.spread * Math.PI) / 360;
    g.lineStyle(1.5, 0xffffff, 0.28);
    for (const a of [aimAngle - half, aimAngle + half]) {
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const end = this.map.raycastWall(x, y, dx, dy, CONTROLS.aimLineLength);
      g.lineBetween(x + dx * weapon.def.barrel, y + dy * weapon.def.barrel, end.x, end.y);
    }

    g.lineStyle(2, 0xffffff, 0.9).lineBetween(x, y, hit.x, hit.y);
    if (hit.hit) g.fillStyle(0xffffff, 0.9).fillCircle(hit.x, hit.y, 3);

    // タップ射撃で狙っている相手
    const target = this.tapFire.target ?? this.holdTarget;
    if (target) g.lineStyle(3, 0xffd84a, 0.95).strokeCircle(target.x, target.y, target.hitRadius + 9);
  }

  /** 狙撃の予告線。発砲が近いほど太く濃くなり、狙いが固定されると白く点滅する */
  private drawLasers(time: number): void {
    const g = this.lasers;
    g.clear();
    for (const e of this.enemies) {
      const { laser } = e.brain;
      if (!laser) continue;
      const end = this.map.raycastWall(e.x, e.y, Math.cos(laser.angle), Math.sin(laser.angle), MARKSMAN.range);
      const blink = laser.locked && Math.floor(time / 45) % 2 === 0;
      g.lineStyle(1.5 + laser.progress * 2.5, blink ? 0xffffff : 0xff3b30, 0.35 + laser.progress * 0.6);
      g.lineBetween(e.x, e.y, end.x, end.y);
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
      const y = e.y - e.def.radius - 12;
      g.fillStyle(0x000000, 0.6).fillRect(x - 1, y - 1, 34, 6);
      g.fillStyle(0xff6a55).fillRect(x, y, 32 * (e.hp / e.def.hp), 4);
    }
    for (const c of this.loot.crates) {
      if (c.progress > 0) drawArc(g, c.x, c.y, 32, c.progress, 0xf2d15a, 5);
    }
    const { weapon, alive, x, y } = this.player;
    const goal = alive && !this.raid.outcome ? this.guideTarget() : null;
    if (goal && Math.hypot(goal.x - x, goal.y - y) > TUTORIAL.arrowHideWithin) this.drawArrow(g, Math.atan2(goal.y - y, goal.x - x));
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
