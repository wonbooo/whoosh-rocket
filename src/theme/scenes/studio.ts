import * as T from 'three';
import { basic, mesh, shader, solid, tau, type World } from './shared';

type Finish = T.Material | string;
type XYZ = [number, number, number];
const finish = (m: Finish) => (typeof m === 'string' ? solid(m) : m);
export function box(p: T.Object3D, size: XYZ, m: Finish, x = 0, y = 0, z = 0) {
  return mesh(p, new T.BoxGeometry(...size), finish(m), x, y, z);
}
export function drum(
  p: T.Object3D,
  top: number,
  bottom: number,
  h: number,
  m: Finish,
  x = 0,
  y = 0,
  z = 0,
  sides = 32,
) {
  return mesh(
    p,
    new T.CylinderGeometry(top, bottom, h, sides),
    finish(m),
    x,
    y,
    z,
  );
}
export function ball(
  p: T.Object3D,
  r: number,
  m: Finish,
  x = 0,
  y = 0,
  z = 0,
  sides = 24,
) {
  return mesh(
    p,
    new T.SphereGeometry(r, sides, Math.ceil(sides * 0.72)),
    finish(m),
    x,
    y,
    z,
  );
}
export function hoop(
  p: T.Object3D,
  r: number,
  tube: number,
  m: Finish,
  x = 0,
  y = 0,
  z = 0,
) {
  return mesh(p, new T.TorusGeometry(r, tube, 7, 96), finish(m), x, y, z);
}
export function pipe(
  p: T.Object3D,
  coords: XYZ[],
  radius: number,
  m: Finish,
  steps = 48,
) {
  const path = new T.CatmullRomCurve3(coords.map((x) => new T.Vector3(...x)));
  return mesh(p, new T.TubeGeometry(path, steps, radius, 7), finish(m));
}
export function batches(
  p: T.Object3D,
  geo: T.BufferGeometry,
  m: Finish,
  count: number,
  place: (obj: T.Object3D, i: number) => string | void,
) {
  const many = new T.InstancedMesh(geo, finish(m), count);
  const obj = new T.Object3D(),
    c = new T.Color();
  for (let i = 0; i < count; i++) {
    obj.position.set(0, 0, 0);
    obj.scale.setScalar(1);
    obj.rotation.set(0, 0, 0);
    const color = place(obj, i);
    obj.updateMatrix();
    many.setMatrixAt(i, obj.matrix);
    if (color) many.setColorAt(i, c.set(color));
  }
  p.add(many);
  return many;
}

// Fill a silhouette with a compact triangle strip. This also works for ranges with steep slopes.
export function strip(
  p: T.Object3D,
  count: number,
  point: (i: number, edge: 0 | 1) => XYZ,
  m: Finish,
) {
  const pos: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (let i = 0; i <= count; i++) {
    const j = i * 2;
    pos.push(...point(i / count, 0), ...point(i / count, 1));
    uv.push(i / count, 0, i / count, 1);
    if (i < count) indices.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return mesh(p, geo, finish(m));
}
export function ridges(
  w: World,
  colors: string[],
  base: number,
  amplitude: number,
  roughness = 0.06,
) {
  const rand = w.rand;
  colors.forEach((color, i) => {
    const a = rand() * tau,
      b = rand() * tau;
    const heights = Array.from(
      { length: 361 },
      (_, k) =>
        base -
        i * 0.68 +
        amplitude *
          (0.45 * Math.sin(k * 0.062 + a) +
            0.3 * Math.cos(k * 0.101 + b) +
            0.14 * Math.cos(k * 0.167 + a) +
            0.06 * Math.sin(k * 0.43)) +
        (rand() - 0.5) * roughness,
    );
    strip(
      w.stage,
      360,
      (f, edge) => [
        (f - 0.57) * 64,
        edge ? heights[Math.round(f * 360)] : -32,
        -16 + 2 * i,
      ],
      basic(color),
    );
  });
}
export function sun(
  p: T.Object3D,
  color: string,
  r: number,
  x: number,
  y: number,
  z: number,
) {
  return mesh(p, new T.CircleGeometry(r, 96), basic(color), x, y, z);
}

// Receding water with broken horizontal reflections, evaluated on the actual lake plane.
export function tide(
  w: World,
  height: number,
  near: string,
  far: string,
  gleam: string,
  lightX: number,
  strength = 1,
) {
  const material = shader(
    w,
    `
 uniform vec3 foreground;uniform vec3 distanceTint;uniform vec3 glint;
 uniform float axis;uniform float strength;
 void main(){
  vec2 water=pos.xy;float depth=smoothstep(-4.,13.,water.y);
  vec2 p=vec2(water.x*1.25,water.y*7.);
  float waves=noise(p+vec2(.18,-.55)*time)+.45*noise(p*2.12-vec2(.34,.06)*time);
  float flicker=smoothstep(.91,1.08,waves);
  float reflection=exp(-abs(water.x-axis+(waves-.65)*1.65)*1.05)*strength;
  vec3 c=mix(foreground,distanceTint,depth);
  c+=glint*(reflection*(.22+1.2*flicker)+.13*flicker+.04*waves);
  gl_FragColor=vec4(c,1.);
 }`,
    {
      side: T.DoubleSide,
      uniforms: {
        foreground: { value: new T.Color(near).convertLinearToSRGB() },
        distanceTint: { value: new T.Color(far).convertLinearToSRGB() },
        glint: { value: new T.Color(gleam).convertLinearToSRGB() },
        axis: { value: lightX },
        strength: { value: strength },
      },
    },
  );
  const surface = mesh(
    w.stage,
    new T.PlaneGeometry(90, 26, 12, 12),
    material,
    0,
    height,
    -1,
  );
  surface.rotation.x = -Math.PI / 2;
  return surface;
}

// Point sprites share a single draw call. The size and phase channels stay static on the CPU.
export function sparks(
  w: World,
  p: T.Object3D,
  total: number,
  make: (i: number) => [XYZ, string, number],
  move = '',
) {
  const pos: number[] = [],
    colors: number[] = [],
    details: number[] = [];
  const tint = new T.Color();
  for (let i = 0; i < total; i++) {
    const [xyz, color, size] = make(i);
    pos.push(...xyz);
    tint.set(color).convertLinearToSRGB();
    colors.push(tint.r, tint.g, tint.b);
    details.push(size, w.rand());
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('tint', new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('detail', new T.Float32BufferAttribute(details, 2));
  const material = new T.ShaderMaterial({
    depthWrite: false,
    transparent: true,
    blending: T.AdditiveBlending,
    uniforms: { time: { value: 0 } },
    vertexShader:
      `attribute vec3 tint;attribute vec2 detail;varying vec3 ink;uniform float time;
   void main(){vec3 q=position;float seed=detail.y;float size=detail.x;
    ink=tint;` +
      move +
      `
    vec4 mv=modelViewMatrix*vec4(q,1.);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp(size*14./max(.01,-mv.z),1.,64.);
   }`,
    fragmentShader: `varying vec3 ink;
   void main(){vec2 st=gl_PointCoord-.5;float r=dot(st,st);
    gl_FragColor=vec4(ink,.72*exp(-54.*r)+.24*exp(-16.*r));
   }`,
  });
  const points = new T.Points(geometry, material);
  points.frustumCulled = false;
  p.add(points);
  w.frames.push((t) => {
    material.uniforms.time.value = t;
  });
  return points;
}
