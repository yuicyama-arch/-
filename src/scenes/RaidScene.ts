import Phaser from 'phaser';
import { createLoop, playSfx } from '../audio/sfx';
import { BULLET, CAMERA, CONTROLS, EXTRACT, FEEL, GRUNT, PLAYER, RAID, SOUND, WEAPONS, WORLD } from '../config/balance';
import mapJson from '../data/map01.json';
import { Grunt } from '../entities/Grunt';
import { Player } from '../entities/Player';
import { CombatFx } from '../fx/CombatFx';
import { TouchControls, type ControlState } from '../input/TouchControls';
import { BulletSystem, type Bullet } from '../logic/Bullets';
import type { PlayerView } from '../logic/GruntBrain';
import { rollLoot, type LootDrop } from '../logic/Loot';
import { NavGrid } from '../logic/NavGrid';
import { RaidState, type Outcome } from '../logic/RaidState';
import { commitRun } from '../meta/Save';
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
  private grunts: Grunt[] = [];
  private gruntGroup!: Phaser.Physics.Arcade.Group;
  private bullets!: BulletSystem<Player | Grunt>;
  /** 弾が当たる相手(自機+生きている敵) */
  private targets: (Player | Grunt)[] = [];
  private readonly playerView: PlayerView = { x: 0, y: 0, hidden: false };
  private controls!: TouchControls;
  private fx!: CombatFx;
  private hud!: Hud;
  private aimLine!: Phaser.GameObjects.Graphics;
  private bars!: Phaser.GameObjects.Graphics;
  private aimLineHideAt = 0;
  private hitStopMs = 0;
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
    this.cameras.main.setBackgroundColor('#0b0d10');
    this.worldLayer = this.add.layer();
    this.uiLayer = this.add.layer();

    this.map = new MapData(mapJson as RawMap);
    this.nav = new NavGrid(this.map);
    this.buildTilemap();
    const walls = this.buildWalls();

    this.physics.world.setBounds(0, 0, this.map.widthPx, this.map.heightPx);
    const spawn = this.map.tileCenter(this.map.spawn);
    this.player = new Player(this, this.worldLayer, spawn.x, spawn.y, WEAPONS[data.weapon]);
    this.spawnGrunts();
    // 倒して破棄した敵が衝突判定から自動で外れるよう、グループにまとめる
    this.gruntGroup = this.physics.add.group(this.grunts);
    this.physics.add.collider(this.player, walls);
    this.physics.add.collider(this.gruntGroup, walls);
    this.physics.add.collider(this.gruntGroup, this.gruntGroup);
    this.physics.add.collider(this.player, this.gruntGroup);

    this.targets = [this.player, ...this.grunts];
    this.bullets = new BulletSystem<Player | Grunt>(this.map, {
      onWall: (b, x, y) => this.onBulletWall(b, x, y),
      onHit: (b, target, x, y) => this.onBulletHit(b, target, x, y),
    });

    this.aimLine = this.add.graphics().setDepth(9);
    this.bars = this.add.graphics().setDepth(15);
    this.worldLayer.add([this.aimLine, this.bars]);
    this.fx = new CombatFx(this, this.worldLayer);

    this.loot = new LootField(this, this.worldLayer, this.map, {
      onOpen: (crate) => this.onCrateOpen(crate),
      onCollect: (drop, x, y) => this.onCollect(drop, x, y),
    });
    // 脱出ゾーンは候補から1箇所だけが有効になる
    this.zone = this.map.tileCenter(Phaser.Utils.Array.GetRandom([...this.map.extracts]));
    this.zoneGfx = this.add.graphics().setDepth(1);
    this.worldLayer.add(this.zoneGfx);
    this.heartbeat = createLoop(this, 'heartbeat');

    this.setupCameras();
    this.controls = new TouchControls(this);
    this.hud = new Hud(this, this.uiLayer, { controls: this.controls, player: this.player, raid: this.raid, map: this.map, zone: this.zone });

    this.addExitButton();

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

  private spawnGrunts(): void {
    this.grunts = [];
    this.map.squads.forEach((squad, index) => {
      for (const p of this.openTilesNear(squad.tx, squad.ty, squad.count)) {
        this.grunts.push(new Grunt(this, this.worldLayer, p.x, p.y, index, this.map, this.nav));
      }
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
      btn.setText('もう一度押すと撤退(物資は没収)').setColor('#ff6a55');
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
    const stash = commitRun(outcome === 'extracted' ? raid.loot : null);
    const data: ResultData = {
      outcome,
      elapsedMs: raid.elapsedMs,
      kills: raid.kills,
      loot: { ...raid.loot },
      stash: { scrap: stash.scrap, blueprint: stash.blueprint },
      weapon: this.player.weapon.def.id,
    };
    this.time.delayedCall(delayMs, () => this.scene.start('Result', data));
  }

  update(time: number, delta: number): void {
    // 入力は時間停止中も読み続ける(指の動きを取りこぼさない)
    this.controls.update();
    this.hud.update(time);
    const c = this.controls.state;
    if (c.aiming) this.aimLineHideAt = time + CONTROLS.aimLineLingerMs;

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
      this.player.applyControls(c);
      this.player.setInBush(this.map.isBushAt(this.player.x, this.player.y));
      this.player.tick(dt);
      this.stepWeapon(dt, c);
      this.updateCameraLead(c);
      this.loot.step(dt, this.player.x, this.player.y);
      this.stepRaid(dt);
    }
    this.stepGrunts(dt);
    this.bullets.step(dt, this.targets);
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
    for (const p of this.waveSpots()) {
      const g = new Grunt(this, this.worldLayer, p.x, p.y, WAVE_SQUAD, this.map, this.nav);
      this.grunts.push(g);
      this.targets.push(g);
      this.gruntGroup.add(g);
      g.brain.facing = Math.atan2(this.player.y - p.y, this.player.x - p.x);
      g.brain.alertTo(this.player.x, this.player.y);
      this.fx.arrival(p.x, p.y);
    }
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
      if (picked.length === EXTRACT.waveCount) break;
      const spaced = picked.every((o) => Math.hypot(o.x - s.x, o.y - s.y) >= EXTRACT.waveSpacing);
      // 経路探索は重いので、実際に使う候補だけ調べる
      if (spaced && this.nav.findPath(s, this.player).length > 0) picked.push(s);
    }
    return picked;
  }

  private onCrateOpen(crate: Crate): void {
    playSfx(this, 'crateOpen');
    this.loot.scatter(crate.x, crate.y, rollLoot(crate.kind, this.player.weapon.def.magazine, Math.random));
  }

  private onCollect(drop: LootDrop, x: number, y: number): void {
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
    playSfx(this, 'pickup');
  }

  private stepWeapon(dt: number, c: ControlState): void {
    const p = this.player;
    const r = p.weapon.step(dt, c.firing);
    for (let i = 0; i < r.shots; i++) {
      const { def } = p.weapon;
      const angle = p.facing + p.weapon.nextShotOffset(Math.random);
      this.bullets.spawn({
        team: 'player',
        x: p.x,
        y: p.y,
        dx: Math.cos(angle),
        dy: Math.sin(angle),
        speed: BULLET.playerSpeed,
        radius: BULLET.playerRadius,
        damage: def.damage,
        range: def.range,
      });
      p.onFired();
      this.fx.shot(p.x, p.y, p.facing, true);
      this.fx.shake(FEEL.shakeFire);
      playSfx(this, 'shotAr');
    }
    if (r.dryFire) {
      playSfx(this, 'empty');
      this.hud.showBanner('弾切れ 敵か箱から補充', '#ff6a55', 700);
    }
    if (r.reloadStarted) playSfx(this, 'reloadStart');
    if (r.reloadFinished) playSfx(this, 'reloadEnd');
  }

  private stepGrunts(dt: number): void {
    const view = this.playerView;
    view.x = this.player.x;
    view.y = this.player.y;
    view.hidden = !this.player.alive || this.raid.outcome !== null || this.player.concealed;

    for (const g of this.grunts) {
      const intent = g.step(dt, view);
      if (intent.spotted) {
        this.fx.spotted(g.x, g.y);
        this.alertSquad(g);
      }
      if (intent.shoot) this.gruntShoot(g);
    }
  }

  private gruntShoot(g: Grunt): void {
    const p = this.player;
    const half = (GRUNT.spread * Math.PI) / 360;
    const angle = Math.atan2(p.y - g.y, p.x - g.x) + (Math.random() * 2 - 1) * half;
    this.bullets.spawn({
      team: 'enemy',
      x: g.x,
      y: g.y,
      dx: Math.cos(angle),
      dy: Math.sin(angle),
      speed: GRUNT.bulletSpeed,
      radius: BULLET.enemyRadius,
      damage: GRUNT.damage,
      range: GRUNT.range,
    });
    this.fx.shot(g.x, g.y, angle, false);
    playSfx(this, 'shotEnemy', { gain: this.nearness(g.x, g.y) });
  }

  /** 発見者と同じ小隊に、自機の位置を伝える */
  private alertSquad(from: Grunt): void {
    for (const g of this.grunts) {
      if (g.squad === from.squad) g.brain.alertTo(this.player.x, this.player.y);
    }
  }

  private onBulletWall(b: Bullet, x: number, y: number): void {
    this.fx.wallHit(x, y, b.dx, b.dy);
    playSfx(this, 'wall', { gain: this.nearness(x, y) });
  }

  private onBulletHit(b: Bullet, target: Player | Grunt, x: number, y: number): void {
    if (target instanceof Player) {
      this.hurtPlayer(b, x, y);
      return;
    }
    target.takeDamage(b.damage, b.dx, b.dy);
    if (!target.alive) {
      this.killGrunt(target, b, x, y);
      return;
    }
    this.fx.enemyHit(x, y, b.dx, b.dy, b.damage);
    playSfx(this, 'hit');
    this.alertSquad(target);
  }

  private killGrunt(g: Grunt, b: Bullet, x: number, y: number): void {
    this.raid.kills++;
    this.alertSquad(g);
    this.grunts = this.grunts.filter((o) => o !== g);
    this.targets = [this.player, ...this.grunts];
    this.fx.enemyKilled(x, y, b.dx, b.dy, b.damage);
    this.fx.shake(FEEL.shakeKill);
    this.hud.setCounter('kills', this.raid.kills);
    this.loot.scatter(g.x, g.y, rollLoot('grunt', this.player.weapon.def.magazine, Math.random));
    playSfx(this, 'kill');
    g.die(b.dx, b.dy);
    this.hitStopMs = FEEL.hitStopKillMs;
    this.physics.world.pause();
  }

  private hurtPlayer(b: Bullet, x: number, y: number): void {
    // 脱出が決まった後に飛んできた弾では倒れない
    if (this.raid.outcome) return;
    this.player.takeDamage(b.damage);
    this.fx.playerHit(x, y, b.dx, b.dy);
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

  /** 自機に近いほど 1、聞こえない距離で 0 */
  private nearness(x: number, y: number): number {
    return Math.max(0, 1 - Math.hypot(x - this.player.x, y - this.player.y) / SOUND.hearRange);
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

    const { x, y, facing, weapon } = this.player;
    const { aimX, aimY } = this.controls.state;
    const hit = this.map.raycastWall(x, y, aimX, aimY, CONTROLS.aimLineLength);

    // 反動で広がった拡散の幅。連射で開き、離すと閉じる
    const half = (weapon.spread * Math.PI) / 360;
    g.lineStyle(1.5, 0xffffff, 0.28);
    for (const a of [facing - half, facing + half]) {
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const end = this.map.raycastWall(x, y, dx, dy, CONTROLS.aimLineLength);
      g.lineBetween(x + dx * BULLET.muzzleOffset, y + dy * BULLET.muzzleOffset, end.x, end.y);
    }

    g.lineStyle(2, 0xffffff, 0.9).lineBetween(x, y, hit.x, hit.y);
    if (hit.hit) g.fillStyle(0xffffff, 0.9).fillCircle(hit.x, hit.y, 3);
  }

  /** 傷ついた敵の体力と、箱・リロードの進み具合 */
  private drawBars(): void {
    const g = this.bars;
    g.clear();
    for (const e of this.grunts) {
      if (e.hp >= GRUNT.hp) continue;
      const x = e.x - 16;
      const y = e.y - GRUNT.radius - 12;
      g.fillStyle(0x000000, 0.6).fillRect(x - 1, y - 1, 34, 6);
      g.fillStyle(0xff6a55).fillRect(x, y, 32 * (e.hp / GRUNT.hp), 4);
    }
    for (const c of this.loot.crates) {
      if (c.progress > 0) drawArc(g, c.x, c.y, 32, c.progress, 0xf2d15a, 5);
    }
    const { weapon, alive, x, y } = this.player;
    if (alive && weapon.reloading) {
      g.lineStyle(4, 0x000000, 0.45).strokeCircle(x, y, 28);
      drawArc(g, x, y, 28, weapon.reloadProgress, 0xf2b532, 4);
    }
  }
}
