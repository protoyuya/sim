// Interactive 2D Top-Down Car Sound-Location Selector Canvas
// 4 clickable listening positions: 1) Engine Bay, 2) Driver's Seat, 3) Behind Car, 4) Far Behind

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(180, Math.round(rect.width));
  const h = Math.max(110, Math.round(rect.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

export class ListenerMapView {
  constructor(canvas, { onSelectPosition }) {
    this.canvas = canvas;
    this.onSelectPosition = onSelectPosition || (() => {});
    this.hoveredId = null;
    this.wavePhase = 0;
    this.hotspots = [];

    this._bindPointer();
  }

  _bindPointer() {
    const getPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const hitTest = (x, y) => {
      for (const hs of this.hotspots) {
        const dx = x - hs.x;
        const dy = y - hs.y;
        if (dx * dx + dy * dy <= (hs.r + 8) * (hs.r + 8)) return hs.id;
      }
      return null;
    };

    this.canvas.addEventListener('pointermove', (e) => {
      const { x, y } = getPos(e);
      const hit = hitTest(x, y);
      this.hoveredId = hit;
      this.canvas.style.cursor = hit ? 'pointer' : 'default';
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.hoveredId = null;
      this.canvas.style.cursor = 'default';
    });

    this.canvas.addEventListener('click', (e) => {
      const { x, y } = getPos(e);
      const hit = hitTest(x, y);
      if (hit) {
        this.onSelectPosition(hit);
      }
    });
  }

  render(dt, physics) {
    const { ctx, w, h } = setupCanvas(this.canvas);
    const activeId = physics.config.listenerId;
    const rpmNorm = Math.min(1, physics.rpm / physics.engine.redlineRpm);
    const activity = physics.running ? 0.35 + rpmNorm * 0.65 + physics.load * 0.4 : 0;

    this.wavePhase += dt * (1.8 + rpmNorm * 4.5);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#090c12';
    ctx.fillRect(0, 0, w, h);

    // Subtle acoustic range grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 24; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 24; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Car geometry (facing LEFT so exhaust points RIGHT toward positions 3 & 4)
    const cy = h * 0.5;
    const carLen = Math.min(250, w * 0.44);
    const carW = Math.min(92, h * 0.54);
    const carX = Math.max(24, w * 0.08);
    const carRight = carX + carLen;

    const engineX = carX + carLen * 0.24;
    const cabinX = carX + carLen * 0.58;
    const exhaustX = carRight + 4;

    // Animated sound wave ripples from Engine Bay (cyan) and Exhaust Tips (orange)
    if (activity > 0.05) {
      for (let k = 0; k < 3; k++) {
        const p = (this.wavePhase + k * 0.33) % 1;
        // Engine intake ripples
        ctx.beginPath();
        ctx.arc(engineX, cy, 12 + p * 48, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - p) * 0.26 * Math.min(1, activity)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Exhaust cone waves radiating rearward (to the right)
        ctx.beginPath();
        ctx.arc(exhaustX, cy, 10 + p * (w - exhaustX - 14), -0.58, 0.58);
        ctx.strokeStyle = `rgba(249, 115, 22, ${(1 - p) * 0.36 * Math.min(1, activity)})`;
        ctx.lineWidth = 2.0;
        ctx.stroke();
      }
    }

    // Draw Wheels (4 tires)
    const wheelW = carLen * 0.17;
    const wheelH = 11;
    const wheelPositions = [
      [carX + carLen * 0.18, cy - carW / 2 - 4],
      [carX + carLen * 0.18, cy + carW / 2 - wheelH + 4],
      [carX + carLen * 0.78, cy - carW / 2 - 4],
      [carX + carLen * 0.78, cy + carW / 2 - wheelH + 4],
    ];
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    for (const [wx, wy] of wheelPositions) {
      ctx.beginPath();
      ctx.roundRect(wx - wheelW / 2, wy, wheelW, wheelH, 3);
      ctx.fill();
      ctx.stroke();
    }

    // Draw Car Body Silhouette (Top-down coupe)
    ctx.save();
    ctx.fillStyle = '#141b29';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(carX, cy - carW / 2, carLen, carW, [22, 14, 14, 22]);
    ctx.fill();
    ctx.stroke();

    // Windshield & Cabin Roof
    ctx.fillStyle = '#0d1422';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(carX + carLen * 0.38, cy - carW * 0.38, carLen * 0.42, carW * 0.76, 10);
    ctx.fill();
    ctx.stroke();

    // Engine Block graphic under hood
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(engineX - 18, cy - 15, 36, 30, 5);
    ctx.fill();
    ctx.stroke();

    // Dual Exhaust Pipes running to rear bumper
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(engineX + 18, cy - 5);
    ctx.lineTo(carRight + 6, cy - 11);
    ctx.moveTo(engineX + 18, cy + 5);
    ctx.lineTo(carRight + 6, cy + 11);
    ctx.stroke();

    // Exhaust tip glow under high load
    if (physics.load > 0.35 && physics.running) {
      ctx.fillStyle = `rgba(249, 115, 22, ${physics.load * 0.75})`;
      ctx.beginPath();
      ctx.arc(carRight + 6, cy - 11, 3.5, 0, Math.PI * 2);
      ctx.arc(carRight + 6, cy + 11, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Front headlights accent
    ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.fillRect(carX + 1, cy - carW * 0.35, 4, 12);
    ctx.fillRect(carX + 1, cy + carW * 0.35 - 12, 4, 12);
    ctx.restore();

    // Define 4 clickable listener hotspots
    const behindX = Math.min(w - 110, carRight + Math.max(46, (w - carRight) * 0.28));
    const farX = Math.min(w - 36, carRight + Math.max(115, (w - carRight) * 0.78));

    this.hotspots = [
      { id: 'engine_bay', num: '1', label: 'ENGINE', x: engineX, y: cy, r: 15 },
      { id: 'driver_seat', num: '2', label: 'DRIVER', x: cabinX, y: cy - carW * 0.16, r: 15 },
      { id: 'behind_car', num: '3', label: 'BEHIND', x: behindX, y: cy, r: 15 },
      { id: 'far_behind', num: '4', label: 'FAR BEHIND', x: farX, y: cy, r: 15 },
    ];

    // Draw dashed distance line behind car
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.beginPath();
    ctx.moveTo(carRight + 10, cy);
    ctx.lineTo(farX - 18, cy);
    ctx.stroke();
    ctx.restore();

    // Render Hotspots
    for (const hs of this.hotspots) {
      const isActive = hs.id === activeId;
      const isHover = hs.id === this.hoveredId;

      if (isActive) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(hs.x, hs.y, hs.r + 6 + Math.sin(this.wavePhase * 2) * 2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(hs.x, hs.y, hs.r, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? '#0284c7' : isHover ? '#1e293b' : '#0f172a';
      ctx.fill();
      ctx.lineWidth = isActive ? 2.4 : 1.5;
      ctx.strokeStyle = isActive ? '#7dd3fc' : isHover ? '#38bdf8' : '#64748b';
      ctx.stroke();

      ctx.font = '800 12px "JetBrains Mono", monospace';
      ctx.fillStyle = isActive ? '#ffffff' : '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hs.num, hs.x, hs.y + 0.5);

      // Label below hotspot (or above for driver seat so it stays inside cabin neatly)
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.fillStyle = isActive ? '#38bdf8' : '#94a3b8';
      const labelY = hs.id === 'driver_seat' ? cy + carW * 0.5 + 14 : cy + carW * 0.5 + 14;
      ctx.fillText(hs.label, hs.x, Math.min(h - 10, labelY));
    }
  }
}
