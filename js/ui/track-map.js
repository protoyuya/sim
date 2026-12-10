// Video-Game Style 2D Circuit Mini-Map Renderer
// Traces the real circuit layout, braking zones, start/finish line, live lap trail, and animated car marker.

export class TrackMapView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.pulse = 0;
  }

  _samplePolyline(pts, frac, w, h, padX, padY) {
    if (!pts || pts.length === 0) return { x: w * 0.5, y: h * 0.5, angle: 0 };
    if (pts.length === 1) {
      return {
        x: padX + pts[0][0] * (w - padX * 2),
        y: padY + pts[0][1] * (h - padY * 2),
        angle: 0,
      };
    }

    const mapped = pts.map(([nx, ny]) => [
      padX + nx * (w - padX * 2),
      padY + ny * (h - padY * 2),
    ]);

    const segLens = [];
    let total = 0;
    for (let i = 0; i < mapped.length - 1; i++) {
      const dx = mapped[i + 1][0] - mapped[i][0];
      const dy = mapped[i + 1][1] - mapped[i][1];
      const len = Math.hypot(dx, dy);
      segLens.push(len);
      total += len;
    }

    if (total <= 1e-6) {
      return { x: mapped[0][0], y: mapped[0][1], angle: 0 };
    }

    const target = Math.max(0, Math.min(1, frac)) * total;
    let accum = 0;
    for (let i = 0; i < segLens.length; i++) {
      const len = segLens[i];
      if (accum + len >= target || i === segLens.length - 1) {
        const localT = len > 1e-6 ? Math.max(0, Math.min(1, (target - accum) / len)) : 0;
        const x = mapped[i][0] + (mapped[i + 1][0] - mapped[i][0]) * localT;
        const y = mapped[i][1] + (mapped[i + 1][1] - mapped[i][1]) * localT;
        const angle = Math.atan2(mapped[i + 1][1] - mapped[i][1], mapped[i + 1][0] - mapped[i][0]);
        return { x, y, angle };
      }
      accum += len;
    }
    return { x: mapped[0][0], y: mapped[0][1], angle: 0 };
  }

  render(dt, trackDriver) {
    if (!this.canvas || !this.ctx || !trackDriver) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    const padX = 22;
    const padY = 16;
    this.pulse += dt * 4.2;

    // 1. Matte carbon telemetry background
    ctx.fillStyle = '#0e1013';
    ctx.fillRect(0, 0, w, h);

    // Subtle telemetry grid
    ctx.strokeStyle = 'rgba(241, 243, 245, 0.04)';
    ctx.lineWidth = 1;
    const step = 24;
    ctx.beginPath();
    for (let gx = step; gx < w; gx += step) {
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
    }
    for (let gy = step; gy < h; gy += step) {
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
    }
    ctx.stroke();

    const track = trackDriver.track;
    const segs = track.segments;
    const toXY = ([nx, ny]) => [
      padX + nx * (w - padX * 2),
      padY + ny * (h - padY * 2),
    ];

    // Helper to trace full closed circuit path
    const traceFullCircuit = () => {
      ctx.beginPath();
      let started = false;
      for (const seg of segs) {
        if (!seg.pts) continue;
        for (const pt of seg.pts) {
          const [x, y] = toXY(pt);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
      }
      ctx.closePath();
    };

    // 2. Outer asphalt border + track ribbon
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    traceFullCircuit();
    ctx.strokeStyle = '#182235';
    ctx.lineWidth = 11;
    ctx.stroke();

    traceFullCircuit();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    // 3. Highlight heavy braking zones on the map (subtle red dashes near corner entry)
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const next = segs[(i + 1) % segs.length];
      if (seg.targetMph - next.targetMph >= 35 && seg.pts && seg.pts.length >= 2) {
        const pStart = this._samplePolyline(seg.pts, 0.72, w, h, padX, padY);
        const pEnd = this._samplePolyline(seg.pts, 0.99, w, h, padX, padY);
        ctx.beginPath();
        ctx.moveTo(pStart.x, pStart.y);
        ctx.lineTo(pEnd.x, pEnd.y);
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.75)';
        ctx.lineWidth = 5.5;
        ctx.stroke();
      }
    }

    // 4. Live traced lap progress ribbon behind the car
    const curSegIdx = trackDriver.active ? trackDriver.segIdx : 0;
    const curSeg = segs[curSegIdx];
    const curFrac = trackDriver.active
      ? Math.max(0, Math.min(1, trackDriver.segDistM / Math.max(1, curSeg.lengthM)))
      : 0;

    if (trackDriver.active) {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < curSegIdx; i++) {
        for (const pt of segs[i].pts) {
          const [x, y] = toXY(pt);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
      }
      // Sample current segment up to curFrac
      const steps = 12;
      for (let s = 0; s <= steps; s++) {
        const p = this._samplePolyline(curSeg.pts, (curFrac * s) / steps, w, h, padX, padY);
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
      }
      ctx.strokeStyle = '#ff5a1f';
      ctx.shadowColor = 'rgba(255, 90, 31, 0.45)';
      ctx.shadowBlur = 5;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // 5. Start / Finish checkered bar at segment 0 start
    if (segs[0] && segs[0].pts && segs[0].pts.length >= 2) {
      const sf = this._samplePolyline(segs[0].pts, 0, w, h, padX, padY);
      const nx = -Math.sin(sf.angle);
      const ny = Math.cos(sf.angle);
      ctx.beginPath();
      ctx.moveTo(sf.x - nx * 8, sf.y - ny * 8);
      ctx.lineTo(sf.x + nx * 8, sf.y + ny * 8);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // 6. Animated directional car dot on the track
    const carPos = this._samplePolyline(curSeg.pts, curFrac, w, h, padX, padY);
    const action = trackDriver.active ? trackDriver.actionState : 'IDLE';
    const dotColor =
      action === 'BRAKING'
        ? '#ef4444'
        : action === 'FULL GAS'
          ? '#22c55e'
          : action === 'APEX'
            ? '#f59e0b'
            : '#38bdf8';

    // Pulsing outer radar ring
    const ringR = 8 + Math.sin(this.pulse) * 2.5;
    ctx.beginPath();
    ctx.arc(carPos.x, carPos.y, ringR, 0, Math.PI * 2);
    ctx.fillStyle = `${dotColor}33`;
    ctx.fill();

    // Directional chevron/arrow for car heading
    ctx.save();
    ctx.translate(carPos.x, carPos.y);
    ctx.rotate(carPos.angle);
    ctx.beginPath();
    ctx.moveTo(7.5, 0);
    ctx.lineTo(-5, -4.8);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-5, 4.8);
    ctx.closePath();
    ctx.fillStyle = dotColor;
    ctx.shadowColor = dotColor;
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    // 7. Corner/Track HUD watermark inside mini-map
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.textAlign = 'left';
    ctx.fillText(track.name.toUpperCase(), 10, 14);

    if (trackDriver.active) {
      ctx.textAlign = 'right';
      ctx.fillStyle = dotColor;
      ctx.fillText(curSeg.name.toUpperCase(), w - 10, 14);
    }

    ctx.restore();
  }
}
