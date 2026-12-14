import * as THREE from 'three';

function markTexture(kind: 'x' | 'arrow'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#ffffff';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // chalk: a few rough overlapping strokes
  const stroke = (pts: number[][], w: number) => {
    for (let k = 0; k < 3; k++) {
      g.globalAlpha = 0.45 + k * 0.15;
      g.lineWidth = w - k * 2;
      g.beginPath();
      pts.forEach(([x, y], i) => {
        const jx = x + (Math.random() - 0.5) * 4;
        const jy = y + (Math.random() - 0.5) * 4;
        if (i === 0) g.moveTo(jx, jy);
        else g.lineTo(jx, jy);
      });
      g.stroke();
    }
  };
  if (kind === 'x') {
    stroke([[24, 24], [104, 104]], 12);
    stroke([[104, 24], [24, 104]], 12);
  } else {
    stroke([[64, 112], [64, 20]], 12);
    stroke([[30, 52], [64, 18], [98, 52]], 12);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Chalk marks (§9.6): an X on the wall you face, or an arrow on the floor pointing where you look
 * when no wall is close. A Shift erases them all.
 */
export class ChalkMarks {
  readonly group = new THREE.Group();
  private wallMat: THREE.MeshBasicMaterial;
  private floorMat: THREE.MeshBasicMaterial;
  private wallGeo = new THREE.PlaneGeometry(0.7, 0.7);
  private floorGeo = new THREE.PlaneGeometry(1.0, 1.0).rotateX(-Math.PI / 2);
  private marks: THREE.Mesh[] = [];

  constructor() {
    const params = { transparent: true, opacity: 0.85, depthWrite: false, color: 0xe6eeff, polygonOffset: true, polygonOffsetFactor: -2 };
    this.wallMat = new THREE.MeshBasicMaterial({ ...params, map: markTexture('x') });
    this.floorMat = new THREE.MeshBasicMaterial({ ...params, map: markTexture('arrow') });
  }

  get count(): number {
    return this.marks.length;
  }

  private add(mesh: THREE.Mesh): void {
    this.group.add(mesh);
    this.marks.push(mesh);
    // keep the newest 60
    if (this.marks.length > 60) this.marks.shift()!.removeFromParent();
  }

  /** On a wall surface at (x, y, z) whose outward normal is (nx, nz). */
  addWall(x: number, y: number, z: number, nx: number, nz: number): void {
    const m = new THREE.Mesh(this.wallGeo, this.wallMat);
    m.position.set(x + nx * 0.02, y, z + nz * 0.02);
    m.rotation.y = Math.atan2(nx, nz);
    m.rotation.z = (Math.random() - 0.5) * 0.3;
    this.add(m);
  }

  /** On the floor, the arrow pointing along yaw (the player's facing). */
  addFloor(x: number, z: number, yaw: number): void {
    const m = new THREE.Mesh(this.floorGeo, this.floorMat);
    m.position.set(x, 0.03, z);
    m.rotation.y = yaw;
    this.add(m);
  }

  clear(): void {
    this.marks.forEach((m) => m.removeFromParent());
    this.marks = [];
  }
}
