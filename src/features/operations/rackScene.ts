import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { paints, type Mode, type Position } from './warehouse';

export type Angle = '全景' | '俯视' | '正面';
export interface SceneHandlers {
  onSlot: (id: string) => void;
  onHover: (index: number, x: number, y: number) => void;
  onFail: () => void;
}
type Box = [number, number, number, number, number, number, string?];

export function rackScene(
  host: HTMLDivElement,
  racks: Position[],
  handlers: SceneHandlers,
) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error('未启用 WebGL 2');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    context: gl,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0c1b30');
  const camera = new THREE.PerspectiveCamera(33, 1, 0.08, 300);
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  canvas.setAttribute(
    'aria-label',
    '可旋转仓库模型。也可使用下方货位列表选择。',
  );
  canvas.style.cssText =
    'width:100%;height:100%;display:block;touch-action:none';
  host.appendChild(canvas);
  const controls = new OrbitControls(camera, canvas);
  controls.minPolarAngle = 0.035;
  controls.maxPolarAngle = Math.PI * 0.491;
  controls.minDistance = 1.8;
  controls.maxDistance = 105;
  controls.screenSpacePanning = true;
  controls.zoomToCursor = true;
  controls.autoRotateSpeed = 0.68;
  const maxX = Math.max(...racks.map((v) => v.x)),
    maxY = Math.max(...racks.map((v) => v.y)),
    maxZ = Math.max(...racks.map((v) => v.z));
  const stepX = 1.56,
    stepZ = 3.22,
    stepY = 1.12;
  const w = (maxX + 1) * stepX,
    d = maxZ * stepZ + 1.45,
    h = (maxY + 1) * stepY;
  const X = (i: number) => (i - maxX / 2) * stepX,
    Z = (i: number) => (i - maxZ / 2) * stepZ;
  const stageW = w + 3.7,
    stageD = d + 3.1;
  const keyLight = new THREE.DirectionalLight(0xfff3dc, 2.12);
  keyLight.position.set(-5, 10, 6);
  const rim = new THREE.DirectionalLight(0x7cb4ff, 1.55);
  rim.position.set(4, 3, -8);
  scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x93aaca, 1.56), keyLight, rim);
  const box = new THREE.BoxGeometry();
  const mat = new THREE.MeshStandardMaterial({
    metalness: 0.28,
    roughness: 0.57,
  });
  const crateMat = new THREE.MeshStandardMaterial({
    metalness: 0.11,
    roughness: 0.63,
  });
  function batch(
    list: Box[],
    shape: THREE.BufferGeometry = box,
    material = mat,
  ) {
    const mesh = new THREE.InstancedMesh(shape, material, list.length);
    const transform = new THREE.Object3D(),
      color = new THREE.Color();
    list.forEach(([x, y, z, a, b, c, hex], i) => {
      transform.position.set(x, y, z);
      transform.scale.set(a, b, c);
      transform.updateMatrix();
      mesh.setMatrixAt(i, transform.matrix);
      mesh.setColorAt(i, color.set(hex ?? '#ffffff'));
    });
    scene.add(mesh);
    return mesh;
  }
  const fixed: Box[] = [
    [0, -0.19, 0, stageW, 0.34, stageD, '#283e58'],
    [0, -0.34, 0, stageW - 0.12, 0.1, stageD - 0.1, '#172a40'],
  ];
  for (const s of [-1, 1]) {
    fixed.push(
      [
        s * (stageW / 2 - 0.22),
        0.002,
        0,
        0.045,
        0.022,
        stageD - 0.42,
        '#46acbc',
      ],
      [
        0,
        0.002,
        s * (stageD / 2 - 0.22),
        stageW - 0.4,
        0.022,
        0.045,
        '#46acbc',
      ],
    );
  }
  const grid = new THREE.GridHelper(
    Math.max(20, stageW * 2.5, stageD * 2.5),
    50,
    0x36556f,
    0x223951,
  );
  grid.position.y = -0.43;
  scene.add(grid);
  const frames = new Map<string, { x: number; z: number; highest: number }>();
  const aisles = new Map<number, string>();
  const goods: Box[] = [],
    pallets: Box[] = [],
    stickers: Box[] = [];
  const rounded = new RoundedBoxGeometry(1, 1, 1, 2, 0.052);
  const top = 0.61;
  for (const { slot, x, y, z } of racks) {
    const X0 = X(x),
      Y0 = y * stepY,
      Z0 = Z(z);
    aisles.set(z, (slot.mapped ? '' : '示意 ') + slot.aisle + ' 巷');
    const k = x + ',' + z;
    frames.set(k, {
      x: X0,
      z: Z0,
      highest: Math.max(y, frames.get(k)?.highest ?? 0),
    });
    fixed.push(
      [X0, Y0 + 0.069, Z0, stepX, 0.13, 1.26, '#597b99'],
      [X0, Y0 + 0.07, Z0 + 0.633, 1.37, 0.064, 0.025, '#ed9a49'],
    );
    pallets.push([X0, Y0 + 0.17, Z0, 1.26, 0.083, 1.05, '#947a61']);
    goods.push([X0, Y0 + top, Z0, 1.221, 0.784, 1.015, '#27c5b1']);
    for (const dx of [-0.37, 0.37])
      stickers.push([X0 + dx, Y0 + top, Z0, 0.033, 0.785, 1.02, '#274456']);
    stickers.push(
      [X0 + 0.12, Y0 + top + 0.065, Z0 + 0.511, 0.36, 0.17, 0.012, '#e9f2ea'],
      [X0 + 0.12, Y0 + top + 0.085, Z0 + 0.52, 0.29, 0.025, 0.01, '#4f6271'],
      [X0 + 0.045, Y0 + top + 0.032, Z0 + 0.52, 0.14, 0.019, 0.01, '#667475'],
    );
  }
  for (const frame of frames.values()) {
    const y = (frame.highest + 1) * stepY;
    for (const s of [-1, 1])
      for (const t of [-1, 1])
        fixed.push([
          frame.x + s * (stepX / 2 - 0.033),
          y / 2,
          frame.z + t * 0.595,
          0.057,
          y,
          0.075,
          '#83a6bf',
        ]);
    fixed.push([frame.x, 0.028, frame.z, 1.62, 0.044, 1.39, '#122436']);
  }
  const textures: THREE.Texture[] = [];
  for (const [i, label] of aisles) {
    const z = Z(i);
    for (let u = -w / 2; u <= w / 2; u += 0.83)
      fixed.push([u, 0.003, z + 1.35, 0.46, 0.024, 0.043, '#ecb25a']);
    for (const side of [-1, 1])
      fixed.push([
        side * (w / 2 + 0.35),
        0.008,
        z,
        0.065,
        0.02,
        1.49,
        '#e2b866',
      ]);
    const plane = document.createElement('canvas');
    plane.width = 256;
    plane.height = 84;
    const ctx = plane.getContext('2d');
    if (!ctx) continue;
    ctx.fillStyle = '#0f2840';
    ctx.fillRect(0, 0, 256, 84);
    ctx.strokeStyle = '#4e92b7';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 80);
    ctx.font = '600 40px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#dcf7ff';
    ctx.fillText(label, 128, 57, 232);
    const texture = new THREE.CanvasTexture(plane);
    texture.colorSpace = THREE.SRGBColorSpace;
    textures.push(texture);
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, depthTest: true }),
    );
    sprite.scale.set(1.37, 0.45, 1);
    sprite.position.set(-w / 2 - 0.86, 0.46, z);
    scene.add(sprite);
  }
  batch(fixed);
  batch(pallets);
  batch(stickers);
  const crates = batch(goods, rounded, crateMat);
  const shell = new THREE.BoxGeometry(1.365, 0.91, 1.133);
  const edges = new THREE.EdgesGeometry(shell);
  shell.dispose();
  const guide = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({
      color: 0xffffff,
      depthTest: false,
      transparent: true,
      opacity: 0.91,
    }),
  );
  guide.renderOrder = 9;
  scene.add(guide);
  let active = new Set<string>(),
    chosen = '',
    hover = -1,
    disposed = false,
    angle: Angle = '全景';
  let visible = true,
    frame = 0,
    rotating = false;
  const raycaster = new THREE.Raycaster(),
    cursor = new THREE.Vector2();
  function refresh() {
    if (disposed || frame || document.hidden || !visible) return;
    frame = requestAnimationFrame(render);
  }
  function render() {
    frame = 0;
    if (disposed || document.hidden || !visible) return;
    if (rotating) controls.update();
    renderer.render(scene, camera);
    if (rotating) refresh();
  }
  let manualCamera = false;
  const cameraMoved = () => {
    manualCamera = true;
  };
  function reset(view: Angle = '全景') {
    manualCamera = false;
    angle = view;
    const dir =
      view === '俯视'
        ? new THREE.Vector3(0, 1, 0.04)
        : view === '正面'
          ? new THREE.Vector3(0, 0.12, 1)
          : new THREE.Vector3(-0.63, 0.7, 1);
    const target = new THREE.Vector3(0, h * 0.4, 0);
    controls.target.copy(target);
    camera.position.copy(target).add(dir.normalize());
    camera.lookAt(target);
    camera.updateMatrixWorld();
    let distance = 1;
    const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    for (const u of [-1, 1])
      for (const v of [-1, 1])
        for (const y of [-0.25, h]) {
          const p = new THREE.Vector3((u * stageW) / 2, y, (v * stageD) / 2)
            .sub(target)
            .applyQuaternion(camera.quaternion.clone().invert());
          distance = Math.max(
            distance,
            p.z +
              Math.max(Math.abs(p.y), Math.abs(p.x) / camera.aspect) / tangent,
          );
        }
    controls.maxDistance = Math.max(105, distance * 1.6);
    camera.far = controls.maxDistance * 3;
    camera.updateProjectionMatrix();
    camera.position.copy(target).addScaledVector(dir, distance * 1.055);
    controls.update();
    refresh();
  }
  function resize() {
    const width = host.clientWidth,
      height = host.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    renderer.setSize(width, height, false);
    if (manualCamera || rotating) {
      camera.updateProjectionMatrix();
      refresh();
    } else reset(angle);
  }
  const scaler = new ResizeObserver(resize);
  const view = new IntersectionObserver((entries) => {
    visible = entries[0]?.isIntersecting ?? true;
    refresh();
  });
  function tint() {
    const i = hover >= 0 ? hover : racks.findIndex((p) => p.slot.id === chosen);
    guide.visible = i >= 0;
    if (i >= 0) guide.position.set(goods[i][0], goods[i][1], goods[i][2]);
    refresh();
  }
  function update(mode: Mode, allowed: Set<string>, selected: string) {
    chosen = selected;
    active = allowed;
    hover = -1;
    handlers.onHover(-1, 0, 0);
    const color = new THREE.Color();
    racks.forEach(({ slot }, i) => {
      crates.setColorAt(
        i,
        color.set(active.has(slot.id) ? paints[slot.codes[mode]] : '#2c4158'),
      );
    });
    if (crates.instanceColor) crates.instanceColor.needsUpdate = true;
    tint();
  }
  const hit = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top;
    cursor.set((x / rect.width) * 2 - 1, 1 - (y / rect.height) * 2);
    raycaster.setFromCamera(cursor, camera);
    const index =
      raycaster
        .intersectObject(crates, false)
        .find(
          (r) =>
            r.instanceId != null && active.has(racks[r.instanceId].slot.id),
        )?.instanceId ?? -1;
    return { index, x, y };
  };
  let downX = 0,
    downY = 0;
  const down = (e: PointerEvent) => {
    downX = e.clientX;
    downY = e.clientY;
    leave();
  };
  const up = (e: PointerEvent) => {
    if (e.button !== 0 || Math.hypot(downX - e.clientX, downY - e.clientY) > 5)
      return;
    const { index } = hit(e);
    if (index >= 0) handlers.onSlot(racks[index].slot.id);
  };
  const leave = () => {
    hover = -1;
    canvas.style.cursor = 'grab';
    handlers.onHover(-1, 0, 0);
    tint();
  };
  const move = (e: PointerEvent) => {
    if (e.buttons || e.pointerType === 'touch') return;
    const { index, x, y } = hit(e);
    canvas.style.cursor = index >= 0 ? 'pointer' : 'grab';
    if (index !== hover) {
      hover = index;
      tint();
    }
    handlers.onHover(index, x, y);
  };
  const lost = (e: Event) => {
    e.preventDefault();
    handlers.onFail();
  };
  document.addEventListener('visibilitychange', refresh);
  controls.addEventListener('start', cameraMoved);
  controls.addEventListener('change', refresh);
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerleave', leave);
  scaler.observe(host);
  view.observe(host);
  resize();
  return {
    update,
    reset,
    rotate(on: boolean) {
      controls.autoRotate = rotating = on;
      refresh();
    },
    dispose() {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      scaler.disconnect();
      view.disconnect();
      document.removeEventListener('visibilitychange', refresh);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerleave', leave);
      controls.removeEventListener('start', cameraMoved);
      controls.removeEventListener('change', refresh);
      controls.dispose();
      const materials = new Set<THREE.Material>(),
        geos = new Set<THREE.BufferGeometry>();
      scene.traverse((node) => {
        if (node instanceof THREE.InstancedMesh) node.dispose();
        if (
          node instanceof THREE.Mesh ||
          node instanceof THREE.Line ||
          node instanceof THREE.Sprite
        ) {
          if (!(node instanceof THREE.Sprite)) geos.add(node.geometry);
          for (const m of [node.material].flat()) materials.add(m);
        }
      });
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
      geos.forEach((g) => g.dispose());
      renderer.dispose();
      if (!gl.isContextLost()) renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
