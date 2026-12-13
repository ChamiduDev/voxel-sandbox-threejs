/**
 * Bounded node-budgeted 3D voxel A* pathfinder with strict 1-block step-up.
 * Designed for low CPU overhead on authoritative game servers.
 */
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function findNextStepAStar(terrain, startX, startY, startZ, goalX, goalZ, maxNodes = 24) {
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  const sz = Math.floor(startZ);
  const gx = Math.floor(goalX);
  const gz = Math.floor(goalZ);

  if (sx === gx && sz === gz) return null;

  const isPassable = (bx, by, bz) => {
    return (
      !terrain.isSolid(bx, by, bz) &&
      !terrain.isSolid(bx, by + 1, bz) &&
      !terrain.isWater(bx, by, bz)
    );
  };

  const resolveStepY = (bx, curY, bz) => {
    // Same level
    if (isPassable(bx, curY, bz) && terrain.isSolid(bx, curY - 1, bz)) return curY;
    // 1-block step up (never onto leaves)
    if (
      isPassable(bx, curY + 1, bz) &&
      terrain.isSolid(bx, curY, bz) &&
      !terrain.isLeaves(terrain.getBlock(bx, curY, bz))
    ) {
      return curY + 1;
    }
    // 1-2 block step down
    if (isPassable(bx, curY - 1, bz) && terrain.isSolid(bx, curY - 2, bz)) return curY - 1;
    if (isPassable(bx, curY - 2, bz) && terrain.isSolid(bx, curY - 3, bz)) return curY - 2;
    return null;
  };

  const keyOf = (x, y, z) => `${x},${y},${z}`;
  const h = (x, z) => Math.abs(x - gx) + Math.abs(z - gz);

  const open = [{ x: sx, y: sy, z: sz, g: 0, f: h(sx, sz), parent: null }];
  const closed = new Set();
  let bestNode = open[0];
  let bestH = h(sx, sz);
  let expanded = 0;

  while (open.length > 0 && expanded < maxNodes) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const cur = open.splice(bestIdx, 1)[0];
    const curKey = keyOf(cur.x, cur.y, cur.z);
    if (closed.has(curKey)) continue;
    closed.add(curKey);
    expanded++;

    const curH = h(cur.x, cur.z);
    if (curH < bestH) {
      bestH = curH;
      bestNode = cur;
    }
    if (cur.x === gx && cur.z === gz) {
      bestNode = cur;
      break;
    }

    for (const [dx, dz] of DIRS) {
      const nx = cur.x + dx;
      const nz = cur.z + dz;
      const ny = resolveStepY(nx, cur.y, nz);
      if (ny === null) continue;
      const nk = keyOf(nx, ny, nz);
      if (closed.has(nk)) continue;
      const g = cur.g + 1;
      open.push({ x: nx, y: ny, z: nz, g, f: g + h(nx, nz), parent: cur });
    }
  }

  let step = bestNode;
  while (step && step.parent && (step.parent.x !== sx || step.parent.z !== sz)) {
    step = step.parent;
  }
  if (!step || (step.x === sx && step.z === sz)) return null;
  return { x: step.x + 0.5, z: step.z + 0.5 };
}
