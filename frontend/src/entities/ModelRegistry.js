import {
  animateMobVisuals,
  buildBirdModel,
  buildDeerModel,
  buildFishModel,
  buildNpcModel,
  buildRabbitModel
} from './NpcModels.js';

const modelBuilders = new Map();

/**
 * Registers a Three.js model builder + optional animator for an EntityRegistry `modelKey`.
 * Your Three.js developer can register new custom entity models here without touching backend code.
 */
export function registerEntityModel(modelKey, buildFn, animateFn = animateMobVisuals) {
  modelBuilders.set(modelKey, { buildFn, animateFn });
}

export function buildRegisteredModel(mob, modelKey, variant) {
  const entry = modelBuilders.get(modelKey);
  if (entry && entry.buildFn) {
    entry.buildFn(mob, variant);
    return true;
  }
  return false;
}

export function animateRegisteredModel(mob, dt, speed, state) {
  const entry = modelBuilders.get(mob.modelKey || mob.kind);
  if (entry && entry.animateFn) {
    entry.animateFn(mob, dt, speed, state);
  } else {
    animateMobVisuals(mob, dt, speed, state);
  }
}

registerEntityModel('rabbit', buildRabbitModel);
registerEntityModel('deer', buildDeerModel);
registerEntityModel('bird', buildBirdModel);
registerEntityModel('fish', buildFishModel);
registerEntityModel('npc', buildNpcModel);
