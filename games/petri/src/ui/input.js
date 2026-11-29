// Ввод: свайп от своей клетки (цепь через свои клетки) к цели, тап — радиальное меню, выбор цели способности.
export class Input {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.chain = [];
    this.target = null;
    this.pointer = null;
    this.hover = null;
    this.pressed = null;
    this.down = null;
    this.pid = null;
    el.addEventListener('pointerdown', (e) => this.onDown(e));
    el.addEventListener('pointermove', (e) => this.onMove(e));
    el.addEventListener('pointerup', (e) => this.onUp(e));
    el.addEventListener('pointercancel', (e) => { if (e.pointerId === this.pid) this.reset(); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  reset() { this.chain = []; this.target = null; this.pressed = null; this.down = null; this.pid = null; this.pointer = null; this.aiming = false; this.speed = 0; this.lastMove = null; }

  pos(e) { const r = this.el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  // ближайшая клетка в радиусе касания (≥ 40 css px)
  cellAt(x, y, own = null) {
    const app = this.app;
    const v = app.view, sim = app.sim, scene = app.scene;
    if (!sim) return null;
    let best = null, bd = Infinity;
    for (const c of sim.cells) {
      if (own === true && c.owner !== app.player) continue;
      const b = scene.bodies[c.id];
      const dx = v.sx(c.x) - x, dy = v.sy(c.y) - y;
      const d = Math.hypot(dx, dy);
      const R = Math.max(40, b.R * v.scale + 16);
      if (d < R && d < bd) { bd = d; best = c; }
    }
    return best;
  }

  onDown(e) {
    const app = this.app;
    app.audio.unlock();
    if (app.screen === 'pause') { app.resume(); return; }
    if (app.screen !== 'game' || app.sim.result) return;
    if (this.pid !== null && this.pid !== e.pointerId) return;
    this.pid = e.pointerId;
    try { this.el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const p = this.pos(e);
    this.pointer = p; this.hover = p;
    // радиальное меню
    const hit = app.overlay.hitRadial(app, p.x, p.y);
    if (hit !== undefined) {
      app.overlay.closeRadial();
      if (hit) {
        if (hit.kind) app.upgrade(app.overlay.radial ? app.overlay.radial.cell : null, hit.kind);
        this.pid = null;
        return;
      }
      // касание мимо пунктов — меню закрывается, а жест продолжается как обычный (свайп не «съедается»)
    }
    // режим способности: антибиотик прицеливается перетаскиванием и падает при отпускании
    if (app.abilityMode === 'antibiotic') {
      this.aiming = true;
      this.down = { x: p.x, y: p.y, t: performance.now(), cell: null, moved: false };
      return;
    }
    if (app.abilityMode) {
      app.useAbilityAt(p.x, p.y, this.cellAt(p.x, p.y));
      this.pid = null;
      return;
    }
    const c = this.cellAt(p.x, p.y);
    this.down = { x: p.x, y: p.y, t: performance.now(), cell: c ? c.id : null, moved: false };
    if (c && c.owner === app.player) {
      this.chain = [c.id];
      this.pressed = c.id;
      const b = app.scene.bodies[c.id];
      b.impulse(Math.atan2(app.view.wy(p.y) - b.y, app.view.wx(p.x) - b.x), -22, 0.4);
      app.haptic(8);
    } else if (c) {
      const b = app.scene.bodies[c.id];
      b.impulse(Math.atan2(app.view.wy(p.y) - b.y, app.view.wx(p.x) - b.x), -14, 0.4);
    }
  }

  onMove(e) {
    const app = this.app;
    const p = this.pos(e);
    if (this.pid === null || this.pid === e.pointerId) { this.hover = p; this.ptype = e.pointerType; }
    if (this.pid !== e.pointerId || !this.down) return;
    this.pointer = p;
    // скорость пальца (px/с, сглаженная): быстрый пролёт мимо своей клетки не добавляет её в цепь
    const now = performance.now();
    if (this.lastMove) {
      const dt = Math.max(1, now - this.lastMove.t) / 1000;
      const sp = Math.hypot(p.x - this.lastMove.x, p.y - this.lastMove.y) / dt;
      this.speed = this.speed * 0.6 + sp * 0.4;
    }
    this.lastMove = { x: p.x, y: p.y, t: now };
    if (Math.hypot(p.x - this.down.x, p.y - this.down.y) > 12) this.down.moved = true;
    if (!this.chain.length) return;
    const c = this.cellAt(p.x, p.y);
    if (c && c.owner === app.player && !this.chain.includes(c.id) && this.down.moved) {
      // в цепь — своя клетка в радиусе касания ≥ 40 px, если палец над мембраной или замедлился у неё
      const v = app.view, b = app.scene.bodies[c.id];
      const d = Math.hypot(v.sx(c.x) - p.x, v.sy(c.y) - p.y);
      const over = d < b.R * v.scale + 6;
      if (d < Math.max(40, b.R * v.scale + 12) && (over || this.speed < 450)) {
        this.chain.push(c.id);
        b.impulse(Math.atan2(v.wy(p.y) - b.y, v.wx(p.x) - b.x), -18, 0.4);
        app.haptic(6);
        app.audio.ui();
      }
    }
    this.target = c && this.down.moved ? c.id : null;
    if (this.target === this.chain[0] && this.chain.length === 1) this.target = null;
  }

  onUp(e) {
    const app = this.app;
    if (this.pid !== e.pointerId) return;
    const d = this.down;
    if (this.aiming) {
      const h = this.hover || this.pointer;
      if (h && app.screen === 'game' && app.abilityMode === 'antibiotic') app.useAbilityAt(h.x, h.y, null);
      this.reset();
      return;
    }
    if (d && app.screen === 'game') {
      const quick = !d.moved && performance.now() - d.t < 500;
      if (quick && d.cell !== null && app.sim.cells[d.cell].owner === app.player) {
        app.overlay.openRadial(app, d.cell);
        app.haptic(10);
        app.audio.ui();
      } else if (this.chain.length && this.target !== null) {
        const from = this.chain.filter((id) => id !== this.target);
        if (from.length) app.send(from, this.target);
      }
    }
    this.reset();
  }

  onKey(e) {
    const app = this.app;
    if (e.target && e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); if (app.screen === 'game') app.pause(); else if (app.screen === 'pause') app.resume(); }
    else if (e.code === 'Escape') { if (app.abilityMode) app.armAbility(app.abilityMode); else if (app.overlay.radial) app.overlay.closeRadial(); else if (app.screen === 'game') app.pause(); else if (app.screen === 'pause') app.resume(); }
    else if (['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) app.setFraction([0.25, 0.5, 0.75, 1][+e.code.slice(5) - 1]);
    else if (e.code === 'KeyF' || e.code === 'ArrowRight') app.setSpeed(2);
    else if (e.code === 'ArrowLeft') app.setSpeed(1);
  }
}
