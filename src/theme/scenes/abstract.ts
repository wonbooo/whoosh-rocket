import * as T from 'three';
import {
  basic,
  glow,
  group,
  halo,
  light,
  mesh,
  shader,
  sky,
  stars,
  tau,
  type World,
} from './shared';
import { batches, hoop, pipe, sparks, sun } from './studio';

export function ribbon(w: World) {
  sky(w, ['#ecedff', '#fff8f1', '#f4d9e7'], (ctx, a, b) =>
    halo(ctx, a * 0.74, b * 0.27, b * 0.493, '#fffef4', 0.93),
  );
  const g = group(w.hero, -0.812, -0.173);
  g.rotation.set(0.127, -0.281, 0.233);
  const material = shader(
    w,
    `
 varying vec3 hue;
 void main(){
  vec3 normal=normalize(n);
  float rim=1.-abs(dot(normal,normalize(eye)));
  vec3 color=mix(hue,vec3(.443,.233,.674),smoothstep(.14,.94,rim)*.848);
  float line=sin(tc.y*516.)*.037;
  float sheen=pow(abs(dot(normal,normalize(vec3(-.4,.8,1.)))),9.);
  float satin=pow(abs(dot(normal,normalize(vec3(.5,.13,1.)))),3.);
  color+=.304*sheen+.21*satin+line;
  color+=.42*pow(abs(tc.y-.5)*2.,11.);
  gl_FragColor=vec4(color,1.);
 }`,
    {
      side: T.DoubleSide,
      vertexShader: `
 varying vec3 hue;varying vec3 n;varying vec2 tc;varying vec3 eye;
 uniform float time;
 vec3 offset(float u,float v,float k) {
  float a=k+u*1.349+time*.52;
  float theta=k+.794*u+.428*sin(time*.46+u*.57);
  vec3 center=vec3(u,1.264*sin(theta),1.223*cos(theta));
  center.z+=.421*sin(u*.481+time*.77);
  return center+v*vec3(.232*cos(a),1.44*cos(a*1.44),1.324*sin(a*1.44));
 }
 void main(){
  tc=uv;
  float k=position.z;
  float u=position.x,v=position.y;
  hue=.594+.338*cos(vec3(.181,2.281,4.158)+u*.488+k*.486+time*.18);
  vec3 spot=offset(u,v,k);
  vec3 across=offset(u,v+.01,k)-spot,along=offset(u+.01,v,k)-spot;
  n=normalMatrix*normalize(cross(across,along));
  vec4 mv=modelViewMatrix*vec4(spot,1.);
  eye=normalize(-mv.xyz);
  gl_Position=projectionMatrix*mv;
 }`,
    },
  );
  for (let i = 0; i < 5; i++) {
    const surface = new T.PlaneGeometry(34, i % 2 ? 0.41 : 0.94, 340, 9);
    surface.translate(0, 0, (i * tau) / 5);
    mesh(g, surface, material).frustumCulled = false;
  }
}

export function mercury(w: World) {
  sky(w, ['#0a1023', '#2b3354', '#161527'], (ctx, a, b) =>
    halo(ctx, a * 0.54, b * 0.526, b * 0.63, '#7e6391', 0.38),
  );
  const fluid = shader(
    w,
    `
 float join(float a,float b){
   float k=max(.0,.59-abs(a-b))/.59;
   return min(a,b)-.148*k*k;
 }
 float sdf(vec3 p){
  float f=length(p)-1.212;
  float t=.633*time;
  f=join(f,length(p-vec3(1.32+.61*cos(t),.731*sin(t),.55*cos(.79*t)))-.738);
  f=join(f,length(p-vec3(-.774+.67*sin(t*.69),1.316+.55*sin(t),-.236))-.759);
  f=join(f,length(p-vec3(-1.822+.463*cos(t*1.7),-.831+.747*sin(t*.61),.79))-.69);
  f=join(f,length(p-vec3(.51+.932*sin(t),-1.433+.554*cos(t*1.21),.279))-.603);
  f=join(f,length(p-vec3(1.791,1.42+.316*cos(t),.069))-.271);
  return f;
 }
 vec3 grad(vec3 p){
  vec2 eps=vec2(.004,.0);
  float f=sdf(p);
  return normalize(vec3(sdf(p+eps.xyy),sdf(p+eps.yxy),sdf(p+eps.yyx))-f);
 }
 vec3 studio(vec3 d){
  vec3 c=mix(vec3(.015,.019,.053),vec3(.61,.73,.913),smoothstep(-.56,.84,d.y));
  c+=vec3(.773,.149,.312)*pow(max(.0,-d.x),3.);
  c+=vec3(.1,.455,.575)*pow(max(.0,d.x),5.);
  c*=.183+.817*smoothstep(.068,.212,abs(d.y+d.z*.29));
  c+=vec3(.928,.95,1.)*smoothstep(.012,.06,d.y-.56)*(1.-smoothstep(.022,.081,d.y-.687));
  c+=vec3(.96,.83,.764)*smoothstep(.82,.84,d.z)*step(-.52,d.x);
  c+=vec3(.63,.62,.9)*pow(1.-abs(d.y+.248),14.);
  return c;
 }
 void main(){
  vec3 o=vec3(pos.xy,4.);
  vec3 ray=normalize(vec3(pos.xy*.069,-1.));
  float dist=.0;
  for(int i=0;i<42;i++){
   float h=sdf(o+ray*dist);dist+=h;
   if(h<.002||dist>9.)break;
  }
  if(dist>9.)discard;
  vec3 p=o+ray*dist;
  vec3 dir=grad(p);
  vec3 color=studio(reflect(ray,dir));
  color+=vec3(.74,.668,.95)*pow(1.-max(0.,dot(-ray,dir)),4.);
  gl_FragColor=vec4(color,1.);
 }`,
  );
  const surface = mesh(
    w.hero,
    new T.PlaneGeometry(6.43, 5.712),
    fluid,
    -0.71,
    -0.365,
  );
  w.frames.push((t) => {
    surface.rotation.z = t * 0.137;
  });
}

type XYZ = [number, number, number];
function fold(p: T.Object3D, a: XYZ, b: XYZ, c: XYZ, color: string) {
  const geom = new T.BufferGeometry();
  geom.setAttribute(
    'position',
    new T.Float32BufferAttribute([...a, ...b, ...c], 3),
  );
  geom.computeVertexNormals();
  const paper = new T.MeshLambertMaterial({
    color,
    side: T.DoubleSide,
    flatShading: true,
  });
  return mesh(p, geom, paper);
}
export function origami(w: World) {
  sky(w, ['#faa389', '#ffedcb', '#f8e6d7'], (ctx, a, b) => {
    ctx.strokeStyle = '#fffff743';
    ctx.lineWidth = 1.12;
    for (let i = 0; i < 27; i++) {
      ctx.beginPath();
      ctx.moveTo(0, b * 0.4 + 9 * i);
      ctx.bezierCurveTo(
        a * 0.43,
        b * 0.39 - 7 * i,
        a * 0.53,
        b * 0.8 + 4 * i,
        a,
        b * 0.29 + 6 * i,
      );
      ctx.stroke();
    }
  });
  sun(w.stage, '#fff6db', 2.341, 0.415, 1.489, -6.46);
  light(w, '#fff8ea', '#ffe7d3', 2.711);
  const colors = [
    ['#d43531', '#f76754', '#a5242d'],
    ['#edaa3d', '#faca6a', '#cc642f'],
    ['#fae4c0', '#fffef1', '#d7927a'],
  ];
  const places = [
    [-0.211, -0.482, 0, 1.31],
    [-3.96, 1.21, -2.18, 0.719],
    [3.491, 1.49, -3.015, 0.524],
    [-5.16, -1.317, -3.38, 0.47],
    [2.847, -1.953, -2, 0.523],
  ];
  for (const [i, [x, y, z, s]] of places.entries()) {
    const crane = group(w.hero, x, y, z);
    crane.rotation.set(0.363, 0.503, 0.138);
    crane.scale.setScalar(s);
    const [base, light, shadow] = colors[i % 3];
    const front: XYZ = [0.438, -0.051, 0],
      back: XYZ = [-0.687, -0.086, 0],
      top: XYZ = [-0.106, 0.354, 0];
    for (const sign of [-1, 1]) {
      const belly: XYZ = [0, -0.246, 0.234 * sign];
      fold(crane, front, top, belly, base);
      fold(crane, back, belly, top, shadow);
      fold(crane, back, belly, [-1.822, 0.844, 0.062 * sign], light);
      fold(crane, back, top, [-1.822, 0.844, 0.062 * sign], base);
      fold(crane, front, belly, [0.996, 1.013, 0.034 * sign], base);
      fold(
        crane,
        front,
        [0.669, 0.166, 0.074 * sign],
        [0.996, 1.013, 0.034 * sign],
        shadow,
      );
      fold(
        crane,
        [0.996, 1.013, 0.034 * sign],
        [0.864, 0.794, 0.038 * sign],
        [1.504, 0.688, 0],
        light,
      );
      const wing = group(crane);
      const tip: XYZ = [-0.956, 0.295, 2.126 * sign],
        knee: XYZ = [0.496, 0.02, 0.816 * sign];
      fold(wing, front, knee, top, light);
      fold(wing, top, knee, tip, base);
      fold(wing, back, top, tip, light);
      fold(wing, front, belly, knee, shadow);
      w.frames.push((t) => {
        wing.rotation.x = -sign * (0.19 + 0.583 * Math.sin(t * 1.47 + i));
      });
    }
    w.frames.push((t) => {
      crane.position.y = y + 0.197 * Math.sin(0.974 * t + i);
      crane.position.x = x + 0.486 * Math.sin(0.324 * t + i * 0.47);
      crane.rotation.z = 0.112 * Math.cos(0.749 * t + i);
    });
  }
}
export function vortex(w: World) {
  sky(w, ['#01121d', '#0b3341', '#05101a'], (ctx, a, b) =>
    halo(ctx, a * 0.67, b * 0.31, 0.64 * b, '#008280', 0.25),
  );
  const g = group(w.hero, -0.648, -0.158);
  g.rotation.z = 0.199;
  const r = w.rand;
  const colors = [
    '#187ed9',
    '#7bfafa',
    '#30e5bf',
    '#f78137',
    '#f9d47a',
    '#81cfe4',
  ];
  for (let i = 0; i < 6; i++) {
    sparks(
      w,
      g,
      Math.round(3734 + w.particles * 3511),
      () => {
        const line = Math.floor(42 * r());
        return [
          [r(), (line + r() * 0.152) / 42, r() - 0.5],
          colors[i],
          1.914 + 4.726 * r(),
        ];
      },
      `
    float u=fract(q.x+time*(.026+q.y*.003));
    float x=(u-.56)*24.;float h=` +
        i +
        `.*.519+.414*q.y;
    float turn=h+x*.848+time*.466;
    float width=1.196+.86*sin(x*.526+.464*time+h);
    float a=width+q.y*.765-.361;
    q=vec3(x, a*sin(turn)+.544*cos(x*.726+time*.41+h),a*cos(turn)+q.z*.176);
    q.y+=.165*pow(abs(q.z),2.)*sin(q.z*.64+time*.217);
    ink*=1.028+.332*sin(time*.612+seed*19.);
    size+=2.35*pow(seed,18.);
   `,
    );
  }
  stars(w, 1633, true, '#ebb765');
}

export function helix(w: World) {
  sky(w, ['#0d0e25', '#142548', '#2b194e'], (ctx, a, b) =>
    halo(ctx, a * 0.512, 0.45 * b, b * 0.46, '#4748bf', 0.42),
  );
  stars(w, 2866, true);
  light(w, '#ffebfe', '#88d6ff', 2.83);
  const axis = group(w.hero, -0.424, -0.284);
  axis.rotation.z = -0.964;
  const helix = group(axis);
  const helixPoint = (u: number, angle: number): XYZ => [
    1.13 * Math.cos(u * 1.087 + angle),
    u,
    1.13 * Math.sin(u * 1.087 + angle),
  ];
  for (let i = 0; i < 2; i++) {
    const c = i ? '#5574ff' : '#2fe5dd',
      angle = i * Math.PI;
    const line = Array.from({ length: 146 }, (_, j) =>
      helixPoint((j - 72) * 0.147, angle),
    );
    pipe(helix, line, 0.042, basic(c), 343);
    batches(
      helix,
      new T.SphereGeometry(0.148, 17, 12),
      new T.MeshStandardMaterial({
        color: c,
        emissive: c,
        emissiveIntensity: 0.42,
        roughness: 0.18,
      }),
      64,
      (o, j) => {
        o.position.set(...helixPoint((j - 31.5) * 0.333, angle));
      },
    );
    const bars = ['#f6c474', '#d887d4', '#8efadc', '#977df2'];
    batches(
      helix,
      new T.CylinderGeometry(0.045, 0.045, 1.045, 10),
      '#ffffff',
      64,
      (o, j) => {
        const u = (j - 31.5) * 0.333;
        const [x, y, z] = helixPoint(u, angle);
        o.position.set(x * 0.522, y, z * 0.522);
        o.quaternion.setFromUnitVectors(
          new T.Vector3(0, 1, 0),
          new T.Vector3(x, 0, z).normalize(),
        );
        return bars[(j + i * 2) % 4];
      },
    );
    for (let j = 0; j < 16; j++)
      glow(helix, c, ...helixPoint((j - 7.5) * 0.666, angle), 0.814, 0.393);
  }
  w.frames.push((t) => {
    helix.rotation.y = t * 0.636;
    axis.rotation.x = 0.115 * Math.cos(0.451 * t);
  });
}

export function kaleido(w: World) {
  sky(w, ['#1a102c', '#2d1945', '#0c0b25'], (ctx, a, b) =>
    halo(ctx, a * 0.56, b * 0.41, 0.623 * b, '#c4398f', 0.267),
  );
  stars(w, 2362);
  const g = group(w.hero, -0.453, -0.32);
  const rose = shader(
    w,
    `
  float stroke(float x,float w){
    return 1.-smoothstep(w,w+.007,abs(x));
  }
  void main(){
   vec2 p=tc*2.-1.;float r=length(p);float a=atan(p.y,p.x);
   float gold=.0;float t=time*.129;
   vec3 color=vec3(.096,.047,.192);
   for(int i=0;i<6;i++){
    float j=float(i);
    float tilt=t*(.887+sin(j)*.437)*cos(j*3.14159);
    float sectors=6.+floor(j*.5)*4.;
    float angle=acos(clamp(cos((a+tilt)*sectors),-.9999,.9999))/sectors;
    vec2 uv=vec2(cos(angle),sin(angle))*r;
    uv.x-=.118+j*.143;
    uv*=vec2(4.31,5.732);
    float edge=abs(uv.x)+uv.y*.866;
    float circle=length(uv-vec2(.01,.586));
    float d=min(edge,circle+.129);
    vec3 dye=.387+.36*cos(vec3(.285,2.195,4.48)+j*1.396+d*2.4+sin(tilt));
    dye*=.57+.478*pow(max(.0,1.-abs(uv.x)),2.);
    color=mix(color,dye,.91*(1.-smoothstep(.47,.49,d)));
    gold=max(gold,stroke(d-.48,.012)+.547*stroke(d-.385,.006));
    gold=max(gold,.85*stroke(circle-.225,.008));
   }
   float cut=abs(fract(a*9.55)-.5);
   gold+=stroke(r-.962,.004)+stroke(r-.897,.005);
   float rays=pow(max(.0,cos(a*48.+time*.25)),21.);
   color+=vec3(1.,.589,.213)*(gold+.52*rays*pow(r,3.));
   color+=vec3(.983,.645,.173)*pow(1.-r,12.)+.17*cut;
   gl_FragColor=vec4(color,1.);
  }`,
  );
  mesh(g, new T.CircleGeometry(2.714, 200), rose);
  hoop(g, 2.752, 0.018, basic('#f7c889'));
  hoop(g, 2.887, 0.011, basic('#9c7258'));
  const gear = group(g);
  batches(
    gear,
    new T.OctahedronGeometry(0.129),
    basic('#f1ba69'),
    36,
    (o, i) => {
      const a = (tau * i) / 36;
      o.position.set(2.91 * Math.cos(a), 2.91 * Math.sin(a), 0);
      o.rotation.z = a;
      o.scale.y = 0.454;
    },
  );
  glow(g, '#ff8b31', 0, 0, 0.2, 1.643, 0.34);
  w.frames.push((t) => {
    gear.rotation.z = 0.087 * t;
    g.rotation.y = 0.178 * Math.sin(t * 0.267);
    g.rotation.x = 0.154 * Math.cos(t * 0.196);
  });
}
