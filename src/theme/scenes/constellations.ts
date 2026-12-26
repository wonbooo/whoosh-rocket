import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import sky from '@/theme/sky.json' with { type: 'json' };

const RADIUS = 100;
const starVertexShader = /* glsl */ `
  uniform float uDistanceScale;
  attribute float starSize;
  attribute vec3 starColor;
  attribute float highlight;
  attribute float starBrightness;
  varying vec3 vColor;
  varying float vHighlight;
  varying float vBrightness;

  void main() {
    vColor = starColor;
    vHighlight = highlight;
    vBrightness = starBrightness;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float scale = 1.0 + highlight * 0.3;
    gl_PointSize = starSize * projectionMatrix[1][1] * 12.87 * scale * uDistanceScale;
    gl_PointSize = clamp(gl_PointSize, 1.0, 80.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const starFragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vHighlight;
  varying float vBrightness;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float core = exp(-60.0 * dist * dist);
    float haloDecay = 20.0 / (vBrightness * vBrightness);
    float halo = exp(-haloDecay * dist * dist);
    float brightSpikes = smoothstep(0.3, 1.0, vBrightness);
    float spikeStrength = 0.8 * brightSpikes;
    float spikeWidth = 400.0 + dist * 3000.0;
    float radial = 1.0 / (1.0 + 10.0 * dist * dist);
    float diffraction = 0.7 + 0.3 * cos(dist * 50.0);

    float s1 = exp(-spikeWidth * uv.y * uv.y);
    float c60 = 0.5;
    float s60 = 0.866;
    vec2 r60 = vec2(c60 * uv.x - s60 * uv.y, s60 * uv.x + c60 * uv.y);
    float s2 = exp(-spikeWidth * r60.y * r60.y);
    vec2 r120 = vec2(-c60 * uv.x - s60 * uv.y, s60 * uv.x - c60 * uv.y);
    float s3 = exp(-spikeWidth * r120.y * r120.y);
    float spikes6 = radial * diffraction * (s1 + s2 + s3);
    float spikes = spikes6 * spikeStrength;

    vec3 color = mix(vColor, vec3(1.0), core * 0.7);
    float dimming = mix(0.8, 1.0, vBrightness);
    float alpha = max(max(core, halo * 0.7), spikes) * dimming;
    color = mix(color, vec3(1.0), vHighlight * 0.5);
    alpha = min(1.0, alpha * (1.0 + vHighlight * 0.8));
    gl_FragColor = vec4(color, alpha);
  }
`;

type StarRow = [number, number, number, number];

function project(ra: number, dec: number): [number, number, number] {
  const longitude = (-ra / 24) * Math.PI * 2;
  const latitude = (dec / 180) * Math.PI;
  return [
    RADIUS * Math.cos(latitude) * Math.cos(longitude),
    RADIUS * Math.sin(latitude),
    RADIUS * Math.cos(latitude) * Math.sin(longitude),
  ];
}

function starSize(magnitude: number): number {
  const flux = 10 ** (-0.4 * magnitude);
  return Math.max(0.3, 3.7 * flux ** 0.4 * 1.8);
}

function starColor(colorIndex: number): [number, number, number] {
  if (colorIndex < -0.2) return [0.4, 0.55, 1];
  if (colorIndex < 0) return [0.55, 0.7, 1];
  if (colorIndex < 0.3) return [1, 1, 1];
  if (colorIndex < 0.6) return [1, 0.95, 0.75];
  if (colorIndex < 0.8) return [1, 0.88, 0.45];
  if (colorIndex < 1.2) return [1, 0.65, 0.25];
  return [1, 0.4, 0.2];
}

function brightness(magnitude: number): number {
  return Math.max(0.05, Math.min(1, 1 - (magnitude + 1.5) / 7.9));
}

function buildStarField(scene: THREE.Scene): THREE.Points {
  const rows = sky.stars as StarRow[];
  const positions: number[] = [];
  const colors: number[] = [];
  const sizes: number[] = [];
  const brightnesses: number[] = [];
  const highlights = new Float32Array(rows.length);

  rows.forEach(([ra, dec, magnitude, colorIndex]) => {
    positions.push(...project(ra, dec));
    colors.push(...starColor(colorIndex));
    sizes.push(starSize(magnitude));
    brightnesses.push(brightness(magnitude));
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute(
    'starColor',
    new THREE.Float32BufferAttribute(colors, 3),
  );
  geometry.setAttribute('starSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('highlight', new THREE.BufferAttribute(highlights, 1));
  geometry.setAttribute(
    'starBrightness',
    new THREE.Float32BufferAttribute(brightnesses, 1),
  );
  const material = new THREE.ShaderMaterial({
    uniforms: { uDistanceScale: { value: 1 } },
    vertexShader: starVertexShader,
    fragmentShader: starFragmentShader,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  scene.add(points);
  return points;
}

function buildConstellationLines(scene: THREE.Scene): LineSegments2 {
  const rows = sky.stars as StarRow[];
  const positions: number[] = [];
  for (const [from, to] of sky.links) {
    const start = rows[from];
    const end = rows[to];
    if (!start || !end) continue;
    positions.push(...project(start[0], start[1]), ...project(end[0], end[1]));
  }
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(positions);
  const material = new LineMaterial({
    color: 0xffffff,
    linewidth: 1.5,
    transparent: true,
    opacity: 0.3,
    depthTest: false,
    depthWrite: false,
  });
  material.resolution.set(window.innerWidth, window.innerHeight);
  const lines = new LineSegments2(geometry, material);
  lines.computeLineDistances();
  scene.add(lines);
  return lines;
}

import type { World } from './shared';
export function constellations(w: World) {
  const root = new THREE.Scene();
  const points = buildStarField(root);
  const lines = buildConstellationLines(root);
  const material = points.material as THREE.ShaderMaterial;
  const highlight = points.geometry.getAttribute('highlight');
  const ray = new THREE.Raycaster();
  const cursor = new THREE.Vector2();
  let active = -1,
    lastX = 0,
    lastY = 0;
  const amount = w.particles;
  material.uniforms.uDistanceScale.value = Math.max(
    0.44,
    Math.min(1.55, amount),
  );
  points.geometry.setDrawRange(
    0,
    Math.ceil(highlight.count * Math.min(1, amount)),
  );
  const sky = new THREE.Group();
  sky.add(points, lines);
  w.stage.add(sky);
  sky.position.z = w.camera.position.z;
  w.frames.push((t, x, y) => {
    sky.rotation.y = 0.044 * Math.sin(t * 0.052) + x * 0.093;
    sky.rotation.x = -y * 0.067;
    if (Math.abs(x - lastX) + Math.abs(y - lastY) > 0.008) {
      lastX = x;
      lastY = y;
      cursor.set(x, -y);
      ray.setFromCamera(cursor, w.camera);
      const next = ray.intersectObject(points)[0]?.index ?? -1;
      if (active !== next) {
        if (active >= 0) highlight.setX(active, 0);
        if (next >= 0) highlight.setX(next, 1);
        highlight.needsUpdate = true;
        active = next;
      }
    }
  });
}
