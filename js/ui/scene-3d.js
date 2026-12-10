// Interactive Semi-Translucent End-to-End 3D Powertrain & Exhaust View (Three.js)
// Shows Intake/Turbo -> Translucent Engine Block (Pistons/Rods/Crank) -> Flywheel/Gearbox/Driveshaft
// -> Individual Exhaust Headers -> Collector -> Midpipe/Cat/X-Pipe -> Muffler -> Tailpipes + Live Exhaust Pulses

const CAMERA_PRESETS = {
  e2e_xray:    { pos: [3.45, 1.35, -0.15], target: [0, 0.48, -0.15] },
  engine_bay:  { pos: [1.35, 1.15, 1.75],  target: [0, 0.54, 1.05] },
  driver_seat: { pos: [0.34, 1.06, 0.12],  target: [0, 0.78, 2.5] },
  behind_car:  { pos: [0.0, 0.68, -3.15],  target: [0, 0.42, -0.6] },
  far_behind:  { pos: [2.3, 1.55, -5.4],   target: [0, 0.50, -0.1] },
};

export class CarScene3D {
  constructor(containerEl) {
    this.container = containerEl;
    this.ready = false;
    this.failed = false;
    this.THREE = null;
    this.scene = null;
    this.camera = null;
    this.renderer = null;

    this.rootGroup = null;
    this.bodyShellGroup = null;
    this.glbCarTemplate = null; // Real 3D sports car .glb mesh loaded via GLTFLoader
    this.showBodyShell = true; // Semi-translucent X-ray ghost body by default
    this.cameraMode = 'e2e_xray'; // Start in full End-to-End X-Ray side-3/4 view!

    this.wheels = [];
    this.pistons = [];
    this.crankshaft = null;
    this.flywheelMesh = null;
    this.driveshaftMesh = null;
    this.turboWheel = null;
    this.exhaustMaterials = [];
    this.exhaustPaths = [];
    this.gasParticles = [];
    this.flameCones = [];
    this.flameTimer = 0;

    this.buildSignature = null;
    this.visCrank = 0;

    // Smooth camera state + user drag orbit
    this.camPos = [...CAMERA_PRESETS.e2e_xray.pos];
    this.camTarget = [...CAMERA_PRESETS.e2e_xray.target];
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.zoomScale = 1.0;
    this.dragging = false;
    this.lastPtr = { x: 0, y: 0 };

    this._init();
  }

  async _init() {
    try {
      const THREE = await import('three');
      this.THREE = THREE;

      const w = Math.max(240, this.container.clientWidth || 560);
      const h = Math.max(220, this.container.clientHeight || 300);

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x080b11);
      this.scene.fog = new THREE.Fog(0x080b11, 10, 26);

      this.camera = new THREE.PerspectiveCamera(42, w / h, 0.08, 60);
      this.camera.position.set(...this.camPos);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h);
      this.container.innerHTML = '';
      this.container.appendChild(this.renderer.domElement);

      // Clean Technical CAD / Dyno Studio Lighting
      this.scene.add(new THREE.AmbientLight(0x94a3b8, 0.85));

      const key = new THREE.DirectionalLight(0xffffff, 1.45);
      key.position.set(5, 8, 5);
      this.scene.add(key);

      const coolRim = new THREE.DirectionalLight(0x38bdf8, 1.05);
      coolRim.position.set(-5, 4, -4);
      this.scene.add(coolRim);

      const warmUnder = new THREE.PointLight(0xf97316, 0.7, 8);
      warmUnder.position.set(0, 0.3, -1.2);
      this.scene.add(warmUnder);

      // Subtle Floor Grid
      const grid = new THREE.GridHelper(20, 26, 0x1e293b, 0x101622);
      this.scene.add(grid);

      this.rootGroup = new THREE.Group();
      this.scene.add(this.rootGroup);

      this._bindOrbit();
      this.ready = true;

      // Asynchronously load the real Three.js 3D sports car .glb model (Draco-compressed)
      this._loadRealCarGlb();
    } catch (err) {
      this.failed = true;
      this.container.innerHTML =
        '<div class="scene3d-fallback">3D WebGL Preview unavailable (Three.js CDN offline). 2D views remain active.</div>';
    }
  }

  async _loadRealCarGlb() {
    try {
      const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/loaders/DRACOLoader.js'),
      ]);
      const draco = new DRACOLoader();
      draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/gltf/');
      const loader = new GLTFLoader();
      loader.setDRACOLoader(draco);
      this.glbModels = {};

      const loadOne = async (key, url) => {
        try {
          const gltf = await loader.loadAsync(url);
          this.glbModels[key] = gltf.scene;
          this.buildSignature = null;
        } catch (err) {
          console.warn(`3D GLB model (${key}) failed to load:`, err);
        }
      };

      await Promise.all([
        loadOne('s54', './assets/models/e46_m3.glb'),
        loadOne('ferrari_f136', './assets/models/ferrari.glb'),
      ]);
    } catch (err) {
      console.warn('3D GLB car loader failed to init, keeping procedural X-Ray shell:', err);
    }
  }

  _bindOrbit() {
    const dom = this.renderer.domElement;
    dom.style.cursor = 'grab';
    dom.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPtr = { x: e.clientX, y: e.clientY };
      dom.setPointerCapture(e.pointerId);
      dom.style.cursor = 'grabbing';
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPtr.x;
      const dy = e.clientY - this.lastPtr.y;
      this.lastPtr = { x: e.clientX, y: e.clientY };
      this.orbitYaw -= dx * 0.008;
      this.orbitPitch = Math.max(-0.4, Math.min(0.75, this.orbitPitch + dy * 0.006));
    });
    const endDrag = () => {
      this.dragging = false;
      dom.style.cursor = 'grab';
    };
    dom.addEventListener('pointerup', endDrag);
    dom.addEventListener('pointercancel', endDrag);

    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomScale = Math.max(0.55, Math.min(1.85, this.zoomScale + e.deltaY * 0.0008));
      },
      { passive: false }
    );
  }

  setCameraPreset(presetId) {
    if (CAMERA_PRESETS[presetId]) {
      this.cameraMode = presetId;
      this.orbitYaw = 0;
      this.orbitPitch = 0;
      this.zoomScale = 1.0;
    }
  }

  toggleBodyShell() {
    this.showBodyShell = !this.showBodyShell;
    if (this.bodyShellGroup) {
      this.bodyShellGroup.visible = this.showBodyShell;
    }
    return this.showBodyShell;
  }

  _getSignature(physics) {
    const c = physics.config;
    return `${c.engineId}|${c.intakeId}|${c.headersId}|${c.midpipeId}|${c.mufflerId}|${c.transmissionId}`;
  }

  _rebuildModel(physics) {
    const THREE = this.THREE;
    const eng = physics.engine;
    const cfg = physics.config;
    const isF1 = eng.id.startsWith('f1_');

    while (this.rootGroup.children.length) {
      this.rootGroup.remove(this.rootGroup.children[0]);
    }
    this.wheels = [];
    this.pistons = [];
    this.crankshaft = null;
    this.flywheelMesh = null;
    this.driveshaftMesh = null;
    this.turboWheel = null;
    this.exhaustMaterials = [];
    this.exhaustPaths = [];
    this.gasParticles = [];
    this.flameCones = [];

    // --- Shared Semi-Translucent Technical Materials ---
    const ghostBodyMat = new THREE.MeshPhysicalMaterial({
      color: isF1 ? 0xef4444 : 0x38bdf8,
      transparent: true,
      opacity: 0.11,
      roughness: 0.15,
      metalness: 0.2,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ghostWireMat = new THREE.LineBasicMaterial({
      color: isF1 ? 0xf87171 : 0x38bdf8,
      transparent: true,
      opacity: 0.22,
    });
    const blockGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.24,
      roughness: 0.2,
      metalness: 0.45,
      depthWrite: false,
    });
    const transGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.26,
      roughness: 0.25,
      metalness: 0.5,
      depthWrite: false,
    });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.88, roughness: 0.2 });
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.75, roughness: 0.35 });
    const wheelMat = new THREE.MeshStandardMaterial({
      color: 0x181c24,
      transparent: true,
      opacity: 0.45,
      roughness: 0.8,
    });

    // --- 1. Semi-Translucent Car Body Silhouette (Ghost X-Ray Shell) ---
    this.bodyShellGroup = new THREE.Group();
    this.bodyShellGroup.visible = this.showBodyShell;
    this.rootGroup.add(this.bodyShellGroup);

    const addGhostBox = (w, h, d, x, y, z) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      const mesh = new THREE.Mesh(geo, ghostBodyMat);
      mesh.position.set(x, y, z);
      this.bodyShellGroup.add(mesh);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), ghostWireMat);
      edges.position.set(x, y, z);
      this.bodyShellGroup.add(edges);
    };

    if (isF1) {
      // Sculpted Formula 1 open-wheel chassis (nosecone + sidepods + airbox + wings)
      addGhostBox(0.62, 0.34, 3.85, 0, 0.40, 0.1);
      addGhostBox(1.36, 0.30, 1.45, 0, 0.38, -0.35); // sidepods
      addGhostBox(0.32, 0.32, 0.85, 0, 0.72, -0.35); // engine cover / airbox
      addGhostBox(1.88, 0.06, 0.42, 0, 0.18, 2.05);  // front wing
      addGhostBox(1.18, 0.08, 0.36, 0, 0.96, -1.82); // rear wing

      const wheelCoords = [
        [-0.94, 0.34, 1.38],
        [0.94, 0.34, 1.38],
        [-0.94, 0.34, -1.32],
        [0.94, 0.34, -1.32],
      ];
      for (const [wx, wy, wz] of wheelCoords) {
        const wGroup = new THREE.Group();
        wGroup.position.set(wx, wy, wz);
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.32, 20), wheelMat);
        tire.rotation.z = Math.PI / 2;
        wGroup.add(tire);
        const rim = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.05), darkMetalMat);
        wGroup.add(rim);
        this.bodyShellGroup.add(wGroup);
        this.wheels.push(wGroup);
      }
    } else if (this.glbModels && this.glbModels[eng.id]) {
      // Real 3D .glb model matched to the selected car (BMW E46 M3 GTR for s54, Ferrari 458 for ferrari_f136)
      const carModel = this.glbModels[eng.id].clone(true);
      if (eng.id === 'ferrari_f136') {
        carModel.rotation.y = Math.PI;
        carModel.scale.setScalar(0.95);
        carModel.position.set(0, 0.02, -0.05);
      } else {
        // Auto-normalize any Sketchfab/glTF car model to our 4.5m wheelbase & ground plane (y = 0)
        const box = new THREE.Box3().setFromObject(carModel);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        // Orient longest horizontal axis along Z (front/back)
        if (size.x > size.z) {
          carModel.rotation.y = Math.PI / 2;
        }
        const maxLen = Math.max(size.x, size.z, 0.001);
        const targetLen = 4.48;
        const scale = targetLen / maxLen;
        carModel.scale.setScalar(scale);
        carModel.updateMatrixWorld(true);
        const box2 = new THREE.Box3().setFromObject(carModel);
        const center2 = new THREE.Vector3();
        box2.getCenter(center2);
        carModel.position.x -= center2.x;
        carModel.position.z -= center2.z;
        carModel.position.y -= box2.min.y;
      }

      const xrayBodyMat = new THREE.MeshPhysicalMaterial({
        color: eng.id === 'ferrari_f136' ? 0xef4444 : 0x38bdf8,
        transparent: true,
        opacity: 0.24,
        roughness: 0.18,
        metalness: 0.65,
        depthWrite: false,
      });
      const xrayTrimMat = new THREE.MeshPhysicalMaterial({
        color: 0x1e293b,
        transparent: true,
        opacity: 0.28,
        roughness: 0.4,
        metalness: 0.5,
        depthWrite: false,
      });

      carModel.traverse((child) => {
        if (child.isMesh) {
          const n = (child.name || '').toLowerCase();
          if (n.includes('wheel') || n.includes('rim') || n.includes('tire') || n.includes('brake')) {
            child.material = child.material.clone();
            child.material.transparent = true;
            child.material.opacity = 0.72;
          } else if (n.includes('body') || n.includes('paint') || n.includes('hood') || n.includes('door')) {
            child.material = xrayBodyMat;
          } else {
            child.material = xrayTrimMat;
          }
        }
        const gName = (child.name || '').toLowerCase();
        if (gName === 'wheel_fl' || gName === 'wheel_fr' || gName === 'wheel_rl' || gName === 'wheel_rr') {
          this.wheels.push(child);
        }
      });

      this.bodyShellGroup.add(carModel);
    } else {
      // Sculpted Car-Specific Semi-Translucent 3D Side-Profile Silhouettes (ExtrudeGeometry with beveled edges!)
      const CAR_PROFILES = {
        s54: {
          color: 0x2563eb, width: 1.66, wing: 'lip',
          // Classic E46 M3 3-box coupe: long hood, crisp C-pillar, flat trunk deck
          pts: [[-2.05, 0.24], [-2.02, 0.76], [-1.42, 0.80], [-0.92, 1.24], [0.22, 1.25], [0.85, 0.82], [2.05, 0.70], [2.12, 0.34], [2.02, 0.22]],
        },
        s65_v8: {
          color: 0x3b82f6, width: 1.70, wing: 'lip',
          // E92 M3 coupe: power-dome hood, sleeker sloped roofline
          pts: [[-2.10, 0.24], [-2.06, 0.78], [-1.46, 0.82], [-0.88, 1.22], [0.26, 1.24], [0.92, 0.85], [2.10, 0.68], [2.16, 0.32], [2.05, 0.22]],
        },
        gt3_flat6: {
          color: 0xe2e8f0, width: 1.74, wing: 'gt3',
          // Porsche 911 GT3: iconic low front nose, teardrop sloped rear fastback + swan-neck wing
          pts: [[-2.08, 0.24], [-2.02, 0.78], [-1.20, 0.96], [-0.35, 1.22], [0.38, 1.18], [0.98, 0.76], [2.02, 0.56], [2.12, 0.30], [2.00, 0.20]],
        },
        jz2_gte: {
          color: 0xf59e0b, width: 1.72, wing: 'supra',
          // Toyota Supra MK4: long swooping nose, bubble hatch, iconic hoop wing
          pts: [[-2.10, 0.24], [-2.04, 0.76], [-1.25, 0.86], [-0.55, 1.18], [0.22, 1.18], [0.88, 0.78], [2.08, 0.60], [2.15, 0.30], [2.04, 0.20]],
        },
        coyote_v8: {
          color: 0xef4444, width: 1.78, wing: 'lip',
          // Ford Mustang GT: long muscular flat hood + fastback deck
          pts: [[-2.18, 0.26], [-2.12, 0.82], [-1.52, 0.86], [-0.72, 1.24], [0.18, 1.24], [0.76, 0.86], [2.14, 0.78], [2.20, 0.36], [2.08, 0.24]],
        },
        rotary_13b: {
          color: 0xeab308, width: 1.66, wing: 'lip',
          // Mazda RX-7 FD3S: ultra-low sleek curved sports coupe
          pts: [[-1.98, 0.22], [-1.92, 0.70], [-1.18, 0.78], [-0.48, 1.12], [0.24, 1.12], [0.86, 0.74], [1.96, 0.54], [2.04, 0.28], [1.92, 0.20]],
        },
        lexus_lfa_v10: {
          color: 0xf8fafc, width: 1.76, wing: 'lip',
          // Lexus LFA: sharp low wedge supercar nose, rearward cabin
          pts: [[-2.08, 0.22], [-2.02, 0.76], [-1.35, 0.84], [-0.62, 1.14], [0.16, 1.14], [0.84, 0.76], [2.06, 0.54], [2.14, 0.28], [2.02, 0.20]],
        },
      };
      const prof = CAR_PROFILES[eng.id] || CAR_PROFILES.s54;

      const shape = new THREE.Shape();
      prof.pts.forEach(([z, y], idx) => {
        if (idx === 0) shape.moveTo(z, y);
        else shape.lineTo(z, y);
      });
      shape.closePath();

      const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: prof.width,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.06,
        bevelSegments: 3,
      });
      // ExtrudeGeometry builds in XY plane along +Z; rotate so profile X->+Z (car length) and extrude depth->X (car width)
      extrudeGeo.translate(0, 0, -prof.width / 2);
      extrudeGeo.rotateY(-Math.PI / 2);

      const sculptedMat = new THREE.MeshPhysicalMaterial({
        color: prof.color,
        transparent: true,
        opacity: 0.20,
        roughness: 0.16,
        metalness: 0.55,
        depthWrite: false,
      });
      const sculptedMesh = new THREE.Mesh(extrudeGeo, sculptedMat);
      this.bodyShellGroup.add(sculptedMesh);

      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(extrudeGeo, 24),
        new THREE.LineBasicMaterial({ color: prof.color, transparent: true, opacity: 0.38 })
      );
      this.bodyShellGroup.add(wire);

      // Car-specific Rear Wing
      if (prof.wing === 'gt3') {
        addGhostBox(1.66, 0.05, 0.30, 0, 1.06, -1.88);
        addGhostBox(0.06, 0.32, 0.16, -0.45, 0.90, -1.84);
        addGhostBox(0.06, 0.32, 0.16, 0.45, 0.90, -1.84);
      } else if (prof.wing === 'supra') {
        addGhostBox(1.62, 0.06, 0.24, 0, 1.00, -1.88);
        addGhostBox(0.06, 0.24, 0.22, -0.76, 0.86, -1.88);
        addGhostBox(0.06, 0.24, 0.22, 0.76, 0.86, -1.88);
      }

      const wheelCoords = [
        [-prof.width / 2 - 0.06, 0.34, 1.32],
        [prof.width / 2 + 0.06, 0.34, 1.32],
        [-prof.width / 2 - 0.06, 0.34, -1.32],
        [prof.width / 2 + 0.06, 0.34, -1.32],
      ];
      for (const [wx, wy, wz] of wheelCoords) {
        const wGroup = new THREE.Group();
        wGroup.position.set(wx, wy, wz);
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 22), wheelMat);
        tire.rotation.z = Math.PI / 2;
        wGroup.add(tire);
        const rim = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.42, 0.05), darkMetalMat);
        wGroup.add(rim);
        this.bodyShellGroup.add(wGroup);
        this.wheels.push(wGroup);
      }
    }

    // --- 2. Semi-Translucent Engine Block, Crankshaft, Conrods & Pistons ---
    const engZ = isF1 ? -0.45 : 1.05; // Mid-engine for F1, front-engine for road coupes
    const engY = 0.52;
    const engGroup = new THREE.Group();
    engGroup.position.set(0, engY, engZ);
    this.rootGroup.add(engGroup);

    const cylCount = eng.cylinders;
    const isInline = eng.layout.includes('Inline') || eng.layout.includes('Rotor');
    const isFlat = eng.layout.includes('Flat-6');
    const rows = isInline ? cylCount : Math.ceil(cylCount / 2);
    const spacing = Math.min(0.145, 0.82 / Math.max(1, rows));
    const blockLen = rows * spacing + 0.16;

    // Translucent Engine Block Casing
    const blockW = isFlat ? 0.68 : isInline ? 0.28 : 0.48;
    const blockH = isFlat ? 0.26 : 0.42;
    const blockGeo = new THREE.BoxGeometry(blockW, blockH, blockLen);
    const blockMesh = new THREE.Mesh(blockGeo, blockGlassMat);
    blockMesh.position.set(0, 0.08, 0);
    engGroup.add(blockMesh);
    engGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(blockGeo), new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.4,
    })).translateY(0.08));

    // Rotating Crankshaft inside the block
    this.crankshaft = new THREE.Group();
    const crankRod = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, blockLen + 0.06, 12), metalMat);
    crankRod.rotation.x = Math.PI / 2;
    this.crankshaft.add(crankRod);
    engGroup.add(this.crankshaft);

    // Individual Translucent Cylinder Liners + Moving Pistons + Connecting Rods + Spark Glow
    const linerMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const headerStartPoints = [];
    for (let c = 0; c < cylCount; c++) {
      const row = isInline ? c : Math.floor(c / 2);
      const zOff = (row - (rows - 1) / 2) * spacing;
      let bankAngle = 0;
      let bankSide = 1; // +1 = right side, -1 = left side
      if (!isInline) {
        bankSide = c % 2 === 0 ? -1 : 1;
        bankAngle = bankSide * (isFlat ? Math.PI * 0.47 : Math.PI * 0.24);
      }

      const cylHolder = new THREE.Group();
      cylHolder.position.set(0, 0, zOff);
      cylHolder.rotation.z = bankAngle;
      engGroup.add(cylHolder);

      // Cylinder sleeve liner
      const liner = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.24, 14, 1, true), linerMat);
      liner.position.y = 0.14;
      cylHolder.add(liner);

      // Piston + Connecting Rod
      const pMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.065, 14), metalMat);
      const rodMesh = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.13, 0.018), darkMetalMat);
      const sparkDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.032, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 })
      );
      sparkDot.position.y = 0.24;
      cylHolder.add(rodMesh);
      cylHolder.add(pMesh);
      cylHolder.add(sparkDot);

      const angleDeg = eng.firingAngles[c] || 0;
      this.pistons.push({ mesh: pMesh, rod: rodMesh, spark: sparkDot, phaseDeg: angleDeg });

      // World-space exhaust port exit point for this cylinder's primary header runner
      const portLocal = new THREE.Vector3(isInline ? 0.13 : bankSide * 0.09, 0.21, 0);
      portLocal.applyAxisAngle(new THREE.Vector3(0, 0, 1), bankAngle);
      headerStartPoints.push({
        pos: new THREE.Vector3(portLocal.x, engY + portLocal.y, engZ + zOff),
        side: isInline ? 1 : bankSide,
        index: c,
      });
    }

    // --- 3. Intake / ITBs / Turbocharger / Supercharger on Top/Side of Engine ---
    if (physics.intake.forcedInduction === 'turbo') {
      // 3D Turbocharger snail + spinning compressor wheel!
      const turboGroup = new THREE.Group();
      turboGroup.position.set(0.28, 0.16, 0.18);
      const housing = new THREE.Mesh(
        new THREE.TorusGeometry(0.09, 0.042, 12, 20),
        new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45, metalness: 0.6 })
      );
      turboGroup.add(housing);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.03, 10), metalMat);
      wheel.rotation.x = Math.PI / 2;
      turboGroup.add(wheel);
      this.turboWheel = wheel;
      engGroup.add(turboGroup);
    } else if (physics.intake.forcedInduction === 'supercharger') {
      const blower = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, blockLen * 0.85), darkMetalMat);
      blower.position.set(0, 0.34, 0);
      engGroup.add(blower);
    } else if (cfg.intakeId === 'itb') {
      // Carbon ITB velocity stacks / plenum trumpets
      const trumpetMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.2 });
      for (let c = 0; c < Math.min(cylCount, 12); c++) {
        const row = isInline ? c : Math.floor(c / 2);
        const zOff = (row - (rows - 1) / 2) * spacing;
        const xOff = isInline ? -0.10 : (c % 2 === 0 ? -0.09 : 0.09);
        const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.02, 0.10, 10), trumpetMat);
        stack.position.set(xOff, 0.32, zOff);
        engGroup.add(stack);
      }
    }

    // --- 4. Flywheel, Translucent Transmission Gearbox & Spinning Driveshaft ---
    const fwZ = engZ - blockLen / 2 - 0.06;
    this.flywheelMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 24), metalMat);
    this.flywheelMesh.rotation.x = Math.PI / 2;
    this.flywheelMesh.position.set(0, engY, fwZ);
    this.rootGroup.add(this.flywheelMesh);

    const gbLen = 0.68;
    const gbZ = fwZ - gbLen / 2 - 0.04;
    const gbGeo = new THREE.CylinderGeometry(0.13, 0.17, gbLen, 14);
    gbGeo.rotateX(Math.PI / 2);
    const gbMesh = new THREE.Mesh(gbGeo, transGlassMat);
    gbMesh.position.set(0, engY - 0.02, gbZ);
    this.rootGroup.add(gbMesh);
    this.rootGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(gbGeo), new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.35,
    })).translateY(engY - 0.02).translateZ(gbZ));

    // Spinning Driveshaft + Rear Differential (for front-engine cars)
    if (!isF1) {
      const dsStart = gbZ - gbLen / 2;
      const dsEnd = -1.32;
      const dsLen = Math.max(0.4, dsStart - dsEnd);
      this.driveshaftMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, dsLen, 12), metalMat);
      this.driveshaftMesh.rotation.x = Math.PI / 2;
      this.driveshaftMesh.position.set(0, 0.38, (dsStart + dsEnd) / 2);
      this.rootGroup.add(this.driveshaftMesh);

      const diff = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 14), transGlassMat);
      diff.position.set(0, 0.35, -1.32);
      this.rootGroup.add(diff);
    }

    // --- 5. Full End-to-End Semi-Translucent Exhaust System (Headers -> Collector -> Midpipe/Cat/X-Pipe -> Muffler -> Tailpipes) ---
    const isTi = cfg.mufflerId === 'titanium';
    const pipeBaseColor = isTi ? 0x60a5fa : 0xd97706; // Titanium blue-silver vs Stainless/Inconel warm bronze
    const headerMat = new THREE.MeshPhysicalMaterial({
      color: pipeBaseColor,
      transparent: true,
      opacity: 0.55,
      metalness: 0.78,
      roughness: 0.22,
      emissive: new THREE.Color(0x000000),
    });
    const midpipeMat = new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.42,
      metalness: 0.72,
      roughness: 0.28,
      emissive: new THREE.Color(0x000000),
    });
    this.exhaustMaterials.push(headerMat, midpipeMat);

    // Build individual curved primary header tubes from EVERY cylinder to collector(s)!
    const collectorZ = engZ - blockLen / 2 - 0.25;
    const collectorY = 0.26;
    const unequal = cfg.headersId === 'unequal';

    for (const hp of headerStartPoints) {
      const colX = isInline ? 0.22 : hp.side * 0.26;
      const bowOut = unequal && hp.index % 2 === 1 ? 0.16 : 0.08;
      const midPt = new THREE.Vector3(
        hp.pos.x + hp.side * bowOut,
        (hp.pos.y + collectorY) * 0.5 - 0.04,
        (hp.pos.z + collectorZ) * 0.5
      );
      const endPt = new THREE.Vector3(colX, collectorY, collectorZ);
      const curve = new THREE.CatmullRomCurve3([hp.pos, midPt, endPt]);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.021, 8, false), headerMat);
      this.rootGroup.add(tube);
    }

    // Dual (or single F1) Midpipe -> Catalytic Converter / X-Pipe -> Muffler -> Rear Tailpipes
    const pipeSides = isF1 ? [0] : [-0.26, 0.26];
    const xPipeZ = isF1 ? -1.15 : -0.35;
    const mufflerZ = -1.62;
    const tipZ = -2.08;

    for (const sx of pipeSides) {
      const startX = isInline ? 0.22 : sx;
      const midX = isF1 ? 0 : cfg.midpipeId !== 'stock_cat' ? sx * 0.32 : sx * 0.78; // X-pipe pinches inward!
      const tipX = isF1 ? 0 : sx * 1.65;

      const pathPts = [
        new THREE.Vector3(startX, collectorY, collectorZ),
        new THREE.Vector3(midX, 0.23, xPipeZ),
        new THREE.Vector3(sx * 1.15, 0.24, -1.18),
        new THREE.Vector3(tipX, 0.26, mufflerZ),
        new THREE.Vector3(tipX, 0.26, tipZ),
      ];
      const fullCurve = new THREE.CatmullRomCurve3(pathPts);
      this.exhaustPaths.push(fullCurve);

      const midTube = new THREE.Mesh(new THREE.TubeGeometry(fullCurve, 32, 0.034, 10, false), midpipeMat);
      this.rootGroup.add(midTube);

      // Catalytic Converter Canister (visible on Stock Cat & Sport Cat, absent on Catless!)
      if (cfg.midpipeId !== 'catless') {
        const catLen = cfg.midpipeId === 'stock_cat' ? 0.34 : 0.22;
        const catRad = cfg.midpipeId === 'stock_cat' ? 0.072 : 0.056;
        const cat = new THREE.Mesh(
          new THREE.CylinderGeometry(catRad, catRad, catLen, 14),
          new THREE.MeshPhysicalMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.38, metalness: 0.6 })
        );
        cat.rotation.x = Math.PI / 2;
        cat.position.set(midX, 0.23, xPipeZ + 0.16);
        this.rootGroup.add(cat);
      }

      // Muffler Canister (hidden on Straight Pipe / Muffler Delete!)
      if (cfg.mufflerId !== 'straight') {
        const mufRad = cfg.mufflerId === 'stock' ? 0.11 : 0.082;
        const muf = new THREE.Mesh(
          new THREE.CylinderGeometry(mufRad, mufRad, 0.42, 16),
          new THREE.MeshPhysicalMaterial({
            color: isTi ? 0x60a5fa : 0x94a3b8,
            transparent: true,
            opacity: 0.36,
            metalness: 0.8,
          })
        );
        muf.rotation.x = Math.PI / 2;
        muf.position.set(tipX, 0.26, mufflerZ);
        this.rootGroup.add(muf);
      }

      // Rear Exhaust Tip + Overrun Flame Cone
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.18, 16), headerMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(tipX, 0.26, tipZ);
      this.rootGroup.add(tip);

      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.075, 0.52, 10),
        new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0 })
      );
      flame.rotation.x = -Math.PI / 2;
      flame.position.set(tipX, 0.26, tipZ - 0.32);
      this.rootGroup.add(flame);
      this.flameCones.push(flame);
    }

    // Animated Exhaust Gas Pulse Spheres traveling end-to-end inside the translucent exhaust pipes!
    const pulseCount = 14;
    for (let i = 0; i < pulseCount; i++) {
      const pMat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.85,
      });
      const pMesh = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), pMat);
      this.rootGroup.add(pMesh);
      this.gasParticles.push({
        mesh: pMesh,
        pathIdx: i % this.exhaustPaths.length,
        u: (i / pulseCount),
      });
    }

    this.buildSignature = this._getSignature(physics);
  }

  render(dt, physics) {
    if (!this.ready || this.failed) return;

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w > 40 && h > 40) {
      const curSize = this.renderer.getSize(new this.THREE.Vector2());
      if (Math.abs(curSize.x - w) > 2 || Math.abs(curSize.y - h) > 2) {
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
      }
    }

    // Rebuild 3D powertrain & exhaust whenever engine, intake, headers, midpipe, or muffler changes!
    if (this.buildSignature !== this._getSignature(physics)) {
      this._rebuildModel(physics);
    }

    // Spin wheels, crankshaft, flywheel, driveshaft & turbo wheel
    const wheelOmega = physics.speedMps / 0.34;
    for (const wGroup of this.wheels) wGroup.rotation.x += wheelOmega * dt;

    const crankSpin = (physics.rpm / 60) * Math.PI * 2 * 0.05 * dt;
    if (this.crankshaft) this.crankshaft.rotation.z += crankSpin;
    if (this.flywheelMesh) this.flywheelMesh.rotation.y += crankSpin;
    if (this.driveshaftMesh && physics.gear !== 0) this.driveshaftMesh.rotation.y += wheelOmega * 3.5 * dt;
    if (this.turboWheel) this.turboWheel.rotation.y += (physics.turboRpm / 6000) * dt * 12;

    // Animate 3D pistons, connecting rods & spark flashes
    this.visCrank = (this.visCrank + (physics.rpm / 60) * 360 * 0.045 * dt) % 720;
    for (const p of this.pistons) {
      const deg = (this.visCrank - p.phaseDeg + 720) % 720;
      const rad = (deg * Math.PI) / 180;
      const yPos = 0.14 + Math.cos(rad) * 0.048;
      p.mesh.position.y = yPos;
      p.rod.position.y = yPos * 0.5;
      p.rod.rotation.z = Math.sin(rad) * 0.24;

      const firing = physics.running && deg > 345 && deg < 415;
      p.spark.visible = firing;
      if (firing) {
        p.spark.material.color.setHex(deg < 365 ? 0x38bdf8 : 0xf97316);
      }
    }

    // Animate glowing exhaust gas pulses racing from engine headers -> midpipe -> muffler -> tailpipe!
    const rpmNorm = Math.min(1, physics.rpm / physics.engine.redlineRpm);
    const gasSpeed = physics.running ? 0.55 + rpmNorm * 2.4 + physics.load * 1.1 : 0;
    for (const gp of this.gasParticles) {
      const curve = this.exhaustPaths[gp.pathIdx];
      if (!curve) continue;
      gp.u = (gp.u + gasSpeed * dt) % 1.0;
      const pt = curve.getPointAt(gp.u);
      gp.mesh.position.copy(pt);
      gp.mesh.visible = physics.running;
      // Cool from bright yellow-orange near headers to warm ember at tailpipe
      gp.mesh.material.color.setHSL(0.06 - gp.u * 0.04, 1.0, 0.58 - gp.u * 0.14);
      gp.mesh.material.opacity = (0.3 + physics.load * 0.65) * (1 - gp.u * 0.35);
    }

    // Exhaust header thermal glow + overrun flame cones
    for (const ev of physics.events) {
      if (ev.type === 'overrunPop' || ev.type === 'upshiftPop') {
        this.flameTimer = Math.max(this.flameTimer, 0.15);
      }
    }
    this.flameTimer = Math.max(0, this.flameTimer - dt);

    const heatGlow = physics.running ? Math.min(1, physics.load * rpmNorm * 1.15) : 0;
    for (const mat of this.exhaustMaterials) {
      mat.emissive.setRGB(heatGlow * 0.85, heatGlow * 0.20, 0);
    }
    for (const flame of this.flameCones) {
      const show = this.flameTimer > 0;
      flame.visible = show;
      if (show) {
        flame.material.opacity = Math.min(0.92, this.flameTimer * 7);
        flame.scale.set(1, 0.75 + Math.random() * 0.55, 1);
      }
    }

    // Smoothly glide camera to active preset + orbit & scroll-zoom
    const preset = CAMERA_PRESETS[this.cameraMode] || CAMERA_PRESETS.e2e_xray;
    const lerp = Math.min(1, dt * 4.5);
    for (let k = 0; k < 3; k++) {
      this.camPos[k] += (preset.pos[k] - this.camPos[k]) * lerp;
      this.camTarget[k] += (preset.target[k] - this.camTarget[k]) * lerp;
    }

    const dx = (this.camPos[0] - this.camTarget[0]) * this.zoomScale;
    const dy = (this.camPos[1] - this.camTarget[1]) * this.zoomScale;
    const dz = (this.camPos[2] - this.camTarget[2]) * this.zoomScale;
    const cosY = Math.cos(this.orbitYaw);
    const sinY = Math.sin(this.orbitYaw);

    this.camera.position.set(
      this.camTarget[0] + dx * cosY - dz * sinY,
      Math.max(0.22, this.camTarget[1] + dy + this.orbitPitch * 2.2),
      this.camTarget[2] + dx * sinY + dz * cosY
    );
    this.camera.lookAt(this.camTarget[0], this.camTarget[1], this.camTarget[2]);

    this.renderer.render(this.scene, this.camera);
  }
}
