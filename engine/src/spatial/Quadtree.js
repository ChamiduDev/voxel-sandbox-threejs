/**
 * Lightweight 2D Spatial Quadtree for O(log N) entity interest and proximity queries.
 */
export class Quadtree {
  constructor(x, z, halfSize, capacity = 10, maxDepth = 6, depth = 0) {
    this.x = x;
    this.z = z;
    this.halfSize = halfSize;
    this.capacity = capacity;
    this.maxDepth = maxDepth;
    this.depth = depth;
    this.items = [];
    this.divided = false;
    this.nw = null;
    this.ne = null;
    this.sw = null;
    this.se = null;
  }

  clear(x = this.x, z = this.z, halfSize = this.halfSize) {
    this.x = x;
    this.z = z;
    this.halfSize = halfSize;
    this.items.length = 0;
    this.divided = false;
    this.nw = null;
    this.ne = null;
    this.sw = null;
    this.se = null;
  }

  contains(px, pz) {
    return (
      px >= this.x - this.halfSize &&
      px <= this.x + this.halfSize &&
      pz >= this.z - this.halfSize &&
      pz <= this.z + this.halfSize
    );
  }

  intersectsCircle(cx, cz, r) {
    const dx = Math.max(0, Math.abs(cx - this.x) - this.halfSize);
    const dz = Math.max(0, Math.abs(cz - this.z) - this.halfSize);
    return dx * dx + dz * dz <= r * r;
  }

  subdivide() {
    const h = this.halfSize * 0.5;
    const d = this.depth + 1;
    this.nw = new Quadtree(this.x - h, this.z - h, h, this.capacity, this.maxDepth, d);
    this.ne = new Quadtree(this.x + h, this.z - h, h, this.capacity, this.maxDepth, d);
    this.sw = new Quadtree(this.x - h, this.z + h, h, this.capacity, this.maxDepth, d);
    this.se = new Quadtree(this.x + h, this.z + h, h, this.capacity, this.maxDepth, d);
    this.divided = true;
  }

  insert(item) {
    if (!this.contains(item.x, item.z)) return false;
    if (!this.divided) {
      if (this.items.length < this.capacity || this.depth >= this.maxDepth) {
        this.items.push(item);
        return true;
      }
      this.subdivide();
      const existing = this.items.splice(0, this.items.length);
      for (const it of existing) {
        this._insertChild(it);
      }
    }
    return this._insertChild(item);
  }

  _insertChild(item) {
    return (
      this.nw.insert(item) ||
      this.ne.insert(item) ||
      this.sw.insert(item) ||
      this.se.insert(item)
    );
  }

  queryRadius(cx, cz, radius, out = []) {
    if (!this.intersectsCircle(cx, cz, radius)) return out;
    const rSq = radius * radius;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const dx = it.x - cx;
      const dz = it.z - cz;
      if (dx * dx + dz * dz <= rSq) {
        out.push(it);
      }
    }
    if (this.divided) {
      this.nw.queryRadius(cx, cz, radius, out);
      this.ne.queryRadius(cx, cz, radius, out);
      this.sw.queryRadius(cx, cz, radius, out);
      this.se.queryRadius(cx, cz, radius, out);
    }
    return out;
  }
}
