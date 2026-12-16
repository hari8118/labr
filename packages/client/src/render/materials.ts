import * as THREE from 'three';
import type { Preset } from './presets';
import type { SurfaceTextures } from './textures';

/** Material per quality preset (§20.2): Lambert (Low), Phong (Medium), PBR (High). */
export interface SurfaceLook {
  /** 0 = mirror-wet, 1 = bone-dry (PBR roughness). Phong shininess and specular follow from it. */
  roughness?: number;
}

export function surfaceMaterial(preset: Preset, tex: SurfaceTextures, color = 0xffffff, look: SurfaceLook = {}): THREE.Material {
  const rough = look.roughness ?? 0.92;
  const wet = 1 - rough;
  const normalMap = preset.normalMaps ? tex.normalMap : undefined;
  // glowing lines and lava cracks light themselves (no extra lights needed)
  const glow = tex.emissiveMap ? { emissiveMap: tex.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.1 } : {};
  switch (preset.material) {
    case 'standard':
      return new THREE.MeshStandardMaterial({ map: tex.map, normalMap, color, roughness: rough, metalness: 0, ...glow });
    case 'phong':
      return new THREE.MeshPhongMaterial({ map: tex.map, normalMap, color, shininess: 6 + wet * 70, specular: new THREE.Color(0x0c0a08).lerp(new THREE.Color(0x4a4640), Math.min(1, wet * 2)), ...glow });
    default:
      return new THREE.MeshLambertMaterial({ map: tex.map, color, ...glow });
  }
}

export function simpleMaterial(preset: Preset, color: number, extra: THREE.MeshLambertMaterialParameters = {}): THREE.Material {
  return preset.material === 'lambert'
    ? new THREE.MeshLambertMaterial({ color, ...extra })
    : new THREE.MeshPhongMaterial({ color, shininess: 10, ...extra });
}
