import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import sky from '@/theme/sky.json' with { type: 'json' };

const RADIUS = 100;
const MAX_FOV = 90;
const INITIAL_FOV = 80;
const STAR_THRESHOLD = 0.8;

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

const grainVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const grainFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec2 uResolution;
  varying vec2 vUv;

  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    float grain = hash(vUv * uResolution + uTime * 31.0);
    float intensity = grain * 0.04;
    gl_FragColor = vec4(vec3(intensity), 1.0);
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

export function BuzzScene() {
  const mount = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = mount.current;
    if (!host) return;

    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
      });
    } catch {
      host.dataset.webglUnavailable = 'true';
      return;
    }
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setClearColor(0x000000, 1);
    renderer.autoClear = false;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      INITIAL_FOV,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.1,
      1000,
    );
    camera.position.set(0, 0, 0.01);

    const points = buildStarField(scene);
    const lines = buildConstellationLines(scene);
    const grainScene = new THREE.Scene();
    const grainCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const grainMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2() },
      },
      vertexShader: grainVertexShader,
      fragmentShader: grainFragmentShader,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });
    const grainQuad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      grainMaterial,
    );
    grainScene.add(grainQuad);

    const controls = new OrbitControls(camera, document.body);
    const setInteractiveTarget = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (
        target?.closest(
          'a, button, input, textarea, select, [role="button"], [role="link"]',
        )
      ) {
        controls.enabled = false;
      }
    };
    const restoreControls = () => {
      controls.enabled = true;
    };
    document.addEventListener('pointerdown', setInteractiveTarget, true);
    window.addEventListener('pointerup', restoreControls, true);
    window.addEventListener('pointercancel', restoreControls, true);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.minDistance = 0;
    controls.maxDistance = 0.1;
    controls.rotateSpeed = window.innerWidth <= 800 ? -0.15 : 0.25;
    controls.touches.ONE = THREE.TOUCH.ROTATE;

    let fov = INITIAL_FOV;
    let pinchDistance = 0;
    const raycaster = new THREE.Raycaster();
    raycaster.params.Points.threshold = STAR_THRESHOLD;
    const pointer = new THREE.Vector2();
    const mouseTarget = new THREE.Vector2();
    const mouseOffset = new THREE.Vector2();
    const appliedOffset = new THREE.Vector2();
    const desiredOffset = new THREE.Vector2();
    const lastAppliedOffset = new THREE.Vector2();
    let highlighted = -1;
    const highlight = points.geometry.getAttribute(
      'highlight',
    ) as THREE.BufferAttribute;

    const resize = () => {
      renderer.setSize(window.innerWidth, window.innerHeight);
      camera.aspect = window.innerWidth / Math.max(window.innerHeight, 1);
      camera.updateProjectionMatrix();
      grainMaterial.uniforms.uResolution.value.set(
        window.innerWidth,
        window.innerHeight,
      );
      lines.material.resolution.set(window.innerWidth, window.innerHeight);
    };
    resize();
    window.addEventListener('resize', resize);

    const render = () => {
      const time = clock.getElapsedTime();
      grainMaterial.uniforms.uTime.value = time;
      const response = 0.06;
      mouseOffset.lerp(mouseTarget, response);
      const maxYaw = Math.PI * 0.18;
      const maxPitch = Math.PI * 0.12;
      desiredOffset.set(mouseOffset.x * maxYaw, mouseOffset.y * maxPitch);
      appliedOffset.lerp(desiredOffset, 0.08);
      const deltaYaw = appliedOffset.x - lastAppliedOffset.x;
      const deltaPitch = appliedOffset.y - lastAppliedOffset.y;
      controls.rotateLeft(deltaYaw * 0.35);
      controls.rotateUp(deltaPitch * 0.25);
      lastAppliedOffset.copy(appliedOffset);
      controls.update();
      renderer.clear();
      renderer.render(scene, camera);
      renderer.clearDepth();
      renderer.render(grainScene, grainCamera);
    };

    const updateHighlight = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      mouseTarget.set(pointer.x, pointer.y);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObject(points)[0];
      const next = hit?.index ?? -1;
      if (next === highlighted) return;
      if (highlighted >= 0) highlight.setX(highlighted, 0);
      highlighted = next;
      if (highlighted >= 0) highlight.setX(highlighted, 1);
      highlight.needsUpdate = true;
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      fov += 0.05 * event.deltaY;
      fov = Math.max(15, Math.min(MAX_FOV, fov));
      camera.fov = fov;
      camera.updateProjectionMatrix();
      render();
    };
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      const first = event.touches[0];
      const second = event.touches[1];
      if (!first || !second) return;
      pinchDistance = Math.hypot(
        first.clientX - second.clientX,
        first.clientY - second.clientY,
      );
    };
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      const first = event.touches[0];
      const second = event.touches[1];
      if (!first || !second) return;
      event.preventDefault();
      const distance = Math.hypot(
        first.clientX - second.clientX,
        first.clientY - second.clientY,
      );
      fov += 0.15 * (pinchDistance - distance);
      fov = Math.max(15, Math.min(MAX_FOV, fov));
      camera.fov = fov;
      camera.updateProjectionMatrix();
      pinchDistance = distance;
      render();
    };
    renderer.domElement.addEventListener('pointermove', updateHighlight);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    renderer.domElement.addEventListener('touchstart', onTouchStart, {
      passive: true,
    });
    renderer.domElement.addEventListener('touchmove', onTouchMove, {
      passive: false,
    });

    const clock = new THREE.Clock();
    let frame = 0;
    let running = !reduced && !document.hidden;
    const animate = () => {
      if (!running) return;
      frame = window.requestAnimationFrame(animate);
      render();
    };
    const onVisibility = () => {
      running = !reduced && !document.hidden;
      if (running) frame = window.requestAnimationFrame(animate);
    };
    document.addEventListener('visibilitychange', onVisibility);
    render();
    if (running) animate();

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      renderer.domElement.removeEventListener('pointermove', updateHighlight);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('touchstart', onTouchStart);
      renderer.domElement.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('pointerdown', setInteractiveTarget, true);
      window.removeEventListener('pointerup', restoreControls, true);
      window.removeEventListener('pointercancel', restoreControls, true);
      controls.dispose();
      points.geometry.dispose();
      (points.material as THREE.Material).dispose();
      lines.geometry.dispose();
      (lines.material as THREE.Material).dispose();
      grainQuad.geometry.dispose();
      grainMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={mount} aria-hidden="true" className="fixed inset-0 z-0" />;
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
