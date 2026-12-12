import * as THREE from 'three';

function mkLambert(color, flashMaterials) {
  const m = new THREE.MeshLambertMaterial({ color });
  flashMaterials.push(m);
  return m;
}

export function buildRabbitModel(mob) {
  const fur = mkLambert(0xd8cbb8, mob.flashMaterials);
  const innerEar = mkLambert(0xe8a5a5, mob.flashMaterials);
  const eyeMat = mkLambert(0x1e1e1e, mob.flashMaterials);
  const tailMat = mkLambert(0xf5f5f0, mob.flashMaterials);

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.42), fur);
  body.position.set(0, 0.22, 0);
  mob.root.add(body);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.34, -0.22);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.24), fur);
  head.position.set(0, 0.04, -0.06);
  headPivot.add(head);

  const earGeo = new THREE.BoxGeometry(0.06, 0.22, 0.05);
  const earL = new THREE.Mesh(earGeo, fur);
  earL.position.set(-0.07, 0.22, -0.02);
  const earR = new THREE.Mesh(earGeo, fur);
  earR.position.set(0.07, 0.22, -0.02);
  const earInL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.02), innerEar);
  earInL.position.set(-0.07, 0.22, -0.04);
  const earInR = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.02), innerEar);
  earInR.position.set(0.07, 0.22, -0.04);
  headPivot.add(earL, earR, earInL, earInR);

  const eyeGeo = new THREE.BoxGeometry(0.03, 0.03, 0.02);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.08, 0.06, -0.18);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.08, 0.06, -0.18);
  headPivot.add(eyeL, eyeR);
  mob.root.add(headPivot);

  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), tailMat);
  tail.position.set(0, 0.24, 0.24);
  mob.root.add(tail);

  mob.legs = [];
  const legGeo = new THREE.BoxGeometry(0.09, 0.14, 0.12);
  for (const [lx, ly, lz] of [[-0.1, 0.12, -0.14], [0.1, 0.12, -0.14], [-0.11, 0.12, 0.14], [0.11, 0.12, 0.14]]) {
    const pivot = new THREE.Group();
    pivot.position.set(lx, ly, lz);
    const leg = new THREE.Mesh(legGeo, fur);
    leg.position.set(0, -0.06, 0);
    pivot.add(leg);
    mob.root.add(pivot);
    mob.legs.push(pivot);
  }
  mob.headPivot = headPivot;
}

export function buildDeerModel(mob) {
  const coat = mkLambert(0x8d5b34, mob.flashMaterials);
  const belly = mkLambert(0xc9ad88, mob.flashMaterials);
  const antlerMat = mkLambert(0xd9cdb8, mob.flashMaterials);
  const noseMat = mkLambert(0x221a15, mob.flashMaterials);

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.52, 1.05), coat);
  body.position.set(0, 0.92, 0);
  mob.root.add(body);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.5), belly);
  chest.position.set(0, 0.84, -0.26);
  mob.root.add(chest);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.15, -0.48);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.45, 0.26), coat);
  neck.position.set(0, 0.18, -0.06);
  neck.rotation.x = 0.22;
  headPivot.add(neck);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.3, 0.42), coat);
  head.position.set(0, 0.42, -0.18);
  headPivot.add(head);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.06), noseMat);
  nose.position.set(0, 0.38, -0.4);
  headPivot.add(nose);

  const antGeo = new THREE.BoxGeometry(0.05, 0.34, 0.05);
  const antL = new THREE.Mesh(antGeo, antlerMat);
  antL.position.set(-0.14, 0.68, -0.1);
  antL.rotation.z = 0.25;
  const antR = new THREE.Mesh(antGeo, antlerMat);
  antR.position.set(0.14, 0.68, -0.1);
  antR.rotation.z = -0.25;
  headPivot.add(antL, antR);
  mob.root.add(headPivot);

  mob.legs = [];
  const legGeo = new THREE.BoxGeometry(0.14, 0.66, 0.14);
  for (const [lx, ly, lz] of [[-0.18, 0.66, -0.38], [0.18, 0.66, -0.38], [-0.18, 0.66, 0.38], [0.18, 0.66, 0.38]]) {
    const pivot = new THREE.Group();
    pivot.position.set(lx, ly, lz);
    const leg = new THREE.Mesh(legGeo, coat);
    leg.position.set(0, -0.33, 0);
    pivot.add(leg);
    mob.root.add(pivot);
    mob.legs.push(pivot);
  }
  mob.headPivot = headPivot;
}

export function buildBirdModel(mob, variant = 'songbird') {
  const bodyColor = variant === 'jay' ? 0x3b7dd8 : 0xc84b31;
  const bodyMat = mkLambert(bodyColor, mob.flashMaterials);
  const wingMat = mkLambert(variant === 'jay' ? 0x265499 : 0x8f3320, mob.flashMaterials);
  const beakMat = mkLambert(0xf2b705, mob.flashMaterials);

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.32), bodyMat);
  body.position.set(0, 0.18, 0);
  mob.root.add(body);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), bodyMat);
  head.position.set(0, 0.27, -0.16);
  mob.root.add(head);

  const beak = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.08), beakMat);
  beak.position.set(0, 0.25, -0.26);
  mob.root.add(beak);

  const wingGeo = new THREE.BoxGeometry(0.26, 0.03, 0.18);
  const wingL = new THREE.Group();
  wingL.position.set(-0.11, 0.23, 0);
  const wingLMesh = new THREE.Mesh(wingGeo, wingMat);
  wingLMesh.position.set(-0.12, 0, 0);
  wingL.add(wingLMesh);

  const wingR = new THREE.Group();
  wingR.position.set(0.11, 0.23, 0);
  const wingRMesh = new THREE.Mesh(wingGeo, wingMat);
  wingRMesh.position.set(0.12, 0, 0);
  wingR.add(wingRMesh);

  mob.root.add(wingL, wingR);
  mob.wings = [wingL, wingR];
}

export function buildFishModel(mob) {
  const scaleMat = mkLambert(0x3ea8b8, mob.flashMaterials);
  const finMat = mkLambert(0xf0932b, mob.flashMaterials);

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.42), scaleMat);
  body.position.set(0, 0.16, 0);
  mob.root.add(body);

  const dorsal = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.18), finMat);
  dorsal.position.set(0, 0.3, 0.02);
  mob.root.add(dorsal);

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.16, 0.21);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.16), finMat);
  tail.position.set(0, 0, 0.08);
  tailPivot.add(tail);
  mob.root.add(tailPivot);
  mob.tailPivot = tailPivot;
}

export function buildNpcModel(mob, variant = 'trader') {
  const skin = mkLambert(0xe0b596, mob.flashMaterials);
  const tunic = mkLambert(variant === 'scout' ? 0x2e6f40 : 0x3b5998, mob.flashMaterials);
  const pants = mkLambert(0x3a322c, mob.flashMaterials);
  const hair = mkLambert(variant === 'scout' ? 0x5c3a21 : 0x2b241d, mob.flashMaterials);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.66, 0.26), tunic);
  torso.position.set(0, 1.02, 0);
  mob.root.add(torso);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.38, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), skin);
  head.position.set(0, 0.2, 0);
  const hat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.14, 0.44), hair);
  hat.position.set(0, 0.38, 0);
  headPivot.add(head, hat);
  mob.root.add(headPivot);

  mob.legs = [];
  const legGeo = new THREE.BoxGeometry(0.19, 0.68, 0.2);
  for (const lx of [-0.12, 0.12]) {
    const pivot = new THREE.Group();
    pivot.position.set(lx, 0.68, 0);
    const leg = new THREE.Mesh(legGeo, pants);
    leg.position.set(0, -0.34, 0);
    pivot.add(leg);
    mob.root.add(pivot);
    mob.legs.push(pivot);
  }

  mob.arms = [];
  const armGeo = new THREE.BoxGeometry(0.16, 0.62, 0.18);
  for (const ax of [-0.32, 0.32]) {
    const pivot = new THREE.Group();
    pivot.position.set(ax, 1.32, 0);
    const arm = new THREE.Mesh(armGeo, tunic);
    arm.position.set(0, -0.28, 0);
    pivot.add(arm);
    mob.root.add(pivot);
    mob.arms.push(pivot);
  }
  mob.headPivot = headPivot;
}

export function animateMobVisuals(mob, dt, speed, state) {
  if (speed > 0.15) {
    mob.walkTime = (mob.walkTime || 0) + dt * Math.max(4, speed * 3.8);
  }

  if (mob.kind === 'bird' && mob.wings) {
    const flying = state !== 'perch';
    const flap = flying ? Math.sin((mob.walkTime || 0) * 3.5 + dt) * 0.75 : 0.1;
    if (flying) mob.walkTime = (mob.walkTime || 0) + dt * 5;
    mob.wings[0].rotation.z = flap;
    mob.wings[1].rotation.z = -flap;
    return;
  }

  if (mob.kind === 'fish' && mob.tailPivot) {
    mob.walkTime = (mob.walkTime || 0) + dt * (4 + speed * 4);
    mob.tailPivot.rotation.y = Math.sin(mob.walkTime) * 0.45;
    return;
  }

  if (mob.legs && mob.legs.length >= 2) {
    const swing = speed > 0.15 ? Math.sin(mob.walkTime || 0) * 0.55 : 0;
    if (mob.legs.length === 4) {
      mob.legs[0].rotation.x = swing;
      mob.legs[1].rotation.x = -swing;
      mob.legs[2].rotation.x = -swing;
      mob.legs[3].rotation.x = swing;
    } else {
      mob.legs[0].rotation.x = swing;
      mob.legs[1].rotation.x = -swing;
    }
  }

  if (mob.arms && mob.arms.length === 2) {
    const swing = speed > 0.15 ? Math.sin(mob.walkTime || 0) * 0.45 : 0;
    mob.arms[0].rotation.x = -swing;
    mob.arms[1].rotation.x = swing;
  }

  if (mob.headPivot && (mob.kind === 'sheep' || mob.kind === 'deer')) {
    const targetPitch = state === 'graze' ? -0.45 : state === 'sleep' ? -0.3 : 0;
    mob.headPivot.rotation.x += (targetPitch - mob.headPivot.rotation.x) * Math.min(1, dt * 6);
  }
}
