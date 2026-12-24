import {
  ENGINES,
  INTAKES,
  EXHAUST_HEADERS,
  EXHAUST_MIDPIPES,
  EXHAUST_MUFFLERS,
  TRANSMISSIONS,
  FINAL_DRIVES,
  FLYWHEELS,
  AERO_SETUPS,
  LISTENER_POSITIONS,
} from './presets.js';
import { DrivetrainPhysics } from './physics.js';
import { TRACKS, TrackDriver } from './track-driver.js';
import { SoundEngine, AUDIO_MODES } from './audio/sound-engine.js';
import { InstrumentCluster } from './ui/gauges.js';
import { PedalController } from './ui/pedals.js';
import { isDrivingKey, releaseFocusAfterPointerChange } from './ui/keyboard.js';
import { EngineCutawayView } from './ui/engine-cutaway.js';
import { ListenerMapView } from './ui/listener-map.js';
import { DynoGraphView } from './ui/dyno-graph.js';
import { TrackMapView } from './ui/track-map.js';
import { CarScene3D } from './ui/scene-3d.js';

const STORAGE_KEY = 'dyno_engine_sim_settings_v2';

const physics = new DrivetrainPhysics();
const trackDriver = new TrackDriver();
const sound = new SoundEngine();

const cluster = new InstrumentCluster({
  tachCanvas: document.getElementById('tachCanvas'),
  speedCanvas: document.getElementById('speedCanvas'),
  scopeCanvas: document.getElementById('scopeCanvas'),
});

const cutaway = new EngineCutawayView(document.getElementById('cutawayCanvas'));
const listenerMap = new ListenerMapView(document.getElementById('listenerCanvas'), {
  onSelectPosition: (posId) => setListenerPosition(posId),
});
const dynoGraph = new DynoGraphView(document.getElementById('dynoCanvas'));
const trackMap = new TrackMapView(document.getElementById('trackMapCanvas'));
const scene3d = new CarScene3D(document.getElementById('scene3dContainer'));

// UI Elements
const tabSimpleBtn = document.getElementById('tabSimpleBtn');
const tabAdvancedBtn = document.getElementById('tabAdvancedBtn');
const ignitionBtn = document.getElementById('ignitionBtn');
const ignitionLabel = document.getElementById('ignitionLabel');
const blipBtn = document.getElementById('blipBtn');
const demoPullBtn = document.getElementById('demoPullBtn');
const resetBtn = document.getElementById('resetBtn');
const audioModeBtn = document.getElementById('audioModeBtn');
const e2eCamBtn = document.getElementById('e2eCamBtn');
const toggleBodyBtn = document.getElementById('toggleBodyBtn');
const muteBtn = document.getElementById('muteBtn');
const volumeSlider = document.getElementById('volumeSlider');
const unitToggleBtn = document.getElementById('unitToggleBtn');
const activeBuildSummary = document.getElementById('activeBuildSummary');
const telemetryReadout = document.getElementById('telemetryReadout');
const shiftLeds = Array.from(document.querySelectorAll('#shiftLights .shift-led'));

const enginePresetGrid = document.getElementById('enginePresetGrid');
const engineRedlineBadge = document.getElementById('engineRedlineBadge');
const engineDesc = document.getElementById('engineDesc');
const autoMatchBuildToggle = document.getElementById('autoMatchBuildToggle');

// 2D Listener Position Elements
const listenerBadge = document.getElementById('listenerBadge');
const listenerBtnRow = document.getElementById('listenerBtnRow');
const listenerDesc = document.getElementById('listenerDesc');

const intakeSelect = document.getElementById('intakeSelect');
const intakeDesc = document.getElementById('intakeDesc');
const headersSelect = document.getElementById('headersSelect');
const headersDesc = document.getElementById('headersDesc');
const midpipeSelect = document.getElementById('midpipeSelect');
const midpipeDesc = document.getElementById('midpipeDesc');
const mufflerSelect = document.getElementById('mufflerSelect');
const mufflerDesc = document.getElementById('mufflerDesc');
const runnerLenSlider = document.getElementById('runnerLenSlider');
const runnerLenVal = document.getElementById('runnerLenVal');
const pipeDiaSlider = document.getElementById('pipeDiaSlider');
const pipeDiaVal = document.getElementById('pipeDiaVal');

const transSelect = document.getElementById('transSelect');
const transDesc = document.getElementById('transDesc');
const transBadge = document.getElementById('transBadge');
const finalDriveSelect = document.getElementById('finalDriveSelect');
const flywheelSelect = document.getElementById('flywheelSelect');

const aeroSelect = document.getElementById('aeroSelect');
const aeroDesc = document.getElementById('aeroDesc');
const aeroCdBadge = document.getElementById('aeroCdBadge');
const wingTrimSlider = document.getElementById('wingTrimSlider');
const wingTrimVal = document.getElementById('wingTrimVal');
const aeroDragVal = document.getElementById('aeroDragVal');
const aeroDownforceVal = document.getElementById('aeroDownforceVal');
const aeroPowerVal = document.getElementById('aeroPowerVal');

// Performance Timer Elements
const perf0to60 = document.getElementById('perf0to60');
const perf0to100 = document.getElementById('perf0to100');
const perfQuarter = document.getElementById('perfQuarter');
const perfElapsed = document.getElementById('perfElapsed');

// AI Track & City Auto-Drive Elements
const trackSelect = document.getElementById('trackSelect');
const trackDriveBtn = document.getElementById('trackDriveBtn');
const trackHudBadge = document.getElementById('trackHudBadge');
const trackSectorLabel = document.getElementById('trackSectorLabel');
const trackLapPct = document.getElementById('trackLapPct');
const trackProgressFill = document.getElementById('trackProgressFill');

// Combustion & ECU Elements
const cutawaySpeedSelect = document.getElementById('cutawaySpeedSelect');
const combStatusBadge = document.getElementById('combStatusBadge');
const combMapVal = document.getElementById('combMapVal');
const combAirVal = document.getElementById('combAirVal');
const combFuelVal = document.getElementById('combFuelVal');
const combSparkVal = document.getElementById('combSparkVal');
const combFlowVal = document.getElementById('combFlowVal');
const afrSlider = document.getElementById('afrSlider');
const afrVal = document.getElementById('afrVal');
const timingSlider = document.getElementById('timingSlider');
const timingVal = document.getElementById('timingVal');
const autoTimingToggle = document.getElementById('autoTimingToggle');

const gearButtonsEl = document.getElementById('gearButtons');
const shiftUpBtn = document.getElementById('shiftUpBtn');
const shiftDownBtn = document.getElementById('shiftDownBtn');
const autoClutchToggle = document.getElementById('autoClutchToggle');
const autoBlipToggle = document.getElementById('autoBlipToggle');

let audioStarted = false;
let blipTimer = 0;
let uiMode = 'simple'; // 'simple' | 'advanced'

function setUiMode(mode, { forceS54 = false } = {}) {
  uiMode = mode === 'simple' ? 'simple' : 'advanced';
  const isSimple = uiMode === 'simple';
  document.body.classList.toggle('mode-simple', isSimple);
  tabSimpleBtn.classList.toggle('active', isSimple);
  tabSimpleBtn.setAttribute('aria-selected', String(isSimple));
  tabAdvancedBtn.classList.toggle('active', !isSimple);
  tabAdvancedBtn.setAttribute('aria-selected', String(!isSimple));

  if (isSimple) {
    sound.setAudioMode('gas');
    audioModeBtn.textContent = AUDIO_MODES.gas;
  }

  if (isSimple && forceS54 && physics.config.engineId !== 's54') {
    physics.applyEngineDefaults('s54', true);
    syncUIWithConfig();
    if (audioStarted) sound.applyConfig(physics);
  }
}

function saveSettings() {
  try {
    const payload = {
      config: { ...physics.config },
      soundMode: sound.audioMode,
      volume: Number(volumeSlider.value),
      userMuted: sound.muted,
      unit: cluster.unit,
      afr: physics.combustion.targetAfr,
      autoTiming: physics.combustion.autoTiming,
      manualTimingDeg: physics.combustion.manualTimingDeg,
      cutawaySpeed: Number(cutawaySpeedSelect.value),
      showBodyShell: scene3d.showBodyShell,
      trackId: trackDriver.trackId,
      uiMode,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {}
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data.config && typeof data.config === 'object') {
      if (data.config.engineId && ENGINES[data.config.engineId]) {
        physics.config.engineId = data.config.engineId;
        physics.rpm = ENGINES[data.config.engineId].idleRpm;
      }
      if (data.config.intakeId && INTAKES[data.config.intakeId]) physics.config.intakeId = data.config.intakeId;
      if (data.config.headersId && EXHAUST_HEADERS[data.config.headersId]) physics.config.headersId = data.config.headersId;
      if (data.config.midpipeId && EXHAUST_MIDPIPES[data.config.midpipeId]) physics.config.midpipeId = data.config.midpipeId;
      if (data.config.mufflerId && EXHAUST_MUFFLERS[data.config.mufflerId]) physics.config.mufflerId = data.config.mufflerId;
      if (data.config.transmissionId && TRANSMISSIONS[data.config.transmissionId]) physics.config.transmissionId = data.config.transmissionId;
      if (typeof data.config.finalDrive === 'number') physics.config.finalDrive = data.config.finalDrive;
      if (data.config.flywheelId) physics.config.flywheelId = data.config.flywheelId;
      if (data.config.aeroId && AERO_SETUPS[data.config.aeroId]) physics.config.aeroId = data.config.aeroId;
      if (typeof data.config.wingTrim === 'number') physics.config.wingTrim = data.config.wingTrim;
      if (typeof data.config.runnerLenScale === 'number') physics.config.runnerLenScale = data.config.runnerLenScale;
      if (typeof data.config.pipeDiaScale === 'number') physics.config.pipeDiaScale = data.config.pipeDiaScale;
      if (data.config.listenerId && LISTENER_POSITIONS[data.config.listenerId]) physics.config.listenerId = data.config.listenerId;
      if (typeof data.config.autoMatchBuild === 'boolean') physics.config.autoMatchBuild = data.config.autoMatchBuild;
      if (typeof data.config.autoClutch === 'boolean') physics.config.autoClutch = data.config.autoClutch;
      if (typeof data.config.autoBlip === 'boolean') physics.config.autoBlip = data.config.autoBlip;
    }
    // Older saves have `audioMode`. It is ignored, so that everyone starts on the gas simulation once.
    if (data.soundMode in AUDIO_MODES) {
      sound.setAudioMode(data.soundMode);
      audioModeBtn.textContent = AUDIO_MODES[sound.audioMode];
    }
    if (typeof data.volume === 'number') {
      volumeSlider.value = String(Math.max(0, Math.min(100, data.volume)));
      sound.setVolume(Number(volumeSlider.value) / 100);
    }
    // The older 'muted' key is ignored on purpose: it stored the old muted-by-default state, not a choice
    if (typeof data.userMuted === 'boolean') {
      sound.setMuted(data.userMuted);
      muteBtn.textContent = data.userMuted ? '🔇' : '🔊';
    }
    if (data.unit === 'mph' || data.unit === 'kmh') {
      cluster.unit = data.unit;
      unitToggleBtn.textContent = data.unit === 'mph' ? 'MPH' : 'KM/H';
    }
    if (typeof data.afr === 'number') {
      physics.combustion.targetAfr = data.afr;
      afrSlider.value = String(data.afr);
      afrVal.textContent = `${data.afr.toFixed(1)} : 1`;
    }
    if (typeof data.autoTiming === 'boolean') {
      physics.combustion.autoTiming = data.autoTiming;
      autoTimingToggle.checked = data.autoTiming;
      timingSlider.disabled = data.autoTiming;
    }
    if (typeof data.manualTimingDeg === 'number') {
      physics.combustion.manualTimingDeg = data.manualTimingDeg;
      timingSlider.value = String(data.manualTimingDeg);
      timingVal.textContent = physics.combustion.autoTiming ? 'AUTO' : `${data.manualTimingDeg}° BTDC`;
    }
    if (typeof data.cutawaySpeed === 'number') {
      cutaway.setVisualScale(data.cutawaySpeed);
      cutawaySpeedSelect.value = String(data.cutawaySpeed);
    }
    if (typeof data.showBodyShell === 'boolean') {
      scene3d.showBodyShell = data.showBodyShell;
      toggleBodyBtn.textContent = data.showBodyShell ? 'Ghost Body: ON' : 'Ghost Body: OFF';
    }
    if (data.trackId && TRACKS[data.trackId]) {
      trackDriver.trackId = data.trackId;
      trackSelect.value = data.trackId;
      trackSectorLabel.textContent = trackDriver.track.description;
    }
    if (data.uiMode === 'simple' || data.uiMode === 'advanced') {
      setUiMode(data.uiMode);
    }
  } catch (_) {}
}

async function ensureAudioStarted() {
  if (!audioStarted) {
    try {
      await sound.init();
      audioStarted = true;
      physics.running = true;
      sound.applyConfig(physics);
      updateIgnitionUI();
    } catch (err) {
      console.error('Audio init failed:', err);
    }
  } else if (sound.ctx && sound.ctx.state === 'suspended') {
    await sound.ctx.resume();
  }
}

function updateIgnitionUI() {
  if (audioStarted && physics.running) {
    ignitionBtn.classList.add('running');
    ignitionLabel.textContent = 'ENGINE ON';
  } else if (audioStarted && !physics.running) {
    ignitionBtn.classList.remove('running');
    ignitionLabel.textContent = 'IGNITION OFF';
  } else {
    ignitionBtn.classList.remove('running');
    ignitionLabel.textContent = 'START ENGINE';
  }
}

function stopTrackDriverUI() {
  if (trackDriver.active) {
    trackDriver.stop(physics);
    physics.trackDriverActive = false;
  }
  trackDriveBtn.classList.remove('active');
  trackDriveBtn.textContent = '▶ Auto-Drive';
  trackHudBadge.textContent = 'STANDBY';
  trackHudBadge.className = 'mono-pill';
  trackSectorLabel.textContent = trackDriver.track.description;
  trackLapPct.textContent = '0%';
  trackProgressFill.style.width = '0%';
}

const pedals = new PedalController({
  clutchEl: document.getElementById('clutchPedal'),
  brakeEl: document.getElementById('brakePedal'),
  throttleEl: document.getElementById('throttlePedal'),
  holdToggleEl: document.getElementById('holdThrottleToggle'),
  onUserInteract: () => {
    ensureAudioStarted();
    if (physics.demoPullActive) {
      physics.stopDemoPull();
      demoPullBtn.classList.remove('active');
      demoPullBtn.textContent = 'Dyno Pull 1→4';
    }
    if (trackDriver.active) {
      stopTrackDriverUI();
    }
  },
});

// Populate Select Controls
function populateSelect(selectEl, itemsObj) {
  selectEl.innerHTML = '';
  for (const item of Object.values(itemsObj)) {
    const opt = document.createElement('option');
    opt.value = item.id;
    opt.textContent = item.name;
    selectEl.appendChild(opt);
  }
}

function populateEngineCards() {
  enginePresetGrid.innerHTML = '';
  for (const eng of Object.values(ENGINES)) {
    const btn = document.createElement('button');
    btn.className = 'engine-card';
    btn.dataset.engineId = eng.id;
    btn.innerHTML = `
      <div>
        <span class="engine-card-title">${eng.name}</span>
        <span class="engine-card-sub">${eng.subtitle}</span>
      </div>
      <span class="engine-card-rpm">${(eng.redlineRpm / 1000).toFixed(1)}k RPM</span>
    `;
    btn.addEventListener('click', () => {
      ensureAudioStarted();
      physics.applyEngineDefaults(eng.id);
      syncUIWithConfig();
      sound.applyConfig(physics);
      saveSettings();
    });
    enginePresetGrid.appendChild(btn);
  }
}

function setListenerPosition(posId) {
  if (!LISTENER_POSITIONS[posId]) return;
  ensureAudioStarted();
  physics.config.listenerId = posId;
  scene3d.setCameraPreset(posId);
  syncListenerUI();
  sound.applyConfig(physics);
  saveSettings();
}

function populateListenerButtons() {
  listenerBtnRow.innerHTML = '';
  for (const pos of Object.values(LISTENER_POSITIONS)) {
    const btn = document.createElement('button');
    btn.className = 'listener-btn';
    btn.dataset.posId = pos.id;
    btn.textContent = pos.shortName;
    btn.addEventListener('click', () => setListenerPosition(pos.id));
    listenerBtnRow.appendChild(btn);
  }
}

function syncListenerUI() {
  const pos = physics.listener;
  listenerBadge.textContent = `${pos.num}. ${pos.name.toUpperCase()}`;
  listenerDesc.textContent = pos.description;
  for (const btn of listenerBtnRow.querySelectorAll('.listener-btn')) {
    btn.classList.toggle('active', btn.dataset.posId === pos.id);
  }
}

function populateGearButtons() {
  gearButtonsEl.innerHTML = '';
  const maxGear = physics.getMaxGear();
  const gears = [-1, 0];
  for (let g = 1; g <= maxGear; g++) gears.push(g);

  for (const g of gears) {
    const btn = document.createElement('button');
    btn.className = 'gear-btn';
    btn.dataset.gear = String(g);
    if (g >= 1) {
      const maxSpd = Math.round(physics.getGearMaxSpeed(g, cluster.unit));
      btn.innerHTML = `<span>${g}</span><small class="gear-spd">${maxSpd}</small>`;
      btn.title = `Gear ${g} (max ${maxSpd} ${cluster.unit.toUpperCase()} at redline)`;
    } else {
      btn.textContent = g === -1 ? 'R' : 'N';
    }
    btn.addEventListener('click', () => {
      ensureAudioStarted();
      physics.requestShift(g);
    });
    gearButtonsEl.appendChild(btn);
  }
}

function updateActiveGearUI() {
  const btns = gearButtonsEl.querySelectorAll('.gear-btn');
  for (const btn of btns) {
    const g = Number(btn.dataset.gear);
    btn.classList.toggle('active', g === physics.gear && g !== -1);
    btn.classList.toggle('active-rev', g === physics.gear && g === -1);
  }
}

function syncUIWithConfig() {
  const cfg = physics.config;

  // Engine cards
  for (const card of enginePresetGrid.querySelectorAll('.engine-card')) {
    card.classList.toggle('selected', card.dataset.engineId === cfg.engineId);
  }
  engineRedlineBadge.textContent = `REDLINE ${physics.engine.redlineRpm.toLocaleString()} RPM`;
  engineDesc.textContent = physics.engine.description;

  // Selects
  intakeSelect.value = cfg.intakeId;
  intakeDesc.textContent = physics.intake.description;

  headersSelect.value = cfg.headersId;
  headersDesc.textContent = physics.headers.description;

  midpipeSelect.value = cfg.midpipeId;
  midpipeDesc.textContent = physics.midpipe.description;

  mufflerSelect.value = cfg.mufflerId;
  mufflerDesc.textContent = physics.muffler.description;

  const baseRunnerMm = Math.round(((physics.engine.sound.runnerLenM && physics.engine.sound.runnerLenM[0]) || 0.54) * 1000);
  const baseDiaMm = physics.engine.sound.primaryDiaMm || 45.0;
  runnerLenSlider.value = String(Math.round((cfg.runnerLenScale || 1.0) * 100));
  pipeDiaSlider.value = String(Math.round((cfg.pipeDiaScale || 1.0) * 100));
  runnerLenVal.textContent = `${Math.round(baseRunnerMm * (cfg.runnerLenScale || 1.0))} mm`;
  pipeDiaVal.textContent = `${(baseDiaMm * (cfg.pipeDiaScale || 1.0)).toFixed(1)} mm`;

  transSelect.value = cfg.transmissionId;
  transDesc.textContent = physics.transmission.description;
  transBadge.textContent = physics.transmission.name.toUpperCase();

  finalDriveSelect.value = String(cfg.finalDrive);
  flywheelSelect.value = cfg.flywheelId;

  aeroSelect.value = cfg.aeroId;
  aeroDesc.textContent = physics.aero.description;
  const effCd = (physics.aero.cd * (0.82 + 0.18 * cfg.wingTrim)).toFixed(2);
  const effCl = (physics.aero.cl * cfg.wingTrim).toFixed(2);
  aeroCdBadge.textContent = `Cd ${effCd} • Cl ${effCl}`;
  wingTrimVal.textContent = `${Math.round(cfg.wingTrim * 100)}%`;

  autoMatchBuildToggle.checked = cfg.autoMatchBuild;
  autoClutchToggle.checked = cfg.autoClutch;
  autoBlipToggle.checked = cfg.autoBlip;

  populateGearButtons();
  updateActiveGearUI();
  syncListenerUI();

  activeBuildSummary.textContent =
    `${physics.engine.name} • ${physics.intake.name} • ${physics.muffler.name} • ${physics.transmission.name.split(' ')[0]}`;
}

function initControls() {
  populateEngineCards();
  populateListenerButtons();
  populateSelect(intakeSelect, INTAKES);
  populateSelect(headersSelect, EXHAUST_HEADERS);
  populateSelect(midpipeSelect, EXHAUST_MIDPIPES);
  populateSelect(mufflerSelect, EXHAUST_MUFFLERS);
  populateSelect(transSelect, TRANSMISSIONS);
  populateSelect(aeroSelect, AERO_SETUPS);

  finalDriveSelect.innerHTML = FINAL_DRIVES.map(
    (fd) => `<option value="${fd.value}">${fd.label}</option>`
  ).join('');
  flywheelSelect.innerHTML = FLYWHEELS.map(
    (fw) => `<option value="${fw.id}">${fw.label}</option>`
  ).join('');

  // Component swap listeners (hot-swappable while running!)
  intakeSelect.addEventListener('change', () => {
    physics.config.intakeId = intakeSelect.value;
    syncUIWithConfig();
    sound.applyConfig(physics);
    saveSettings();
  });
  headersSelect.addEventListener('change', () => {
    physics.config.headersId = headersSelect.value;
    syncUIWithConfig();
    sound.applyConfig(physics);
    saveSettings();
  });
  midpipeSelect.addEventListener('change', () => {
    physics.config.midpipeId = midpipeSelect.value;
    syncUIWithConfig();
    sound.applyConfig(physics);
    saveSettings();
  });
  mufflerSelect.addEventListener('change', () => {
    physics.config.mufflerId = mufflerSelect.value;
    syncUIWithConfig();
    sound.applyConfig(physics);
    saveSettings();
  });
  runnerLenSlider.addEventListener('input', () => {
    physics.config.runnerLenScale = Number(runnerLenSlider.value) / 100;
    syncUIWithConfig();
    sound.applyConfig(physics);
    saveSettings();
  });
  pipeDiaSlider.addEventListener('input', () => {
    physics.config.pipeDiaScale = Number(pipeDiaSlider.value) / 100;
    syncUIWithConfig();
    sound.applyConfig(physics);
    saveSettings();
  });
  transSelect.addEventListener('change', () => {
    physics.setTransmission(transSelect.value);
    syncUIWithConfig();
    sound.applyConfig(physics);
    saveSettings();
  });
  finalDriveSelect.addEventListener('change', () => {
    physics.config.finalDrive = Number(finalDriveSelect.value);
    populateGearButtons();
    updateActiveGearUI();
    saveSettings();
  });
  flywheelSelect.addEventListener('change', () => {
    physics.config.flywheelId = flywheelSelect.value;
    saveSettings();
  });

  aeroSelect.addEventListener('change', () => {
    physics.config.aeroId = aeroSelect.value;
    syncUIWithConfig();
    saveSettings();
  });
  wingTrimSlider.addEventListener('input', () => {
    physics.config.wingTrim = Number(wingTrimSlider.value) / 100;
    syncUIWithConfig();
    saveSettings();
  });

  // Combustion & ECU Controls
  cutawaySpeedSelect.addEventListener('change', () => {
    cutaway.setVisualScale(Number(cutawaySpeedSelect.value));
    saveSettings();
  });

  afrSlider.addEventListener('input', () => {
    const val = Number(afrSlider.value);
    physics.combustion.targetAfr = val;
    afrVal.textContent = `${val.toFixed(1)} : 1`;
    saveSettings();
  });

  autoTimingToggle.addEventListener('change', () => {
    physics.combustion.autoTiming = autoTimingToggle.checked;
    timingSlider.disabled = autoTimingToggle.checked;
    timingVal.textContent = autoTimingToggle.checked
      ? 'AUTO'
      : `${physics.combustion.manualTimingDeg}° BTDC`;
    saveSettings();
  });

  timingSlider.addEventListener('input', () => {
    const deg = Number(timingSlider.value);
    physics.combustion.manualTimingDeg = deg;
    if (!physics.combustion.autoTiming) {
      timingVal.textContent = `${deg}° BTDC`;
    }
    saveSettings();
  });

  autoMatchBuildToggle.addEventListener('change', () => {
    physics.config.autoMatchBuild = autoMatchBuildToggle.checked;
    saveSettings();
  });

  autoClutchToggle.addEventListener('change', () => {
    physics.config.autoClutch = autoClutchToggle.checked;
    saveSettings();
  });
  autoBlipToggle.addEventListener('change', () => {
    physics.config.autoBlip = autoBlipToggle.checked;
    saveSettings();
  });

  // Mode tabs: Simple (S54 Focus) vs Advanced (Full Sim)
  tabSimpleBtn.addEventListener('click', () => {
    setUiMode('simple', { forceS54: true });
    saveSettings();
  });
  tabAdvancedBtn.addEventListener('click', () => {
    setUiMode('advanced');
    saveSettings();
  });

  // Top bar actions
  ignitionBtn.addEventListener('click', async () => {
    if (!audioStarted) {
      await ensureAudioStarted();
    } else {
      physics.running = !physics.running;
      if (physics.running && physics.rpm < physics.engine.idleRpm) {
        physics.rpm = physics.engine.idleRpm;
      }
      updateIgnitionUI();
    }
  });

  blipBtn.addEventListener('click', async () => {
    await ensureAudioStarted();
    blipTimer = 0.24;
  });

  demoPullBtn.addEventListener('click', async () => {
    await ensureAudioStarted();
    if (trackDriver.active) {
      stopTrackDriverUI();
    }
    if (physics.demoPullActive) {
      physics.stopDemoPull();
      demoPullBtn.classList.remove('active');
      demoPullBtn.textContent = 'Dyno Pull 1→4';
    } else {
      physics.startDemoPull();
      demoPullBtn.classList.add('active');
      demoPullBtn.textContent = 'Stop Pull';
    }
  });

  // Populate & bind AI Race Track / City Auto-Drive
  populateSelect(trackSelect, TRACKS);
  trackSelect.value = trackDriver.trackId;
  trackSectorLabel.textContent = trackDriver.track.description;

  trackSelect.addEventListener('change', () => {
    const newId = trackSelect.value;
    if (TRACKS[newId]) {
      trackDriver.trackId = newId;
      if (trackDriver.active) {
        trackDriver.start(newId, physics);
      } else {
        trackSectorLabel.textContent = trackDriver.track.description;
      }
      saveSettings();
    }
  });

  trackDriveBtn.addEventListener('click', async () => {
    await ensureAudioStarted();
    if (trackDriver.active) {
      stopTrackDriverUI();
    } else {
      if (physics.demoPullActive) {
        physics.stopDemoPull();
        demoPullBtn.classList.remove('active');
        demoPullBtn.textContent = 'Dyno Pull 1→4';
      }
      trackDriver.start(trackSelect.value, physics);
      physics.trackDriverActive = true;
      trackDriveBtn.classList.add('active');
      trackDriveBtn.textContent = '■ Stop Track';
    }
  });

  resetBtn.addEventListener('click', () => {
    blipTimer = 0;
    stopTrackDriverUI();
    pedals.reset();
    physics.reset();
    demoPullBtn.classList.remove('active');
    demoPullBtn.textContent = 'Dyno Pull 1→4';
    updateActiveGearUI();
  });

  audioModeBtn.addEventListener('click', async () => {
    await ensureAudioStarted();
    const order = Object.keys(AUDIO_MODES);
    sound.setAudioMode(order[(order.indexOf(sound.audioMode) + 1) % order.length]);
    audioModeBtn.textContent = AUDIO_MODES[sound.audioMode];
    saveSettings();
  });

  e2eCamBtn.addEventListener('click', () => {
    scene3d.setCameraPreset('e2e_xray');
  });

  toggleBodyBtn.addEventListener('click', () => {
    const visible = scene3d.toggleBodyShell();
    toggleBodyBtn.textContent = visible ? 'Ghost Body: ON' : 'Ghost Body: OFF';
    saveSettings();
  });

  volumeSlider.addEventListener('input', () => {
    sound.setVolume(Number(volumeSlider.value) / 100);
    saveSettings();
  });

  muteBtn.addEventListener('click', () => {
    sound.setMuted(!sound.muted);
    muteBtn.textContent = sound.muted ? '🔇' : '🔊';
    saveSettings();
  });

  unitToggleBtn.addEventListener('click', () => {
    cluster.unit = cluster.unit === 'mph' ? 'kmh' : 'mph';
    unitToggleBtn.textContent = cluster.unit === 'mph' ? 'MPH' : 'KM/H';
    populateGearButtons();
    updateActiveGearUI();
    saveSettings();
  });

  // Shifter buttons
  shiftUpBtn.addEventListener('click', () => {
    ensureAudioStarted();
    physics.shiftUp();
  });
  shiftDownBtn.addEventListener('click', () => {
    ensureAudioStarted();
    physics.shiftDown();
  });

  releaseFocusAfterPointerChange();

  // Keyboard shifting shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.repeat || !isDrivingKey(e)) return;

    if (e.code === 'KeyE' || e.code === 'ArrowRight') {
      ensureAudioStarted();
      physics.shiftUp();
    } else if (e.code === 'KeyQ' || e.code === 'ArrowLeft') {
      ensureAudioStarted();
      physics.shiftDown();
    } else if (e.code === 'KeyN' || e.code === 'Digit0') {
      ensureAudioStarted();
      physics.requestShift(0);
    } else if (e.code === 'KeyR') {
      ensureAudioStarted();
      physics.requestShift(-1);
    } else if (e.code.startsWith('Digit')) {
      const g = Number(e.code.replace('Digit', ''));
      if (g >= 1 && g <= physics.getMaxGear()) {
        ensureAudioStarted();
        physics.requestShift(g);
      }
    }
  });

  setUiMode(uiMode, { forceS54: true });
  muteBtn.textContent = sound.muted ? '🔇' : '🔊';
  loadSettings();
  syncUIWithConfig();
}

function updateShiftLights() {
  const eng = physics.engine;
  const startRpm = eng.redlineRpm * 0.68;
  const frac = Math.max(0, Math.min(1, (physics.rpm - startRpm) / (eng.redlineRpm - startRpm)));
  const litCount = Math.round(frac * shiftLeds.length);
  const flash = physics.rpm >= eng.redlineRpm * 0.96 && Math.floor(performance.now() / 65) % 2 === 0;

  shiftLeds.forEach((led, idx) => {
    led.className = 'shift-led';
    if (flash) {
      led.classList.add('on-red');
    } else if (idx < litCount) {
      if (idx < 4) led.classList.add('on-green');
      else if (idx < 8) led.classList.add('on-amber');
      else led.classList.add('on-red');
    }
  });
}

// Main 60fps simulation & render loop
let lastTime = performance.now();
function frame(now) {
  // The first frame's timestamp can be earlier than lastTime, and a negative step crashes the wave drawing
  const dt = Math.max(0, Math.min(0.05, (now - lastTime) / 1000));
  lastTime = now;

  physics.trackDriverActive = trackDriver.active;
  if (trackDriver.active) {
    trackDriver.step(dt, physics);
  }
  pedals.step(dt, physics);

  // Quick throttle blip override
  if (blipTimer > 0) {
    blipTimer -= dt;
    physics.throttle = Math.max(physics.throttle, 0.92);
  }

  physics.step(dt);

  if (trackDriver.active) {
    const hud = trackDriver.getHudSummary();
    trackHudBadge.textContent = `LAP ${hud.lap} • ${hud.action}`;
    trackHudBadge.className =
      hud.action === 'BRAKING'
        ? 'mono-pill track-braking'
        : hud.action === 'FULL GAS'
          ? 'mono-pill track-gas'
          : 'mono-pill track-cruise';
    trackSectorLabel.textContent = `${hud.segmentName}  →  ${hud.nextName} in ${hud.distM}m`;
    trackLapPct.textContent = `${Math.round(hud.lapPct)}%`;
    trackProgressFill.style.width = `${hud.lapPct.toFixed(1)}%`;
  }

  if (!physics.demoPullActive && demoPullBtn.classList.contains('active')) {
    demoPullBtn.classList.remove('active');
    demoPullBtn.textContent = 'Dyno Pull 1→4';
  }

  sound.update(physics);
  cluster.render(physics, sound.analyser);
  trackMap.render(dt, trackDriver);
  listenerMap.render(dt, physics);
  scene3d.render(dt, physics);
  dynoGraph.render(physics);
  cutaway.render(dt, physics);
  physics.events.length = 0; // the sound and the 3D flames have seen them
  updateShiftLights();
  updateActiveGearUI();

  telemetryReadout.textContent =
    `${Math.round(physics.rpm)} RPM • THR ${Math.round(physics.throttle * 100)}% • GEAR ${physics.getGearLabel()}`;

  aeroDragVal.textContent = `${Math.round(physics.aeroDragN)} N`;
  aeroDownforceVal.textContent = `${Math.round(physics.downforceN / 9.81)} kg`;
  aeroPowerVal.textContent = `${Math.round(physics.aeroPowerHp)} hp`;

  // Update Measured 0-60 / 0-100 / 1/4 Mile Performance Timer UI
  const perf = physics.perf;
  perf0to60.textContent = perf.time0to60 !== null ? `${perf.time0to60.toFixed(2)} s` : '--.-- s';
  perf0to60.classList.toggle('recorded', perf.time0to60 !== null);

  perf0to100.textContent = perf.time0to100 !== null ? `${perf.time0to100.toFixed(2)} s` : '--.-- s';
  perf0to100.classList.toggle('recorded', perf.time0to100 !== null);

  perfQuarter.textContent =
    perf.quarterMileSec !== null
      ? `${perf.quarterMileSec.toFixed(2)} s @ ${Math.round(perf.quarterMileMph)} mph`
      : '--.-- s';
  perfQuarter.classList.toggle('recorded', perf.quarterMileSec !== null);

  if (perf.state === 'RUNNING') {
    perfElapsed.textContent = `${perf.elapsedSec.toFixed(2)} s`;
  } else if (perf.state === 'DONE') {
    perfElapsed.textContent = 'COMPLETE';
  } else {
    perfElapsed.textContent = 'READY';
  }

  // Update 4-Stroke Combustion Telemetry UI
  const comb = physics.combustion;
  combMapVal.textContent = `${Math.round(comb.mapKpa)} kPa`;
  combAirVal.textContent = `${Math.round(comb.airMassMg)} mg`;
  combFuelVal.textContent = `${comb.fuelMassMg.toFixed(1)} mg`;
  combSparkVal.textContent = `${Math.round(comb.sparkAdvanceDeg)}° BTDC`;
  combFlowVal.textContent = `${comb.fuelFlowLph.toFixed(1)} L/h`;

  combStatusBadge.textContent = comb.status;
  combStatusBadge.classList.remove('status-warn', 'status-danger');
  if (comb.status === 'KNOCK!' || comb.status === 'MISFIRE' || comb.status === 'SPARK CUT') {
    combStatusBadge.classList.add('status-danger');
  } else if (comb.status === 'RICH' || comb.status === 'LEAN') {
    combStatusBadge.classList.add('status-warn');
  }

  requestAnimationFrame(frame);
}

initControls();
requestAnimationFrame(frame);
