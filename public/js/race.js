/* PYANUJ RACING — race director: grid, countdown, checkpoint validation,
 * lap timing, live positions, finish detection and results. */

export class RaceSystem {
  constructor({ track, vehicles, hud, audio, laps = 3, onEvent = () => {} }) {
    this.track = track;
    this.vehicles = vehicles;
    this.hud = hud;
    this.audio = audio;
    this.laps = laps;
    this.onEvent = onEvent;

    this.state = 'idle';        // idle | countdown | racing | finished
    this.elapsed = 0;
    this.countdownT = 0;
    this._lastBeep = -1;
    this.paused = false;
    this.player = vehicles.find(v => v.isPlayer);
    this.data = new Map();
    this.reset();
  }

  reset() {
    this.state = 'idle';
    this.elapsed = 0;
    this.countdownT = 0;
    this._lastBeep = -1;
    this.paused = false;
    this.data.clear();
    for (const v of this.vehicles) {
      this.data.set(v, {
        lap: 0,                   // 0 until the car crosses the line to start lap 1
        nextCp: 0,
        prevProgress: 0,
        hintIndex: -1,
        lapStart: 0,
        lapTimes: [],
        bestLap: null,
        finished: false,
        finishTime: null,
        invalidWarned: false
      });
    }
    // grid: player at the back, AI ahead
    const grid = this._gridSlots();
    this.vehicles.forEach((v, i) => {
      const slot = grid[i] || grid[grid.length - 1];
      v.physics.resetTo(slot.progress, slot.lateral);
      const d = this.data.get(v);
      const info = this.track.progressInfo(v.physics.position, -1);
      d.prevProgress = info.progress;
      d.hintIndex = info.index;
    });
    this.hud.reset();
  }

  /** staggered 2xN grid just before the start line */
  _gridSlots() {
    const slots = [];
    const n = this.vehicles.length;
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / 2);
      slots.push({
        progress: (0.996 - row * 0.0075 + 1) % 1,
        lateral: i % 2 === 0 ? -2.4 : 2.4
      });
    }
    // player last
    const pIdx = this.vehicles.findIndex(v => v.isPlayer);
    if (pIdx >= 0 && pIdx !== n - 1) {
      const tmp = slots[pIdx];
      slots[pIdx] = slots[n - 1];
      slots[n - 1] = tmp;
    }
    return slots;
  }

  begin() {
    this.reset();
    this.state = 'countdown';
    this.countdownT = 3.999;
    this._lastBeep = -1;
    this.onEvent('countdown_start');
  }

  get racing() { return this.state === 'racing'; }

  update(dt) {
    if (this.paused || this.state === 'idle') return;

    if (this.state === 'countdown') {
      this.countdownT -= dt;
      const n = Math.ceil(this.countdownT);      // 3,2,1,0
      if (n !== this._lastBeep && n >= 0 && n <= 3) {
        this._lastBeep = n;
        const label = n > 0 ? String(n) : 'GO!';
        this.hud.setCountdown(label);
        this.audio.beep(n === 0);
        this.onEvent(n > 0 ? 'count_' + n : 'go');
      }
      if (this.countdownT <= 0) {
        this.state = 'racing';
        this.elapsed = 0;
        for (const v of this.vehicles) {
          const d = this.data.get(v);
          d.lapStart = 0;
        }
        setTimeout(() => this.hud.setCountdown(''), 700);
        this.onEvent('go');
      }
      return;
    }

    if (this.state === 'racing') this.elapsed += dt;

    // ---- per-vehicle progress & lap logic ----
    for (const v of this.vehicles) {
      const d = this.data.get(v);
      if (d.finished) continue;
      const info = this.track.progressInfo(v.physics.position, d.hintIndex);
      d.hintIndex = info.index;
      const prog = info.progress;

      // respawned this frame: resync progress tracking so the jump across the
      // line is never misread as a checkpoint/lap crossing
      if (v.physics.justReset) {
        v.physics.justReset = false;
        d.prevProgress = prog;
        continue;
      }

      let fwd = prog - d.prevProgress;
      if (fwd < -0.5) fwd += 1;
      else if (fwd > 0.5) fwd -= 1;

      if (this.state === 'racing' && fwd > 0 && fwd < 0.2) {
        // checkpoint crossings (forward only)
        const cps = this.track.checkpoints;
        while (d.nextCp < cps.length && this._crossed(d.prevProgress, prog, cps[d.nextCp])) {
          d.nextCp++;
        }
        // start/finish line crossing
        if (this._crossedWrap(d.prevProgress, prog)) {
          if (d.lap === 0) {
            // first crossing begins lap 1
            d.lap = 1;
            d.lapStart = this.elapsed;
            d.nextCp = 0;
            if (v.isPlayer) this.onEvent('lap_start', v);
          } else if (d.nextCp >= cps.length) {
            const lapTime = this.elapsed - d.lapStart;
            d.lapTimes.push(lapTime);
            if (d.bestLap == null || lapTime < d.bestLap) d.bestLap = lapTime;
            d.lapStart = this.elapsed;
            d.nextCp = 0;
            if (d.lap >= this.laps) {
              d.finished = true;
              d.finishTime = this.elapsed;
              this.onEvent('finish', v, this._positionOf(v));
            } else {
              d.lap++;
              if (v.isPlayer) {
                this.hud.message(`LAP ${d.lap}/${this.laps}  ·  ${hudFmt(lapTime)}`, 1800);
                this.onEvent('lap', v, d.lap, lapTime);
              }
            }
          } else {
            // crossed line with missing checkpoints -> lap invalid
            d.nextCp = 0;
            if (v.isPlayer && !d.invalidWarned) {
              d.invalidWarned = true;
              this.hud.message('LAP INVALIDATED — CHECKPOINTS MISSED', 2200);
              this.onEvent('invalid_lap', v);
              setTimeout(() => { d.invalidWarned = false; }, 6000);
            }
          }
        }
      }
      d.prevProgress = prog;
    }

    // ---- finish condition: player done ----
    if (this.state === 'racing' && this.player && this.data.get(this.player).finished) {
      this.state = 'finished';
      this.onEvent('race_over', this.results());
    }
  }

  _crossed(prev, cur, f) {
    if (prev <= cur) return prev < f && f <= cur;
    return f > prev || f <= cur;     // wrapped
  }

  _crossedWrap(prev, cur) {
    // crossed progress 0 going forward
    if (prev <= cur) return prev < 0 && 0 <= cur;   // never (prev>=0)
    return cur < prev && prev > 0.5 && cur < 0.5;   // wrapped around 0
  }

  /** total race distance in laps (fractional) for a vehicle */
  _totalProgress(v) {
    const d = this.data.get(v);
    return (d.lap - 1) + (d.prevProgress || 0);
  }

  _positionOf(v) {
    const sorted = this._sorted();
    return sorted.indexOf(v) + 1;
  }

  _sorted() {
    return [...this.vehicles].sort((a, b) => {
      const da = this.data.get(a), db = this.data.get(b);
      if (da.finished && db.finished) return da.finishTime - db.finishTime;
      if (da.finished) return -1;
      if (db.finished) return 1;
      return this._totalProgress(b) - this._totalProgress(a);
    });
  }

  standings() {
    return this._sorted().map((v, i) => {
      const d = this.data.get(v);
      return { vehicle: v, pos: i + 1, ...d };
    });
  }

  /** leaderboard for the results screen (times estimated for unfinished cars) */
  results() {
    const sorted = this._sorted();
    const playerTime = this.player ? (this.data.get(this.player).finishTime || this.elapsed) : this.elapsed;
    const avgSpeed = 34; // m/s used to estimate gaps
    return sorted.map((v, i) => {
      const d = this.data.get(v);
      let time, gap = null;
      if (d.finished) {
        time = d.finishTime;
      } else {
        const lapsLeft = Math.max(0, this.laps - this._totalProgress(v));
        time = playerTime + (lapsLeft * this.track.length / avgSpeed) * 1000;
        gap = time - playerTime;
      }
      return {
        pos: i + 1,
        name: v.name,
        time,
        gap,
        finished: d.finished,
        me: !!v.isPlayer,
        bestLap: d.bestLap
      };
    });
  }

  playerLapInfo() {
    if (!this.player) return { lap: 1, laps: this.laps };
    const d = this.data.get(this.player);
    return { lap: Math.max(1, Math.min(d.lap, this.laps)), laps: this.laps, best: d.bestLap };
  }

  playerProgress() {
    if (!this.player) return 0;
    return this._totalProgress(this.player);
  }
}

function hudFmt(ms) {
  const s = Math.floor((ms % 60000) / 1000);
  const c = Math.floor((ms % 1000) / 10);
  return `${s}.${String(c).padStart(2, '0')}`;
}
