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

const FISH_PALETTES = {
  clownfish: { body: 0xff6b2b, stripe: 0xffffff, fin: 0x1e293b },
  tang:      { body: 0x2563eb, stripe: 0x1d4ed8, fin: 0xfacc15 },
  koi:       { body: 0xf8fafc, stripe: 0xef4444, fin: 0xf59e0b },
  angelfish: { body: 0xfbbf24, stripe: 0x1e3a8a, fin: 0xfde047 },
  neon:      { body: 0x06b6d4, stripe: 0x38bdf8, fin: 0xec4899 },
  coral:     { body: 0xf43f5e, stripe: 0xfda4af, fin: 0x2dd4bf }
};

export function buildFishModel(mob, variant = 'clownfish') {
  const pal = FISH_PALETTES[variant] || FISH_PALETTES.clownfish;
  const bodyMat = mkLambert(pal.body, mob.flashMaterials);
  const stripeMat = mkLambert(pal.stripe, mob.flashMaterials);
  const finMat = mkLambert(pal.fin, mob.flashMaterials);
  const eyeMat = mkLambert(0x0f172a, mob.flashMaterials);

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.42), bodyMat);
  body.position.set(0, 0.16, 0);
  mob.root.add(body);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.225, 0.1), stripeMat);
  stripe.position.set(0, 0.16, -0.02);
  mob.root.add(stripe);

  const dorsal = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.18), finMat);
  dorsal.position.set(0, 0.3, 0.02);
  mob.root.add(dorsal);

  mob.sideFins = [];
  for (const sx of [-0.11, 0.11]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.1), finMat);
    fin.position.set(sx, 0.14, -0.04);
    mob.root.add(fin);
    mob.sideFins.push(fin);
  }

  for (const ex of [-0.095, 0.095]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.045, 0.045), eyeMat);
    eye.position.set(ex, 0.2, -0.13);
    mob.root.add(eye);
  }

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.16, 0.21);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.16), finMat);
  tail.position.set(0, 0, 0.08);
  tailPivot.add(tail);
  mob.root.add(tailPivot);
  mob.tailPivot = tailPivot;
}

function makePixelTex(w, h, drawFn) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  drawFn(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function mkTexturedLambert(tex, flashMaterials) {
  const m = new THREE.MeshLambertMaterial({ map: tex });
  if (flashMaterials) flashMaterials.push(m);
  return m;
}

export function buildNpcModel(mob, variant = 'trader') {
  const isScout = variant === 'scout';
  const skin = mkLambert(0xe0b596, mob.flashMaterials);
  const robeHex = isScout ? '#2b633c' : '#5e402b';
  const trimHex = isScout ? '#a3e635' : '#eab308';
  const apronHex = isScout ? '#3f4d36' : '#3a548c';
  const hairHex = isScout ? '#4b311d' : '#261e17';

  const faceTex = makePixelTex(16, 16, (ctx) => {
    ctx.fillStyle = '#e0b596';
    ctx.fillRect(0, 0, 16, 16);
    // Hairline / sideburns
    ctx.fillStyle = hairHex;
    ctx.fillRect(0, 0, 16, 3);
    ctx.fillRect(0, 3, 2, 4);
    ctx.fillRect(14, 3, 2, 4);
    // Iconic villager brow
    ctx.fillStyle = '#3b2416';
    ctx.fillRect(3, 5, 10, 2);
    // Eyes (white sclera + colored iris)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(3, 7, 3, 2);
    ctx.fillRect(10, 7, 3, 2);
    ctx.fillStyle = isScout ? '#15803d' : '#1d4ed8';
    ctx.fillRect(4, 7, 2, 2);
    ctx.fillRect(10, 7, 2, 2);
    // Subtle mouth
    ctx.fillStyle = '#9c664a';
    ctx.fillRect(6, 13, 4, 1);
  });

  const robeTex = makePixelTex(16, 16, (ctx) => {
    ctx.fillStyle = robeHex;
    ctx.fillRect(0, 0, 16, 16);
    // Collar & apron
    ctx.fillStyle = apronHex;
    ctx.fillRect(3, 2, 10, 13);
    // Sash / trim
    ctx.fillStyle = trimHex;
    ctx.fillRect(7, 2, 2, 5);
    // Leather belt + buckle
    ctx.fillStyle = '#291d14';
    ctx.fillRect(0, 9, 16, 2);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(6, 9, 4, 2);
  });

  const faceMat = mkTexturedLambert(faceTex, mob.flashMaterials);
  const robeMat = mkTexturedLambert(robeTex, mob.flashMaterials);
  const robePlain = mkLambert(isScout ? 0x2b633c : 0x5e402b, mob.flashMaterials);
  const pants = mkLambert(0x2f2924, mob.flashMaterials);
  const boots = mkLambert(0x1f1916, mob.flashMaterials);
  const hatMat = mkLambert(isScout ? 0x1e4d2b : 0x452b1a, mob.flashMaterials);
  const trimMat = mkLambert(isScout ? 0x84cc16 : 0xeab308, mob.flashMaterials);

  const bodyGroup = new THREE.Group();
  bodyGroup.rotation.y = Math.PI;
  mob.root.add(bodyGroup);

  // Torso (multi-material: front has apron/belt texture)
  const torsoMats = [robePlain, robePlain, robePlain, robePlain, robeMat, robePlain];
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.72, 0.3), torsoMats);
  torso.position.set(0, 1.02, 0);
  bodyGroup.add(torso);

  // Head + 3D Villager Nose + Hat/Hood
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.4, 0);
  const headMats = [skin, skin, hatMat, skin, faceMat, hatMat];
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.48, 0.44), headMats);
  head.position.set(0, 0.24, 0);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.17, 0.12), skin);
  nose.position.set(0, 0.16, 0.26);

  const hatCrown = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.48), hatMat);
  hatCrown.position.set(0, 0.46, 0);
  const hatBand = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.5), trimMat);
  hatBand.position.set(0, 0.4, 0);
  headPivot.add(head, nose, hatCrown, hatBand);
  bodyGroup.add(headPivot);

  // Legs + Boots
  mob.legs = [];
  const legGeo = new THREE.BoxGeometry(0.21, 0.54, 0.22);
  const bootGeo = new THREE.BoxGeometry(0.22, 0.14, 0.25);
  for (const lx of [-0.12, 0.12]) {
    const pivot = new THREE.Group();
    pivot.position.set(lx, 0.68, 0);
    const leg = new THREE.Mesh(legGeo, pants);
    leg.position.set(0, -0.27, 0);
    const boot = new THREE.Mesh(bootGeo, boots);
    boot.position.set(0, -0.61, 0.015);
    pivot.add(leg, boot);
    bodyGroup.add(pivot);
    mob.legs.push(pivot);
  }

  // Folded Villager Arms (angled slightly forward with cuffs & hands)
  mob.arms = [];
  const armGeo = new THREE.BoxGeometry(0.17, 0.52, 0.18);
  const cuffGeo = new THREE.BoxGeometry(0.18, 0.1, 0.19);
  for (const ax of [-0.33, 0.33]) {
    const pivot = new THREE.Group();
    pivot.position.set(ax, 1.3, 0);
    pivot.rotation.x = -0.55;
    const arm = new THREE.Mesh(armGeo, robePlain);
    arm.position.set(0, -0.24, 0);
    const cuff = new THREE.Mesh(cuffGeo, skin);
    cuff.position.set(0, -0.48, 0);
    pivot.add(arm, cuff);
    bodyGroup.add(pivot);
    mob.arms.push(pivot);
  }
  const foldedHands = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.18), robePlain);
  foldedHands.position.set(0, 0.96, 0.24);
  bodyGroup.add(foldedHands);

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
    mob.walkTime = (mob.walkTime || 0) + dt * (5 + speed * 4);
    mob.tailPivot.rotation.y = Math.sin(mob.walkTime) * 0.48;
    if (mob.sideFins && mob.sideFins.length === 2) {
      const flutter = Math.sin(mob.walkTime * 1.4) * 0.35;
      mob.sideFins[0].rotation.z = flutter;
      mob.sideFins[1].rotation.z = -flutter;
    }
    mob.root.rotation.z = Math.sin(mob.walkTime * 0.5) * 0.06;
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
