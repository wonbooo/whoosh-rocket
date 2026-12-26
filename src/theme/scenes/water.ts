import * as T from 'three';
import {
  basic,
  group,
  glow,
  halo,
  mesh,
  sky,
  stars,
  shader,
  strokes,
  texture,
  tau,
  type World,
} from './shared';
import { lake } from './landscape';
function bell(
  w: World,
  x: number,
  y: number,
  z: number,
  scale: number,
  color: string,
  phase: number,
) {
  const jelly = group(w.hero, x, y, z);
  jelly.scale.setScalar(scale);
  const tint = new T.Color(color).convertLinearToSRGB();
  const dome = new T.SphereGeometry(1.05, 72, 38, 0, tau, 0, Math.PI * 0.54);
  const pos = dome.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = Math.atan2(pos.getX(i), pos.getZ(i)),
      h = pos.getY(i);
    pos.setY(
      i,
      h * 0.8 + 0.065 * Math.sin(12 * t) * Math.pow(Math.max(0, 1 - h), 3),
    );
  }
  dome.computeVertexNormals();
  const material = shader(
    w,
    `
 uniform vec3 tint;
 void main(){
 float rim=pow(1.-abs(dot(normalize(n),eye)),2.);
 float rib=pow(abs(cos(tc.x*37.699+sin(tc.y*4.)*.4)),17.);
 float spots=smoothstep(.945,.98,noise(tc*vec2(210.,80.)));
 float edge=exp(-tc.y*18.);
 float pulse=.45+.55*sin(tc.y*14.-time*1.3);
 float light=clamp(.15+.62*rim+rib*.45+edge*.85+spots*.6+.16*pulse,0.,1.);
 vec3 c=mix(tint,vec3(.98,.9,1.),pow(light,2.));
 gl_FragColor=vec4(c,light*.81);
 }`,
    {
      uniforms: { tint: { value: tint } },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
    },
  );
  const cap = mesh(jelly, dome, material);
  const core = glow(jelly, color, 0, 0.22, 0, 2.65, 0.5);
  const veil = mesh(
    jelly,
    new T.TorusGeometry(0.84, 0.034, 8, 70),
    basic(color, 0.66),
  );
  veil.rotation.x = 1.25;
  const arms = 23,
    steps = 35,
    points: number[] = [],
    defs: { a: number; l: number; r: number }[] = [];
  for (let i = 0; i < arms; i++) {
    const a = (tau * i) / arms,
      l = 1.52 + 1.26 * w.rand(),
      r = i % 3 === 0 ? 0.34 : 0.72;
    defs.push({ a, l, r });
    for (let j = 0; j < steps; j++) points.push(0, 0, 0, 0, 0, 0);
  }
  const trail = strokes(jelly, points, color, 0.7, true);
  trail.material.blending = T.AdditiveBlending;
  trail.frustumCulled = false;
  const attr = trail.geometry.getAttribute('position');
  const ribbons = new T.BufferGeometry(),
    bands = new Float32Array(5 * steps * 6 * 3);
  ribbons.setAttribute('position', new T.BufferAttribute(bands, 3));
  const ribbon = mesh(jelly, ribbons, basic(color, 0.23));
  ribbon.material.blending = T.AdditiveBlending;
  ribbon.frustumCulled = false;
  const vec = new T.Vector3();
  w.frames.push((time) => {
    const t = time + phase,
      pulse = Math.sin(t * 1.76),
      breath = 0.96 + 0.075 * pulse;
    jelly.position.x = x + 0.18 * Math.cos(t * 0.34);
    jelly.position.y =
      y + 0.134 * Math.cos(t * 1.76) + 0.13 * Math.sin(t * 0.42);
    jelly.rotation.z = 0.33 + 0.16 * Math.sin(t * 0.31 + phase);
    jelly.rotation.x = 0.3 + 0.073 * Math.sin(t * 0.56);
    cap.scale.set(breath, 1.01 - 0.085 * pulse, breath);
    veil.scale.setScalar(breath);
    core.material.opacity = 0.34 + 0.13 * pulse;
    let k = 0;
    for (let i = 0; i < arms; i++) {
      const { a, l, r } = defs[i];
      for (let j = 0; j <= steps; j++) {
        const u = j / steps;
        const radius =
          r * (1 - 0.4 * u) * breath + 0.048 * Math.sin(19 * u - t + i);
        const xx =
          Math.cos(a) * radius +
          u * (0.38 * Math.sin(u * 6 - t * 1.12 + i * 0.21) - 0.55 * u) +
          0.1 * Math.sin(u * 14 - t * 1.5 + i);
        const yy = 0.06 - l * u + 0.1 * u * Math.sin(t * 1.2 + i);
        const zz = Math.sin(a) * radius + 0.22 * u * Math.sin(t * 0.84 + u * 7);
        if (j) {
          attr.setXYZ(k++, vec.x, vec.y, vec.z);
          attr.setXYZ(k++, xx, yy, zz);
          if (i < 5) {
            const gap = 0.045 * (1.3 - u);
            const offset = (i * steps + j - 1) * 18;
            bands.set(
              [
                vec.x - gap,
                vec.y,
                vec.z,
                xx - gap,
                yy,
                zz,
                xx + gap,
                yy,
                zz,
                vec.x - gap,
                vec.y,
                vec.z,
                xx + gap,
                yy,
                zz,
                vec.x + gap,
                vec.y,
                vec.z,
              ],
              offset,
            );
          }
        }
        vec.set(xx, yy, zz);
      }
    }
    attr.needsUpdate = true;
    ribbons.getAttribute('position').needsUpdate = true;
  });
}
export function ocean(w: World) {
  sky(w, ['#085186', '#052950', '#020f28', '#010c21'], (c, a) => {
    halo(c, a * 0.86, 50, 520, '#15899f', 0.45);
    for (let i = 0; i < 52; i++) {
      const x = w.rand() * a;
      c.fillStyle = 'rgba(141,227,255,.014)';
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + 24 + w.rand() * 40, 0);
      c.lineTo(x - 220, 790);
      c.fill();
    }
  });
  stars(w, 710, true, '#b4ffff');
  bell(w, 0.42, 0.53, 0, 1.05, '#49dbff', 0);
  bell(w, -2.51, -0.55, -2, 0.55, '#bf85ff', 3);
  bell(w, 2.56, -0.96, -1, 0.49, '#75ffd7', 6);
  bell(w, -1.56, 1.34, -5, 0.27, '#77b5ff', 1.6);
}
function windows(seed: () => number, tint: string) {
  const map = texture(128, 512, (c, a, b) => {
    c.fillStyle = '#111437';
    c.fillRect(0, 0, a, b);
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 38; j++) {
        c.fillStyle = seed() > 0.84 ? '#ffce77' : tint;
        c.globalAlpha =
          seed() > 0.74 ? 0.47 + seed() * 0.53 : 0.025 + seed() * 0.075;
        c.fillRect(i * 16 + 3, j * 13.5, 10, 6);
      }
    c.globalAlpha = 0.96;
    c.fillStyle = tint;
    c.fillRect(0, 0, 3, b);
    c.fillRect(0, 0, a, 3);
  });
  return new T.MeshBasicMaterial({ map });
}
export function port(w: World) {
  const r = w.rand;
  sky(w, ['#211243', '#8c4480', '#43255c', '#1c1533'], (c, a, b) => {
    halo(c, 0.73 * a, 0.224 * b, 450, '#ee639f', 0.76);
    halo(c, 0.4 * a, 0.32 * b, 300, '#4349ef', 0.62);
  });
  stars(w, 410);
  glow(w.hero, '#ff9399', 1.63, 1.28, -5.8, 5, 0.48);
  const disk = shader(
    w,
    `
 void main(){float u=tc.y;
 if(u<.53&&fract(u*18.)<.16+.3*(1.-u))discard;
 gl_FragColor=vec4(mix(vec3(1.,.37,.56),vec3(1.,.84,.56),u),1.);
 }`,
  );
  mesh(w.hero, new T.CircleGeometry(1.26, 92), disk, 1.67, 1.31, -5.55);
  const shade = ['#7ba8fc', '#b789fc', '#ff70ba', '#78ffff'].map((color) =>
    windows(r, color),
  );
  const geometry = new T.BoxGeometry(1, 1, 1),
    obj = new T.Object3D();
  for (let i = 0; i < 4; i++) {
    const boxes = new T.InstancedMesh(geometry, shade[i], 40);
    for (let j = 0; j < 40; j++) {
      const x = r() * 26 - 18,
        depth = -r() * 4 - 0.53,
        h =
          (0.32 + r() * 2.13) *
          (0.44 + 0.56 * Math.min(1, Math.abs(x - 1.34) * 0.65));
      obj.position.set(x, h / 2 - 1.45, depth);
      obj.rotation.y = 0.22 + r() * 0.49;
      obj.scale.set(0.21 + r() * 0.65, h, 0.36);
      obj.updateMatrix();
      boxes.setMatrixAt(j, obj.matrix);
    }
    w.stage.add(boxes);
  }
  for (const [x, height] of [
    [-0.48, 2.92],
    [-1.95, 2.1],
    [3.3, 2.45],
    [-4.4, 2.56],
  ]) {
    const tower = group(w.hero, x, -1.03, -0.52);
    tower.rotation.y = 0.48;
    mesh(tower, geometry, shade[1], 0, height * 0.46, 0).scale.set(
      0.58,
      height * 0.94,
      0.52,
    );
    mesh(tower, geometry, shade[3], 0, height * 0.915, 0).scale.set(
      0.42,
      height * 0.17,
      0.43,
    );
    mesh(
      tower,
      new T.CylinderGeometry(0.008, 0.019, 0.56),
      basic('#ff91ad'),
      0,
      height + 0.24,
      0,
    );
    glow(tower, '#ff369d', 0, height + 0.51, 0.02, 0.27, 0.8);
  }
  for (let i = 0; i < 3; i++) {
    const y = -0.99 + i * 0.057;
    strokes(
      w.stage,
      [-18, y, 0.2, 8, y, 0.2],
      i === 2 ? '#9d82ff' : '#ff6fbc',
      0.74,
    );
  }
  for (let i = 0; i < 17; i++) {
    const strip = mesh(
      w.stage,
      new T.BoxGeometry(0.14 + r() * 0.47, 0.015, 0.012),
      basic(i % 2 ? '#c3ffff' : '#ffba95'),
      0,
      i % 2 ? -0.93 : -0.983,
      0.31,
    );
    w.frames.push((t) => {
      strip.position.x =
        (i % 2 ? 1 : -1) * (((t * (1 + i * 0.032) + i * 7.7) % 24) - 12);
    });
  }
  lake(w, 'port');
}
export function rain(w: World) {
  const r = w.rand;
  const map = texture(1536, 960, (c, a, b) => {
    c.fillStyle = '#0e2039';
    c.fillRect(0, 0, a, b);
    c.globalCompositeOperation = 'screen';
    halo(c, 0.72 * a, 0.3 * b, 435, '#20557a', 0.56);
    for (let i = 0; i < 385; i++) {
      const x = r() * a,
        y = b * (0.19 + r() * 0.66),
        size = 6 + Math.pow(r(), 3) * 38;
      const color = ['#ff9132', '#e96139', '#3e88d1', '#fedaad', '#57c6d6'][
        i % 5
      ];
      const g = c.createRadialGradient(x, y, 0, x, y, size);
      g.addColorStop(0, color + '6c');
      g.addColorStop(0.72, color + '80');
      g.addColorStop(1, color + '00');
      c.globalAlpha = 0.23 + 0.68 * r();
      c.fillStyle = g;
      c.fillRect(x - size, y - size, size * 2, size * 2);
      if (i % 5 === 0) halo(c, x, y, size * 2.5, color, 0.16);
    }
  });
  const m = shader(
    w,
    `
 uniform sampler2D city;uniform vec2 drift;
 vec3 drop(vec2 p,float t,float cells,float speed){
 vec2 st=p*vec2(cells,cells*.5);
 float k=hash(vec2(floor(st.x),9.6));
 st.y+=t*speed*(.12+k*.37)+k*7.;
 vec2 id=floor(st);
 float r=hash(id);
 vec2 v=fract(st)-.5;
 v.x-=.17*sin(r*81.+v.y*1.3+.16*sin(t));
 v.y*=1.45;v.y-=.2*sin(t*.81+r*108.);
 float dist=length(v)/(.06+.16*r);
 float h=1.-smoothstep(.65,1.,dist);
 float tail=(1.-smoothstep(0.,.044,abs(v.x)))*smoothstep(.07,.21,v.y)*(1.-smoothstep(.24,.6,v.y))*.37;
 return vec3(v*h,h+tail);
 }
 void main(){
 vec2 uv=tc;
 vec2 p=vec2(pos.x,pos.y)*.13;
 vec3 d=drop(p,time,12.,.83)+drop(p+vec2(2.),time,27.,.61)+drop(p*1.2,time,58.,.09);
 vec3 c=texture2D(city,uv+drift*.016-d.xy*.4).rgb;
 c=pow(c,vec3(.51));
 float shine=pow(clamp(d.z,0.,1.),3.);
 c*=1.+d.y*2.;
 c+=vec3(.6,.8,1.)*(smoothstep(.076,.16,d.y)*.61+.053*shine);
 gl_FragColor=vec4(c,1.);
 }`,
    { uniforms: { city: { value: map }, drift: { value: new T.Vector2() } } },
  );
  mesh(w.hero, new T.PlaneGeometry(32, 17), m, -3.5, -3.1, -0.6);
  w.frames.push((_, x, y) => {
    m.uniforms.drift.value.set(x, y);
  });
}
