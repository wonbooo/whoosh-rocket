import * as T from 'three';
import {
  basic,
  glow,
  group,
  halo,
  light,
  mesh,
  sky,
  solid,
  stars,
  strokes,
  tau,
  type World,
} from './shared';
import { lake } from './landscape';
const vec = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
export function grove(w: World, seasons = false) {
  const r = w.rand,
    root = group(w.hero, seasons ? 0.22 : 1.25, -1.18, 0);
  light(w, '#fff7d6', '#e8f4ff', 2);
  if (!seasons)
    sky(w, ['#f7d1da', '#fce9d8', '#f8e6f0'], (c, a, b) =>
      halo(c, 0.66 * a, b * 0.22, 226, '#fff9d3', 0.9),
    );
  mesh(
    w.stage,
    new T.CircleGeometry(0.74, 88),
    basic('#fff6dc'),
    -2.16,
    0.91,
    -4,
  );
  glow(w.stage, '#fffbe2', -2.16, 0.91, -4.1, 3.3, 0.76, 1, false);
  const tree = group(root);
  const branches = new T.InstancedMesh(
    new T.CylinderGeometry(0.62, 1, 1, 6),
    solid(seasons ? '#644133' : '#6a3442'),
    700,
  );
  const leaves = new T.InstancedMesh(
    new T.DodecahedronGeometry(1),
    solid('#ffffff', 0.02, 0.92),
    800,
  );
  let bi = 0,
    li = 0;
  const temp = new T.Object3D(),
    up = vec(0, 1, 0);
  function branch(
    start: T.Vector3,
    end: T.Vector3,
    rad: number,
    level: number,
  ) {
    const direction = end.clone().sub(start);
    temp.position.copy(start).lerp(end, 0.5);
    temp.scale.set(rad, direction.length() + rad * 0.95, rad);
    temp.quaternion.setFromUnitVectors(up, direction.clone().normalize());
    temp.updateMatrix();
    branches.setMatrixAt(bi++, temp.matrix);
    if (!level) {
      for (let i = 0; i < 4; i++) {
        temp.position
          .copy(end)
          .add(vec((r() - 0.5) * 0.52, r() * 0.33 - 0.16, (r() - 0.5) * 0.46));
        temp.rotation.set(r() * 0.4, r() * 3, r() * 0.5 - 0.25);
        const s = 0.13 + r() * 0.28;
        temp.scale.set(s, s * (0.55 + r() * 0.17), s * 0.8);
        temp.updateMatrix();
        leaves.setMatrixAt(li, temp.matrix);
        leaves.setColorAt(
          li,
          new T.Color(
            seasons
              ? ['#fff5ef', '#cbccdb', '#f7ecea'][li % 3]
              : ['#ffa0bd', '#ffcee1', '#f980a4', '#ffdcdd', '#fdaaa8'][li % 5],
          ),
        );
        li++;
      }
      return;
    }
    for (let i = 0; i < 3; i++) {
      const angle = (i * tau) / 3 + r() * 1.5,
        dist = 0.36 * level * (0.47 + r() * 0.58);
      const d = direction
        .clone()
        .multiplyScalar(0.37)
        .add(
          vec(
            Math.cos(angle) * dist,
            0.17 + r() * 0.26,
            Math.sin(angle) * dist * 0.66,
          ),
        );
      branch(end, end.clone().add(d), rad * 0.64, level - 1);
    }
  }
  branch(vec(0, 0, 0), vec(-0.13, 0.64, 0.1), 0.15, 3);
  branch(vec(-0.04, 0.13, 0), vec(0.62, 0.82, 0), 0.105, 3);
  branch(vec(-0.12, 0.48, 0), vec(-0.89, 0.81, 0.08), 0.076, 2);
  branches.count = bi;
  leaves.count = li;
  branches.frustumCulled = leaves.frustumCulled = false;
  tree.add(branches, leaves);
  const slope = mesh(
    root,
    new T.DodecahedronGeometry(1),
    solid(seasons ? '#7ba47d' : '#9c6d71'),
    0,
    -0.29,
    -0.04,
  );
  slope.scale.set(3.1, 0.54, 1.32);
  if (seasons) {
    const hill = group(w.stage, 0, -3.4, -3.2);
    for (let i = 0; i < 18; i++) {
      const shape = new T.IcosahedronGeometry(1, 1);
      const globe = mesh(
        hill,
        shape,
        basic(i % 2 ? '#8cafa3' : '#c2d3b9'),
        (i - 11) * 2.7,
        -0.31 + r() * 0.5,
        -r() * 3,
      );
      globe.scale.set(3.4, 1.16 + r() * 0.73, 1.34);
    }
    for (let i = 0; i < 37; i++) {
      const a = r() * tau,
        d = r() * 1.5 + 0.72;
      mesh(
        root,
        new T.DodecahedronGeometry(0.052 + r() * 0.117),
        solid(['#e2ad70', '#a9bc73', '#67876d'][i % 3]),
        d * Math.cos(a),
        -0.036,
        d * 0.52 * Math.sin(a),
      );
    }
  } else {
    const house = group(w.hero, -2.15, -1.04, -1.22);
    const red = solid('#ae4550'),
      tile = solid('#4c3648');
    for (let i = 0; i < 3; i++) {
      const d = 1 - i * 0.18;
      const level = group(house, 0, 0.63 * i, 0);
      level.scale.set(d, 1, d);
      for (const side of [-1, 1])
        mesh(
          level,
          new T.CylinderGeometry(0.045, 0.047, 0.6, 8),
          red,
          side * 0.54,
          0.27,
          0.12,
        );
      mesh(level, new T.BoxGeometry(1.12, 0.25, 0.23), red, 0, 0.47, 0);
      const roof = new T.Shape();
      roof.moveTo(-1, 0.55);
      roof.quadraticCurveTo(-0.37, 0.63, 0, 1.03);
      roof.quadraticCurveTo(0.37, 0.63, 1, 0.55);
      roof.quadraticCurveTo(0, 0.33, -1, 0.55);
      mesh(
        level,
        new T.ExtrudeGeometry(roof, { depth: 0.4, bevelEnabled: false }),
        tile,
        0,
        0,
        -0.12,
      );
      mesh(
        level,
        new T.BoxGeometry(0.78, 0.38, 0.15),
        basic('#ffdfad'),
        0,
        0.23,
        -0.02,
      );
      for (let k = 0; k < 4; k++)
        mesh(
          level,
          new T.BoxGeometry(0.012, 0.38, 0.02),
          red,
          -0.32 + 0.22 * k,
          0.23,
          0.13,
        );
    }
    const cable: number[] = [];
    for (let i = 0; i <= 55; i++) {
      const x = i / 55;
      cable.push(-7 + x * 6, -0.82 + Math.sin(x * Math.PI) * 0.46, 0);
    }
    strokes(w.stage, cable, '#702c43', 0.92);
    lake(w, 'sakura');
  }
  const count = Math.floor(190 * w.particles);
  const petals = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    basic(seasons ? '#f9b359' : '#ef7e9e', 0.88),
    count,
  );
  petals.frustumCulled = false;
  w.stage.add(petals);
  const pollen = Array.from({ length: count }, () => [
    r() * 17 - 11,
    r() * 10,
    r() * 5,
    r() * tau,
    0.016 + r() * 0.039,
  ]);
  const start = Math.floor(((new Date().getMonth() + 10) % 12) / 3);
  const tones = ['#ffafd3', '#6ba665', '#ff7e3d', '#f6fbff'].map(
    (c) => new T.Color(c),
  );
  const seasonsSky = ['#ffe7f2', '#c1ddfa', '#ffdcb3', '#e0f2ff'].map(
    (c) => new T.Color(c),
  );
  const skyColor = new T.Color();
  w.frames.push((t) => {
    const phase = (start + t / 13) % 4,
      ix = Math.floor(phase),
      next = (ix + 1) % 4,
      blend = T.MathUtils.smoothstep(phase % 1, 0.46, 0.96);
    leaves.rotation.z = 0.011 * Math.sin(1.4 * t);
    leaves.rotation.x = 0.016 * Math.sin(t * 0.5);
    if (seasons) {
      leaves.material.color.copy(tones[ix]).lerp(tones[next], blend);
      petals.material.color.copy(leaves.material.color);
      skyColor.copy(seasonsSky[ix]).lerp(seasonsSky[next], blend);
      w.scene.background = skyColor;
    }
    pollen.forEach(([x, y, z, a, s], i) => {
      const yy = 3.45 - ((t * (0.32 + s * 4) + y) % 10);
      temp.position.set(x + Math.sin(a + t * 0.75) * 0.51 + yy * 0.39, yy, z);
      temp.scale.set(s, s * 0.59, s * 0.18);
      temp.rotation.set(t * 1.4 + a, a + t * 0.63, t + a);
      temp.updateMatrix();
      petals.setMatrixAt(i, temp.matrix);
    });
    petals.instanceMatrix.needsUpdate = true;
  });
}
export function forest(w: World) {
  sky(w, ['#041426', '#215558', '#071526'], (c, a, b) =>
    halo(c, 0.76 * a, 0.15 * b, 388, '#86c5ac', 0.5),
  );
  stars(w, 630);
  const r = w.rand;
  glow(w.hero, '#f3ffd0', 0.51, 1.18, -4.1, 4.66, 0.39);
  mesh(
    w.hero,
    new T.CircleGeometry(0.64, 64),
    basic('#f5f7c4'),
    0.51,
    1.18,
    -4,
  );
  for (let i = 0; i < 5; i++) {
    const n = 55,
      cones = new T.InstancedMesh(
        new T.ConeGeometry(1, 1, 8),
        basic(['#396c6b', '#265856', '#133a3b', '#0a2b31', '#061d23'][i]),
        n * 4,
      );
    const temp = new T.Object3D();
    const z = -3 + i * 0.65;
    for (let j = 0; j < n; j++) {
      const x = (j / n) * 24 - 17 + r() * 0.38;
      const h =
        (0.87 + 0.52 * r()) * (0.54 + Math.abs(x - 0.57) * 0.222 + r() * 0.46) +
        1.8;
      for (let k = 0; k < 4; k++) {
        const radius = (0.266 + r() * 0.085) * (h * 0.785) * (1 - k * 0.196);
        temp.scale.set(radius, h * (0.45 - 0.038 * k), radius);
        temp.rotation.set(0, r(), (r() - 0.5) * 0.038);
        temp.position.set(x, h * (0.175 + k * 0.177) - 2.29 - 0.112 * i, z);
        temp.updateMatrix();
        cones.setMatrixAt(j * 4 + k, temp.matrix);
      }
    }
    w.stage.add(cones);
  }
  lake(w, 'forest');
  const count = Math.ceil(260 * w.particles);
  const values = [],
    seeds = [];
  for (let i = 0; i < count; i++) {
    values.push(r() * 16 - 11, r() * 4 - 2.56, r() * 6);
    seeds.push(r());
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(values, 3));
  geometry.setAttribute('seed', new T.Float32BufferAttribute(seeds, 1));
  const flies = new T.Points(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { time: { value: 0 } },
      vertexShader: `uniform float time; attribute float seed;varying float a;
 void main(){
 vec3 p=position;
 float t=seed*73.+time*(.31+seed*.67);
 a=.28+.72*pow(.5+.5*cos(t*2.4),3.);
 p.xy+=.3*vec2(cos(t*1.25),sin(t*1.35));
 vec4 q=modelViewMatrix*vec4(p,1.);
 gl_PointSize=(13.+seed*17.)*9./(-q.z);
 gl_Position=projectionMatrix*q;
 }`,
      fragmentShader: `varying float a;
 void main(){
 vec2 p=gl_PointCoord-.5;
 float d=dot(p,p);
 vec3 c=mix(vec3(.68,1.,.12),vec3(1.,.86,.25),a);
 gl_FragColor=vec4(c,a*(exp(-d*30.)*.36+1.3*exp(-d*320.)));
 }`,
    }),
  );
  w.stage.add(flies);
  w.frames.push((t) => {
    flies.material.uniforms.time.value = t;
  });
}
