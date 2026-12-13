import * as THREE from 'three';
import { bfs, CELL, type Maze } from '@ld/shared';

/**
 * Light visibility mask (GAME_DESIGN.md §20.4).
 * Without shadow maps, torchlight would shine through walls onto the next corridor.
 * For every pooled light we flood-fill the grid from the light's cell and write which
 * cells it can reach into a small texture (1 texel per cell, 1 channel per light).
 * Patched maze materials multiply each point light by that mask.
 */
export class LightMask {
  readonly uniforms: {
    ldMask0: { value: THREE.DataTexture };
    ldMask1: { value: THREE.DataTexture };
    ldGrid: { value: THREE.Vector2 };
    ldCell: { value: number };
  };
  private data: [Uint8Array, Uint8Array];
  private tex: [THREE.DataTexture, THREE.DataTexture];
  private lastCell: Int32Array;
  private dist: Int32Array;

  constructor(private maze: Maze) {
    const n = maze.w * maze.h * 4;
    this.data = [new Uint8Array(n), new Uint8Array(n)];
    this.tex = this.data.map((d) => {
      const t = new THREE.DataTexture(d, maze.w, maze.h, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.magFilter = t.minFilter = THREE.NearestFilter;
      t.needsUpdate = true;
      return t;
    }) as [THREE.DataTexture, THREE.DataTexture];
    this.uniforms = {
      ldMask0: { value: this.tex[0] },
      ldMask1: { value: this.tex[1] },
      ldGrid: { value: new THREE.Vector2(maze.w, maze.h) },
      ldCell: { value: CELL },
    };
    this.lastCell = new Int32Array(8).fill(-2);
    this.dist = new Int32Array(maze.w * maze.h);
  }

  /** Update slot `slot` (0..7) for a light at world (x, z). Cheap when the cell did not change. */
  setLight(slot: number, x: number, z: number, radius: number, enabled: boolean, force = false): void {
    const m = this.maze;
    const cx = Math.min(m.w - 1, Math.max(0, Math.floor(x / CELL)));
    const cy = Math.min(m.h - 1, Math.max(0, Math.floor(z / CELL)));
    const cell = enabled ? cy * m.w + cx : -1;
    if (!force && this.lastCell[slot] === cell) return;
    this.lastCell[slot] = cell;
    const data = this.data[slot >> 2];
    const ch = slot & 3;
    if (cell < 0) {
      for (let i = ch; i < data.length; i += 4) data[i] = 0;
    } else {
      const maxSteps = Math.ceil(radius / CELL) + 1;
      bfs(m, [cell], maxSteps, this.dist);
      for (let i = 0; i < this.dist.length; i++) data[i * 4 + ch] = this.dist[i] >= 0 ? 255 : 0;
    }
    this.tex[slot >> 2].needsUpdate = true;
  }

  /** Call after the maze layout changes (Phase 2 shifts). */
  invalidate(): void {
    this.lastCell.fill(-2);
  }

  dispose(): void {
    this.tex.forEach((t) => t.dispose());
  }
}

export interface PatchOptions {
  /** Walls that sink/rise using a per-instance aRise attribute (0 = sunk, 1 = up). */
  rise?: { height: number };
  /** World-space UVs with this tile size in meters (keeps texture continuous across pieces). */
  worldUvTile?: number;
}

export function patchMazeMaterial(mat: THREE.Material, mask: LightMask, opts: PatchOptions = {}): void {
  const key = `ld|${opts.rise ? 'r' : ''}|${opts.worldUvTile ?? ''}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mask.uniforms);
    if (opts.rise) shader.uniforms.ldWallH = { value: opts.rise.height };

    let vs = shader.vertexShader;
    vs = vs.replace(
      '#include <common>',
      `#include <common>
varying vec3 vLdWorld;
${opts.rise ? 'attribute float aRise;\nuniform float ldWallH;' : ''}`,
    );
    if (opts.rise) {
      vs = vs.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
transformed.y -= ( 1.0 - aRise ) * ( ldWallH + 0.1 );`,
      );
    }
    const tile = opts.worldUvTile ? opts.worldUvTile.toFixed(4) : '';
    vs = vs.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
vec4 ldW = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  ldW = instanceMatrix * ldW;
#endif
vLdWorld = ( modelMatrix * ldW ).xyz;
${
  tile
    ? `
#ifdef USE_INSTANCING
  vec3 ldO = ( modelMatrix * instanceMatrix * vec4( position, 1.0 ) ).xyz;
  vec3 ldN = mat3( modelMatrix ) * mat3( instanceMatrix ) * normal;
#else
  vec3 ldO = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  vec3 ldN = mat3( modelMatrix ) * normal;
#endif
vec2 ldUv = abs( ldN.x ) > 0.5 ? ldO.zy : ( abs( ldN.z ) > 0.5 ? ldO.xy : ldO.xz );
ldUv /= ${tile};
#ifdef USE_MAP
  vMapUv = ldUv;
#endif
#ifdef USE_NORMALMAP
  vNormalMapUv = ldUv;
#endif`
    : ''
}`,
    );
    shader.vertexShader = vs;

    const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
      'getPointLightInfo( pointLight, geometryPosition, directLight );',
      `getPointLightInfo( pointLight, geometryPosition, directLight );
		directLight.color *= ldPick( ldM0, ldM1, UNROLLED_LOOP_INDEX );`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vLdWorld;
uniform sampler2D ldMask0;
uniform sampler2D ldMask1;
uniform vec2 ldGrid;
uniform float ldCell;
float ldPick( vec4 a, vec4 b, int k ) {
  if ( k == 0 ) return a.r;
  if ( k == 1 ) return a.g;
  if ( k == 2 ) return a.b;
  if ( k == 3 ) return a.a;
  if ( k == 4 ) return b.r;
  if ( k == 5 ) return b.g;
  if ( k == 6 ) return b.b;
  return b.a;
}`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        `vec2 ldCellUv = ( floor( vLdWorld.xz / ldCell ) + 0.5 ) / ldGrid;
vec4 ldM0 = texture2D( ldMask0, ldCellUv );
vec4 ldM1 = texture2D( ldMask1, ldCellUv );
${lights}`,
      );
  };
}
