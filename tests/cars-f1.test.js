import { checkCar } from './car-checks.mjs';
import { ENGINES } from '../js/presets.js';

for (const id of Object.keys(ENGINES)) {
  if (id.startsWith('f1_')) checkCar(id);
}
