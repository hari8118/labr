import * as THREE from 'three';
import type { Preset } from './presets';
import type { SurfaceTextures } from './textures';

/** Material per quality preset (§20.2): Lambert (Low), Phong (Medium), PBR (High). */
export function surfaceMaterial(preset: Preset, tex: SurfaceTextures, color = 0xffffff): THREE.Material {
  const normalMap = preset.normalMaps ? tex.normalMap : undefined;
  // glowing lines and lava cracks light themselves (no extra lights needed)
  const glow = tex.emissiveMap ? { emissiveMap: tex.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.1 } : {};
  switch (preset.material) {
    case 'standard':
      return new THREE.MeshStandardMaterial({ map: tex.map, normalMap, color, roughness: 0.92, metalness: 0, ...glow });
    case 'phong':
      return new THREE.MeshPhongMaterial({ map: tex.map, normalMap, color, shininess: 6, specular: 0x0c0a08, ...glow });
    default:
      return new THREE.MeshLambertMaterial({ map: tex.map, color, ...glow });
  }
}

export function simpleMaterial(preset: Preset, color: number, extra: THREE.MeshLambertMaterialParameters = {}): THREE.Material {
  return preset.material === 'lambert'
    ? new THREE.MeshLambertMaterial({ color, ...extra })
    : new THREE.MeshPhongMaterial({ color, shininess: 10, ...extra });
}
