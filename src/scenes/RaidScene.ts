import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { BULLET, CAMERA, CONTROLS, FEEL, GRUNT, PLAYER, SOUND, WEAPONS, WORLD } from '../config/balance';
import mapJson from '../data/map01.json';
import { Grunt } from '../entities/Grunt';
import { Player } from '../entities/Player';
import { CombatFx } from '../fx/CombatFx';
import { TouchControls, type ControlState } from '../input/TouchControls';
import { BulletSystem, type Bullet } from '../logic/Bullets';
import type { PlayerView } from '../logic/GruntBrain';
import { NavGrid } from '../logic/NavGrid';
import { drawArc, Hud } from '../ui/Hud';
import { MapData, type RawMap } from '../world/MapData';
import { TEX, TILE_INDEX } from '../world/Textures';
import type { RaidStartData } from './LoadoutScene';
import type { ResultData } from './ResultScene';

/** 1フレームで進める時間の上限。タブ復帰などで一気に進むのを防ぐ */
const MAX_STEP_MS = 50;

export class RaidScene extends Phaser.Scene {
  private map!: MapData;
  /** 揺れるカメラに映るもの / 画面に固定されるもの */
  private worldLayer!: Phaser.GameObjects.Layer;
  private uiLayer!: Phaser.GameObjects.Layer;
  private player!: Player;
  private grunts: Grunt[] = [];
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
  private startedAt = 0;
  private hitStopMs = 0;
  private kills = 0;

  constructor() {
    super('Raid');
  }

  create(data: RaidStartData): void {
    this.startedAt = this.time.now;
    this.hitStopMs = 0;
    this.kills = 0;
    this.aimLineHideAt = 0;
    this.cameras.main.setBackgroundColor('#0b0d10');
    this.worldLayer = this.add.layer();
    this.uiLayer = this.add.layer();

    this.map = new MapData(mapJson as RawMap);
    this.buildTilemap();
    const walls = this.buildWalls();

    this.physics.world.setBounds(0, 0, this.map.widthPx, this.map.heightPx);
    const spawn = this.map.tileCenter(this.map.spawn);
    this.player = new Player(this, this.worldLayer, spawn.x, spawn.y, WEAPONS[data.weapon]);
    this.spawnGrunts();
    // 倒して破棄した敵が衝突判定から自動で外れるよう、グループにまとめる
    const gruntGroup = this.physics.add.group(this.grunts);
    this.physics.add.collider(this.player, walls);
    this.physics.add.collider(gruntGroup, walls);
    this.physics.add.collider(gruntGroup, gruntGroup);
    this.physics.add.collider(this.player, gruntGroup);

    this.targets = [this.player, ...this.grunts];
    this.bullets = new BulletSystem<Player | Grunt>(this.map, {
      onWall: (b, x, y) => this.onBulletWall(b, x, y),
      onHit: (b, target, x, y) => this.onBulletHit(b, target, x, y),
    });

    this.aimLine = this.add.graphics().setDepth(9);
    this.bars = this.add.graphics().setDepth(15);
    this.worldLayer.add([this.aimLine, this.bars]);
    this.fx = new CombatFx(this, this.worldLayer);

    this.setupCameras();
    this.controls = new TouchControls(this);
    this.hud = new Hud(this, this.uiLayer, this.controls, this.player);

    // 開発用: 右上の小さな退出ボタン(M3 でポーズ/リザルト導線に置き換え)
    this.addExitButton();

    // キーボードでの確認用
    this.input.keyboard?.on('keydown-R', () => this.player.weapon.requestReload());

    // 物理の移動が反映された後に描くと、照準線や銃が自機から1フレーム遅れない
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, this.drawOverlays, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.POST_UPDATE, this.drawOverlays, this);
    });
  }

  private setupCameras(): void {
    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.map.widthPx, this.map.heightPx);
    cam.startFollow(this.player, true, CAMERA.lerp, CAMERA.lerp);
    cam.setRoundPixels(true);

    // UI は別カメラに映す。同じカメラだと画面揺れでスティックまで揺れてしまう
    const uiCam = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    this.uiLayer.cameraFilter |= cam.id;
    this.worldLayer.cameraFilter |= uiCam.id;
  }

  private spawnGrunts(): void {
    const nav = new NavGrid(this.map);
    this.grunts = [];
    this.map.squads.forEach((squad, index) => {
      for (const p of this.openTilesNear(squad.tx, squad.ty, squad.count)) {
        this.grunts.push(new Grunt(this, this.worldLayer, p.x, p.y, index, this.map, nav));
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

  private addExitButton(): void {
    const btn = this.add
      .text(this.scale.width - 10, 8, '✕', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '18px',
        color: '#9aa4b2',
        backgroundColor: '#00000055',
        padding: { x: 10, y: 4 },
      })
      .setOrigin(1, 0)
      .setDepth(6)
      .setInteractive();
    this.uiLayer.add(btn);
    // 右スティックと競合しないよう、ボタン上の pointerdown は伝播を止める
    btn.on(Phaser.Input.Events.POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      this.finish('exit');
    });
    const place = () => btn.setPosition(this.scale.width - 10, 8);
    this.scale.on(Phaser.Scale.Events.RESIZE, place);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, place));
  }

  private finish(reason: ResultData['reason']): void {
    const data: ResultData = { reason, elapsedMs: this.time.now - this.startedAt, kills: this.kills };
    this.scene.start('Result', data);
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
    if (this.player.alive) {
      this.player.applyControls(c);
      this.player.setInBush(this.map.isBushAt(this.player.x, this.player.y));
      this.player.tick(dt);
      this.stepWeapon(dt, c);
      this.updateCameraLead(c);
    }
    this.stepGrunts(dt);
    this.bullets.step(dt, this.targets);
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
    if (r.reloadStarted) playSfx(this, 'reloadStart');
    if (r.reloadFinished) playSfx(this, 'reloadEnd');
  }

  private stepGrunts(dt: number): void {
    const view = this.playerView;
    view.x = this.player.x;
    view.y = this.player.y;
    view.hidden = !this.player.alive || this.player.concealed;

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
    playSfx(this, 'shotEnemy', this.nearness(g.x, g.y));
  }

  /** 発見者と同じ小隊に、自機の位置を伝える */
  private alertSquad(from: Grunt): void {
    for (const g of this.grunts) {
      if (g.squad === from.squad) g.brain.alertTo(this.player.x, this.player.y);
    }
  }

  private onBulletWall(b: Bullet, x: number, y: number): void {
    this.fx.wallHit(x, y, b.dx, b.dy);
    playSfx(this, 'wall', this.nearness(x, y));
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
    this.kills++;
    this.alertSquad(g);
    this.grunts = this.grunts.filter((o) => o !== g);
    this.targets = [this.player, ...this.grunts];
    this.fx.enemyKilled(x, y, b.dx, b.dy, b.damage);
    this.fx.shake(FEEL.shakeKill);
    this.hud.setKills(this.kills);
    playSfx(this, 'kill');
    g.die(b.dx, b.dy);
    this.hitStopMs = FEEL.hitStopKillMs;
    this.physics.world.pause();
  }

  private hurtPlayer(b: Bullet, x: number, y: number): void {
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
    this.time.delayedCall(PLAYER.deathDelayMs, () => this.finish('dead'));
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
    this.fx.drawBullets(this.bullets.bullets);
    this.drawBars();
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

  /** 傷ついた敵の体力と、自機を囲むリロードの進み具合 */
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
    const { weapon, alive, x, y } = this.player;
    if (alive && weapon.reloading) {
      g.lineStyle(4, 0x000000, 0.45).strokeCircle(x, y, 28);
      drawArc(g, x, y, 28, weapon.reloadProgress, 0xf2b532, 4);
    }
  }
}
