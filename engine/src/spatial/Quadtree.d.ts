export class Quadtree<T extends { x: number; z: number } = { x: number; z: number }> {
  constructor(x: number, z: number, halfSize: number, capacity?: number, maxDepth?: number, depth?: number);
  clear(x?: number, z?: number, halfSize?: number): void;
  insert(item: T): boolean;
  queryRadius(cx: number, cz: number, radius: number, out?: T[]): T[];
}
