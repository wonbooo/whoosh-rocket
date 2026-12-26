import * as T from 'three';
import type { SceneStyle } from '../gallery';
export const tau = Math.PI * 2;
export type Tick = (t: number, x: number, y: number) => void;
export interface World {
  scene: T.Scene;
  camera: T.PerspectiveCamera;
  stage: T.Group;
  hero: T.Group;
  sky: SceneStyle;
  rand: () => number;
  particles: number;
  frames: Tick[];
  dispose: () => void;
  resize: (w: number, h: number, preview: boolean) => void;
}
export function seeded(n = 20261226) {
  return () => {
    n = (Math.imul(1664525, n) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}
export function texture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  draw(ctx, w, h);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}
export function gradient(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  colors: string[],
) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}
export function halo(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  intensity = 1,
) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(0.4, color + '64');
  g.addColorStop(1, color + '00');
  ctx.globalAlpha = intensity;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}
export function sky(
  w: World,
  colors: string[],
  draw?: (ctx: CanvasRenderingContext2D, a: number, b: number) => void,
) {
  w.scene.background = texture(1536, 960, (ctx, a, b) => {
    gradient(ctx, a, b, colors);
    draw?.(ctx, a, b);
  });
}
export function createWorld(style: SceneStyle, particles: number): World {
  const scene = new T.Scene(),
    stage = new T.Group(),
    hero = new T.Group();
  const camera = new T.PerspectiveCamera(39.30765, 1, 0.05, 240);
  camera.position.set(0, 0, 14);
  scene.add(stage);
  stage.add(hero);
  scene.background = new T.Color(style.bg);
  const frames: Tick[] = [];
  const resize = (w: number, h: number, preview: boolean) => {
    const ratio = w / h;
    const zoom = preview ? 1.48 : 1;
    const focal = style.id === 'default';
    camera.fov = focal
      ? 80
      : (2 * Math.atan(Math.max(10, 8 / ratio) / 28 / zoom) * 180) / Math.PI;
    camera.aspect = ratio;
    if (!focal)
      camera.setViewOffset(
        w,
        h,
        -w * (preview ? 0.08 : w < 680 ? 0.17 : 0.245),
        h * (preview ? 0.035 : w < 1024 ? 0.19 : 0.265),
        w,
        h,
      );
    camera.updateProjectionMatrix();
  };
  const dispose = () => {
    const geometries = new Set<T.BufferGeometry>(),
      materials = new Set<T.Material>(),
      textures = new Set<T.Texture>();
    scene.traverse((obj) => {
      const node = obj as T.Mesh;
      if (node instanceof T.InstancedMesh) node.dispose();
      if (node.geometry && !('isSprite' in node)) geometries.add(node.geometry);
      if (node.material)
        for (const m of Array.isArray(node.material)
          ? node.material
          : [node.material])
          materials.add(m);
    });
    if (scene.background instanceof T.Texture) textures.add(scene.background);
    for (const m of materials) {
      for (const v of Object.values(m))
        if (v instanceof T.Texture) textures.add(v);
      if (m instanceof T.ShaderMaterial)
        for (const u of Object.values(m.uniforms))
          if (u.value instanceof T.Texture) textures.add(u.value);
      m.dispose();
    }
    for (const g of geometries) g.dispose();
    for (const t of textures) t.dispose();
    scene.clear();
    frames.length = 0;
  };
  return {
    scene,
    camera,
    stage,
    hero,
    sky: style,
    particles,
    rand: seeded(),
    frames,
    dispose,
    resize,
  };
}
export function mesh<G extends T.BufferGeometry, M extends T.Material>(
  p: T.Object3D,
  g: G,
  m: M,
  x = 0,
  y = 0,
  z = 0,
) {
  const obj = new T.Mesh(g, m);
  obj.position.set(x, y, z);
  p.add(obj);
  return obj;
}
export function basic(color: T.ColorRepresentation, opacity = 1) {
  return new T.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
    side: T.DoubleSide,
  });
}
export function solid(
  color: T.ColorRepresentation,
  metalness = 0.1,
  roughness = 0.65,
) {
  return new T.MeshStandardMaterial({ color, metalness, roughness });
}
export function light(
  w: World,
  key = '#fff2d0',
  ambient = '#98dfff',
  strength = 2.4,
) {
  const l = new T.DirectionalLight(key, strength);
  l.position.set(-5, 8, 5);
  const edge = new T.DirectionalLight(ambient, 1.8);
  edge.position.set(4, -3, -6);
  w.scene.add(new T.HemisphereLight(ambient, '#827aa9', 1.05), l, edge);
}
export function glow(
  p: T.Object3D,
  color: string,
  x: number,
  y: number,
  z: number,
  size: number,
  alpha: number,
  wide = 1,
  additive = true,
) {
  const map = texture(128, 128, (ctx) => halo(ctx, 64, 64, 64, '#ffffff'));
  const mat = new T.SpriteMaterial({
    map,
    color,
    transparent: true,
    opacity: alpha,
    depthWrite: false,
    blending: additive ? T.AdditiveBlending : T.NormalBlending,
  });
  const s = new T.Sprite(mat);
  s.scale.set(size * wide, size, 1);
  s.position.set(x, y, z);
  p.add(s);
  return s;
}
export function strokes(
  p: T.Object3D,
  positions: number[],
  color: string,
  alpha: number,
  segments = false,
) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  const mat = new T.LineBasicMaterial({
    color,
    transparent: alpha < 1,
    opacity: alpha,
    depthWrite: false,
  });
  const item = segments
    ? new T.LineSegments(geometry, mat)
    : new T.Line(geometry, mat);
  p.add(item);
  return item;
}
export function stars(
  w: World,
  amount = 1000,
  dust = false,
  color = '#b8deff',
) {
  const count = Math.ceil(amount * w.particles);
  if (!count) return;
  const r = w.rand,
    pos = [],
    colors = [],
    values = [];
  for (let i = 0; i < count; i++) {
    pos.push((r() - 0.7) * 55, (r() - 0.64) * 27, -r() * 17 - 3);
    const c = new T.Color(color).lerp(
      new T.Color(r() > 0.23 ? '#ffffff' : '#ffcca9'),
      r(),
    );
    colors.push(c.r, c.g, c.b);
    values.push(r());
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('seed', new T.Float32BufferAttribute(values, 1));
  const mat = new T.ShaderMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    uniforms: { time: { value: 0 }, drift: { value: dust ? 1 : 0 } },
    vertexShader: `
 attribute vec3 color;attribute float seed;
 uniform float time;uniform float drift;varying vec3 c;
 void main(){
 vec3 p=position;
 if(drift>0.){p.x+=sin(seed*5.+time*.3)*.65;p.y=mod(p.y+time*(.09+.24*seed)+16.,27.)-16.;p.z+=8.;}
 vec4 loc=modelViewMatrix*vec4(p,1.);
 gl_Position=projectionMatrix*loc;
 gl_PointSize=clamp((1.+pow(seed,6.)*5.+drift*3.)*22./(-loc.z),1.,12.);
 c=color*(.45+.24*sin(seed*789.+time*.97)+.35*seed);
 }`,
    fragmentShader: `
 varying vec3 c;void main(){
 vec2 p=gl_PointCoord-.5;
 float a=exp(-20.*dot(p,p));
 gl_FragColor=vec4(c,a);
 }`,
  });
  const cloud = new T.Points(geometry, mat);
  w.stage.add(cloud);
  w.frames.push((t, x, y) => {
    mat.uniforms.time.value = t;
    cloud.rotation.z = Math.sin(t * 0.027) * 0.025;
    cloud.position.x = x * 0.17;
    cloud.position.y = y * 0.08;
  });
}
export const vertex = `
 varying vec2 tc;
 varying vec3 pos;
 varying vec3 n;
 varying vec3 eye;
 void main(){
 tc=uv;pos=position;
 vec4 localPos=vec4(position,1.);
 vec3 localNormal=normal;
 #ifdef USE_INSTANCING
   localPos=instanceMatrix*localPos;
   localNormal=normalize(mat3(instanceMatrix)*localNormal);
 #endif
 n=normalMatrix*localNormal;
 vec4 v=modelViewMatrix*localPos;
 eye=normalize(-v.xyz);
 gl_Position=projectionMatrix*v;
 }`;
export const noise = `
 float hash(vec2 p){
 vec3 p3=fract(vec3(p.xyx)*.1031);
 p3+=dot(p3,p3.yzx+33.33);
 return fract((p3.x+p3.y)*p3.z);
 }
 float noise(vec2 p){
 vec2 i=floor(p);vec2 u=fract(p);u=u*u*(3.-2.*u);
 return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),u.x),u.y);
 }
 float fbm(vec2 p){
 float s=0.;float a=.53;
 for(int i=0;i<5;i++){s+=a*noise(p);p=mat2(1.54,1.23,-1.23,1.54)*p+29.4;a*=.52;}
 return s;
 }`;
export function shader(
  w: World,
  fragment: string,
  options: T.ShaderMaterialParameters = {},
) {
  const material = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: `varying vec2 tc; varying vec3 pos;varying vec3 n; varying vec3 eye;uniform float time;
 ${noise}
 ${fragment}`,
    ...options,
    uniforms: { ...options.uniforms, time: { value: 0 } },
  });
  w.frames.push((t) => {
    material.uniforms.time.value = t;
  });
  return material;
}
export function group(p: T.Object3D, x = 0, y = 0, z = 0) {
  const g = new T.Group();
  g.position.set(x, y, z);
  p.add(g);
  return g;
}
