import {
  ENGINES,
  CRANKS,
  INTAKES,
  EXHAUST_HEADERS,
  EXHAUST_MIDPIPES,
  EXHAUST_MUFFLERS,
  gearboxesFor,
  FINAL_DRIVES,
  FLYWHEELS,
  LISTENER_POSITIONS,
} from './presets.js';
import { DrivetrainPhysics } from './physics.js';
import { SoundEngine } from './audio/sound-engine.js';
import { headerSize } from './audio/sim-spec.js';
import { InstrumentCluster, isShown } from './ui/gauges.js';
import { PedalController } from './ui/pedals.js';
import { isDrivingKey, releaseFocusAfterPointerChange } from './ui/keyboard.js';
import { EngineCutawayView } from './ui/engine-cutaway.js';
import { PHONE, initTabs, showTab, keepSlidersWhileScrolling } from './ui/phone-view.js';
import { DynoGraphView } from './ui/dyno-graph.js';

const STORAGE_KEY = 'dyno_engine_sim_settings_v2';

const physics = new DrivetrainPhysics();
const sound = new SoundEngine();

const cluster = new InstrumentCluster({
  tachCanvas: document.getElementById('tachCanvas'),
  speedCanvas: document.getElementById('speedCanvas'),
  scopeCanvas: document.getElementById('scopeCanvas'),
});

const cutaway = new EngineCutawayView(document.getElementById('cutawayCanvas'));
const dynoGraph = new DynoGraphView(document.getElementById('dynoCanvas'));

// UI Elements
const ignitionBtn = document.getElementById('ignitionBtn');
const ignitionLabel = document.getElementById('ignitionLabel');
const loadError = document.getElementById('loadError');
const loadErrorText = document.getElementById('loadErrorText');
const loadRetryBtn = document.getElementById('loadRetryBtn');
const blipBtn = document.getElementById('blipBtn');
const demoPullBtn = document.getElementById('demoPullBtn');
const flybyBtn = document.getElementById('flybyBtn');
const resetBtn = document.getElementById('resetBtn');
const muteBtn = document.getElementById('muteBtn');
const volumeSlider = document.getElementById('volumeSlider');
const unitToggleBtn = document.getElementById('unitToggleBtn');
const activeBuildSummary = document.getElementById('activeBuildSummary');
const telemetryReadout = document.getElementById('telemetryReadout');
const shiftLeds = Array.from(document.querySelectorAll('#shiftLights .shift-led'));

const enginePresetGrid = document.getElementById('enginePresetGrid');
const engineRedlineBadge = document.getElementById('engineRedlineBadge');
const engineDesc = document.getElementById('engineDesc');
const crankField = document.getElementById('crankField');
const crankSelect = document.getElementById('crankSelect');
const crankDesc = document.getElementById('crankDesc');

// Listening Position Elements
const listenerBadge = document.getElementById('listenerBadge');
const listenerBtnRow = document.getElementById('listenerBtnRow');
const listenerDesc = document.getElementById('listenerDesc');

// Phone screen
const carBtnName = document.getElementById('carBtnName');
const startCover = document.getElementById('startCover');
const listenerSelect = document.getElementById('listenerSelect');
const shiftUpTo = document.getElementById('shiftUpTo');
const shiftDownTo = document.getElementById('shiftDownTo');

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

// Performance Timer Elements
const perf0to60 = document.getElementById('perf0to60');
const perf0to100 = document.getElementById('perf0to100');
const perfQuarter = document.getElementById('perfQuarter');
const perfElapsed = document.getElementById('perfElapsed');
const tuneNote = document.getElementById('tuneNote');
const stockTuneBtn = document.getElementById('stockTuneBtn');

// Combustion & ECU Elements
const cutawayRate = document.getElementById('cutawayRate');
const cutawayHint = document.getElementById('cutawayHint');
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

let engineWanted = false; // the user has tried to start it
let audioStarted = false;
let pausedFrames = 0;
let blipTimer = 0;

function saveSettings() {
  try {
    const payload = {
      stockDefaults: true,
      config: { ...physics.config },
      volume: Number(volumeSlider.value),
      userMuted: sound.muted,
      unit: cluster.unit,
      afr: physics.combustion.targetAfr,
      autoTiming: physics.combustion.autoTiming,
      manualTimingDeg: physics.combustion.manualTimingDeg,
      cutawayPlayback: cutawaySpeedSelect.value,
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
        physics.applyEngineDefaults(data.config.engineId); // the saved parts below go on top
      }
      // Older settings hold the tuned parts that cars used to start with, not a choice, so those stay stock
      const parts = data.stockDefaults ? data.config : {};
      if (physics.engine.cranks?.includes(parts.crankId)) physics.config.crankId = parts.crankId;
      if (parts.intakeId && INTAKES[parts.intakeId]) physics.config.intakeId = parts.intakeId;
      if (parts.headersId && EXHAUST_HEADERS[parts.headersId]) physics.config.headersId = parts.headersId;
      if (parts.midpipeId && EXHAUST_MIDPIPES[parts.midpipeId]) physics.config.midpipeId = parts.midpipeId;
      if (parts.mufflerId && EXHAUST_MUFFLERS[parts.mufflerId]) physics.config.mufflerId = parts.mufflerId;
      if (gearboxesFor(physics.config.engineId).some((t) => t.id === parts.transmissionId)) {
        physics.config.transmissionId = parts.transmissionId;
        if (typeof parts.finalDrive === 'number') physics.config.finalDrive = parts.finalDrive;
      }
      if (parts.flywheelId) physics.config.flywheelId = parts.flywheelId;
      if (typeof parts.runnerLenScale === 'number') physics.config.runnerLenScale = parts.runnerLenScale;
      if (typeof parts.pipeDiaScale === 'number') physics.config.pipeDiaScale = parts.pipeDiaScale;
      if (data.config.listenerId && LISTENER_POSITIONS[data.config.listenerId]) physics.config.listenerId = data.config.listenerId;
      if (typeof data.config.autoClutch === 'boolean') physics.config.autoClutch = data.config.autoClutch;
      if (typeof data.config.autoBlip === 'boolean') physics.config.autoBlip = data.config.autoBlip;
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
    if (typeof data.afr === 'number') physics.combustion.targetAfr = data.afr;
    if (typeof data.autoTiming === 'boolean') physics.combustion.autoTiming = data.autoTiming;
    if (typeof data.manualTimingDeg === 'number') physics.combustion.manualTimingDeg = data.manualTimingDeg;
    // A paused view would look broken on the next visit
    if (['auto', 'slow', '0.0333'].includes(data.cutawayPlayback)) {
      cutaway.setSpeed(data.cutawayPlayback);
      cutawaySpeedSelect.value = data.cutawayPlayback;
    }
  } catch (_) {}
}

// The first call also starts the engine, because its ignition is already on. False if it could not load.
async function ensureAudioStarted() {
  engineWanted = true;
  try {
    await sound.init();
    audioStarted = true;
    return true;
  } catch (err) {
    console.error('The engine could not start:', err);
    return false;
  }
}

function startEngine() {
  physics.setIgnition(true);
  return ensureAudioStarted();
}

const IGNITION_LABELS = {
  off: 'START ENGINE',
  loading: 'LOADING...',
  cranking: 'STARTING...',
  running: 'STOP ENGINE',
};

const LOAD_ERRORS = {
  load: 'The engine could not load. Check your connection and try again.',
  unsupported: 'This browser cannot run the engine. Please use a current version of Chrome, Edge, Firefox or Safari.',
  paused: 'Your browser paused the sound.',
};

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function updateIgnitionUI() {
  setText(ignitionLabel, IGNITION_LABELS[physics.status]);
  ignitionBtn.classList.toggle('running', physics.status === 'running');
  startCover.hidden = physics.status === 'running';
  setText(startCover, IGNITION_LABELS[physics.status]);

  // A short pause is normal, when the sound starts or the tab comes back
  pausedFrames = audioStarted && sound.paused ? pausedFrames + 1 : 0;
  const problem = engineWanted ? sound.failed || (pausedFrames > 30 && 'paused') : null;
  loadError.hidden = !problem;
  if (!problem) return;
  setText(loadErrorText, LOAD_ERRORS[problem]);
  setText(loadRetryBtn, problem === 'paused' ? 'Resume sound' : 'Try again');
  loadRetryBtn.hidden = problem === 'unsupported';
}

function stopPull() {
  physics.stopDemoPull();
  updatePullButton();
}

function updatePullButton() {
  demoPullBtn.classList.toggle('active', physics.demoPullActive);
  setText(demoPullBtn, physics.demoPullActive ? 'Stop Pull' : 'Dyno Pull');
}

// The driver using a pedal or changing gear ends an automatic pull or flyby.
function takeOver() {
  physics.stopFlyby();
  if (physics.demoPullActive) stopPull();
}

function driverShift(shift) {
  ensureAudioStarted();
  takeOver();
  shift();
}

// Acts as soon as a finger lands. Browsers send no click for a second finger, so with a thumb on the gas
// a click would never come. A click without a pointer comes from the keyboard or a screen reader.
function onPress(btn, action) {
  btn.addEventListener('pointerdown', (e) => {
    if (e.button === 0) action();
  });
  btn.addEventListener('click', (e) => {
    if (e.detail === 0) action();
  });
}

const pedals = new PedalController({
  clutchEl: document.getElementById('clutchPedal'),
  brakeEl: document.getElementById('brakePedal'),
  throttleEl: document.getElementById('throttlePedal'),
  holdToggleEl: document.getElementById('holdThrottleToggle'),
  onUserInteract: (pedal) => {
    if (pedal === 'throttle') startEngine();
    else ensureAudioStarted();
    takeOver();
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
        <span class="engine-card-title">${eng.carName}</span>
        <span class="engine-card-sub">${eng.name}</span>
      </div>
      <span class="engine-card-rpm">${(eng.redlineRpm / 1000).toFixed(1)}k RPM</span>
    `;
    btn.addEventListener('click', () => {
      ensureAudioStarted();
      physics.applyEngineDefaults(eng.id);
      syncUIWithConfig();
      sound.applyConfig(physics);
      saveSettings();
      if (PHONE.matches) showTab('drive');
    });
    enginePresetGrid.appendChild(btn);
  }
}

function setListenerPosition(posId) {
  if (!LISTENER_POSITIONS[posId]) return;
  ensureAudioStarted();
  physics.config.listenerId = posId;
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
    listenerSelect.add(new Option(pos.shortName.replace(/^\d+\. /, ''), pos.id));
  }
  listenerSelect.addEventListener('change', () => setListenerPosition(listenerSelect.value));
}

function syncListenerUI() {
  const pos = physics.listener;
  listenerBadge.textContent = pos.name.toUpperCase();
  listenerDesc.textContent = pos.description;
  listenerSelect.value = pos.id;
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
    onPress(btn, () => driverShift(() => physics.requestShift(g)));
    gearButtonsEl.appendChild(btn);
  }
}

const gearName = (gear) => ({ '-1': 'reverse', 0: 'neutral' })[gear] || `gear ${gear}`;

function updateActiveGearUI() {
  const btns = gearButtonsEl.querySelectorAll('.gear-btn');
  for (const btn of btns) {
    const g = Number(btn.dataset.gear);
    btn.classList.toggle('active', g === physics.gear && g !== -1);
    btn.classList.toggle('active-rev', g === physics.gear && g === -1);
  }
  setText(shiftUpTo, physics.gear < physics.getMaxGear() ? `to ${gearName(physics.gear + 1)}` : 'top gear');
  setText(shiftDownTo, physics.gear > -1 ? `to ${gearName(physics.gear - 1)}` : '');
}

function syncTuningUI() {
  const { targetAfr, autoTiming, manualTimingDeg } = physics.combustion;
  afrSlider.value = String(targetAfr);
  afrVal.textContent = `${targetAfr.toFixed(1)} : 1`;
  autoTimingToggle.checked = autoTiming;
  timingSlider.disabled = autoTiming;
  timingSlider.value = String(manualTimingDeg);
  timingVal.textContent = autoTiming ? 'AUTO' : `${manualTimingDeg}° BTDC`;
  tuneNote.hidden = physics.isStockTune;
}

function syncUIWithConfig() {
  const cfg = physics.config;

  // Engine cards
  for (const card of enginePresetGrid.querySelectorAll('.engine-card')) {
    card.classList.toggle('selected', card.dataset.engineId === cfg.engineId);
  }
  engineRedlineBadge.textContent = `REDLINE ${physics.engine.redlineRpm.toLocaleString()} RPM`;
  engineDesc.textContent = physics.engine.description;
  cutawayHint.textContent = physics.engine.strokeCycle === 1080
    ? 'Boxes 1 to 3 are the faces of the first rotor, 4 to 6 of the second. Pick one to follow its gas.'
    : 'Cylinders are in firing order. Pick one to look inside it.';

  // Selects
  crankField.hidden = !physics.crank;
  if (physics.crank) {
    populateSelect(crankSelect, physics.engine.cranks.map((id) => CRANKS[id]));
    crankSelect.value = cfg.crankId;
    crankDesc.textContent = physics.crank.description;
  }

  intakeSelect.value = cfg.intakeId;
  intakeDesc.textContent = physics.intake.description;

  headersSelect.value = cfg.headersId;
  headersDesc.textContent = physics.headers.description;

  midpipeSelect.value = cfg.midpipeId;
  midpipeDesc.textContent = physics.midpipe.description;

  mufflerSelect.value = cfg.mufflerId;
  mufflerDesc.textContent = physics.muffler.description;

  const { lengthM, diameterM } = headerSize(physics);
  runnerLenSlider.value = String(Math.round((cfg.runnerLenScale || 1.0) * 100));
  pipeDiaSlider.value = String(Math.round((cfg.pipeDiaScale || 1.0) * 100));
  runnerLenVal.textContent = `${Math.round(1000 * lengthM * (cfg.runnerLenScale || 1.0))} mm`;
  pipeDiaVal.textContent = `${(1000 * diameterM * (cfg.pipeDiaScale || 1.0)).toFixed(1)} mm`;

  populateSelect(transSelect, gearboxesFor(cfg.engineId));
  transSelect.value = cfg.transmissionId;
  transDesc.textContent = physics.transmission.description;
  transBadge.textContent = physics.transmission.name.toUpperCase();

  finalDriveSelect.value = String(cfg.finalDrive);
  flywheelSelect.value = cfg.flywheelId;

  autoClutchToggle.checked = cfg.autoClutch;
  autoBlipToggle.checked = cfg.autoBlip;

  document.body.classList.toggle('manual-clutch', !cfg.autoClutch);
  carBtnName.textContent = physics.engine.carName;

  populateGearButtons();
  updateActiveGearUI();
  syncListenerUI();
  syncTuningUI();

  activeBuildSummary.textContent =
    `${physics.engine.name} • ${physics.crank ? `${physics.crank.name} • ` : ''}${physics.intake.name} • ${physics.muffler.name} • ${physics.transmission.name.split(' ')[0]}`;
}

function initControls() {
  populateEngineCards();
  populateListenerButtons();
  populateSelect(intakeSelect, INTAKES);
  populateSelect(headersSelect, EXHAUST_HEADERS);
  populateSelect(midpipeSelect, EXHAUST_MIDPIPES);
  populateSelect(mufflerSelect, EXHAUST_MUFFLERS);

  finalDriveSelect.innerHTML = FINAL_DRIVES.map(
    (fd) => `<option value="${fd.value}">${fd.label}</option>`
  ).join('');
  flywheelSelect.innerHTML = FLYWHEELS.map(
    (fw) => `<option value="${fw.id}">${fw.label}</option>`
  ).join('');

  // Component swap listeners (hot-swappable while running!)
  crankSelect.addEventListener('change', () => {
    physics.config.crankId = crankSelect.value;
    syncUIWithConfig();
    sound.applyConfig(physics);
    saveSettings();
  });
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
    sound.applyConfig(physics);
    saveSettings();
  });
  flywheelSelect.addEventListener('change', () => {
    physics.config.flywheelId = flywheelSelect.value;
    sound.applyConfig(physics);
    saveSettings();
  });

  // Combustion & ECU Controls
  cutawaySpeedSelect.addEventListener('change', () => {
    cutaway.setSpeed(cutawaySpeedSelect.value);
    saveSettings();
  });

  afrSlider.addEventListener('input', () => {
    physics.combustion.targetAfr = Number(afrSlider.value);
    syncTuningUI();
    sound.applyConfig(physics);
    saveSettings();
  });

  autoTimingToggle.addEventListener('change', () => {
    physics.combustion.autoTiming = autoTimingToggle.checked;
    syncTuningUI();
    sound.applyConfig(physics);
    saveSettings();
  });

  timingSlider.addEventListener('input', () => {
    physics.combustion.manualTimingDeg = Number(timingSlider.value);
    syncTuningUI();
    sound.applyConfig(physics);
    saveSettings();
  });

  stockTuneBtn.addEventListener('click', () => {
    physics.resetTuning();
    syncTuningUI();
    sound.applyConfig(physics);
    saveSettings();
  });

  autoClutchToggle.addEventListener('change', () => {
    physics.config.autoClutch = autoClutchToggle.checked;
    document.body.classList.toggle('manual-clutch', !autoClutchToggle.checked);
    saveSettings();
  });
  autoBlipToggle.addEventListener('change', () => {
    physics.config.autoBlip = autoBlipToggle.checked;
    saveSettings();
  });

  // Top bar actions
  startCover.addEventListener('click', startEngine);
  ignitionBtn.addEventListener('click', () => {
    if (physics.status === 'off' || sound.paused) startEngine();
    else physics.setIgnition(false);
  });
  loadRetryBtn.addEventListener('click', ensureAudioStarted);
  // Browsers can refuse sound while a finger is still down, so ask again when it lifts
  window.addEventListener('pointerup', () => {
    if (engineWanted && !sound.failed && (!audioStarted || sound.paused)) ensureAudioStarted();
  });

  blipBtn.addEventListener('click', async () => {
    if (await startEngine()) blipTimer = 0.24;
  });

  demoPullBtn.addEventListener('click', async () => {
    if (physics.demoPullActive) stopPull();
    else if (await startEngine()) physics.startDemoPull();
    updatePullButton();
  });

  flybyBtn.addEventListener('click', async () => {
    if (physics.flybyPhase) physics.stopFlyby();
    else if (await startEngine()) physics.startFlyby();
  });

  resetBtn.addEventListener('click', () => {
    blipTimer = 0;
    pedals.reset();
    physics.reset();
    updatePullButton();
    updateActiveGearUI();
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
  onPress(shiftUpBtn, () => driverShift(() => physics.shiftUp()));
  onPress(shiftDownBtn, () => driverShift(() => physics.shiftDown()));

  releaseFocusAfterPointerChange();
  keepSlidersWhileScrolling();
  initTabs();

  // Keyboard shifting shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.repeat || !isDrivingKey(e)) return;

    if (e.code === 'KeyE' || e.code === 'ArrowRight') {
      driverShift(() => physics.shiftUp());
    } else if (e.code === 'KeyQ' || e.code === 'ArrowLeft') {
      driverShift(() => physics.shiftDown());
    } else if (e.code === 'KeyN' || e.code === 'Digit0') {
      driverShift(() => physics.requestShift(0));
    } else if (e.code === 'KeyR') {
      driverShift(() => physics.requestShift(-1));
    } else if (e.code.startsWith('Digit')) {
      const g = Number(e.code.replace('Digit', ''));
      if (g >= 1 && g <= physics.getMaxGear()) {
        driverShift(() => physics.requestShift(g));
      }
    }
  });

  muteBtn.textContent = sound.muted ? '🔇' : '🔊';
  loadSettings();
  syncUIWithConfig();
  sound.applyConfig(physics);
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

function updateCutawayRate() {
  const rate = cutaway.cycle && cutaway.speed !== '0' ? `${Math.round(cutaway.slowdown)}x slower` : '';
  if (cutawayRate.textContent !== rate) cutawayRate.textContent = rate;
}

function updateFlybyUI() {
  const active = physics.flybyPhase !== null;
  if (flybyBtn.classList.contains('active') !== active) {
    flybyBtn.classList.toggle('active', active);
    flybyBtn.textContent = active ? 'Stop Flyby' : 'Flyby';
    if (!active) syncListenerUI();
  }
  if (!active) return;
  listenerBadge.textContent = 'BESIDE THE TRACK';
  const metres = physics.flybyAheadM;
  const text =
    metres === null
      ? 'The car is on its way.'
      : `The car is ${Math.abs(Math.round(metres / 10) * 10)} m ${metres > 0 ? 'away on your left, coming closer' : 'past you, driving off to the right'}.`;
  if (listenerDesc.textContent !== text) listenerDesc.textContent = text;
}

// Main 60fps simulation & render loop
let lastTime = performance.now();
function frame(now) {
  // The first frame's timestamp can be earlier than lastTime, and time must not run backwards
  const dt = Math.max(0, Math.min(0.05, (now - lastTime) / 1000));
  lastTime = now;

  pedals.step(dt, physics);

  // Quick throttle blip override
  if (blipTimer > 0) {
    blipTimer -= dt;
    if (physics.flybyPhase === 'waiting') blipTimer = 0;
    physics.throttle = Math.max(physics.throttle, 0.92);
  }

  physics.step(dt);

  updatePullButton(); // a pull also ends by itself

  sound.watched = cutaway.watching;
  updateFlybyUI();
  sound.update(physics);
  cluster.speedInTach = PHONE.matches;
  cluster.render(physics, sound.analyser);
  if (isShown(dynoGraph.canvas)) dynoGraph.render(physics);
  cutaway.render(dt, physics, sound.cycle); // looks for itself whether it is on screen
  updateCutawayRate();
  updateIgnitionUI();
  updateShiftLights();
  updateActiveGearUI();

  telemetryReadout.textContent =
    `${Math.round(physics.rpm)} RPM • THR ${Math.round(physics.throttle * 100)}% • GEAR ${physics.getGearLabel()}`;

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
