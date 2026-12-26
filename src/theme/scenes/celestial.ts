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
  solid,
  stars,
  tau,
  texture,
  type World,
} from './shared';
import { ball, batches, box, drum, hoop, pipe, sparks } from './studio';

export function galaxy(w: World) {
  sky(w, ['#080821', '#040618', '#100926'], (ctx, a, b) => {
    halo(ctx, 0.53 * a, 0.49 * b, b * 0.65, '#3c206d', 0.45);
    halo(ctx, 0.22 * a, 0.43 * b, b * 0.6, '#163868', 0.26);
  });
  const g = group(w.hero, -0.48, -0.34, 0);
  g.rotation.set(0.97, -0.47, 0.5);
  const disc = group(g);
  const r = w.rand;
  const drawStar = (i: number): [[number, number, number], string, number] => {
    const radius = 4.55 * Math.pow(r(), 1.46);
    const stray = i % 7 === 0;
    const delta =
      (r() + r() + r() - 1.5) * (0.15 + radius * (stray ? 0.72 : 0.185));
    const angle =
      ((i % 4) * tau) / 4 +
      Math.log(radius + 0.35) * -3.4 +
      0.055 * Math.sin(radius * 8);
    const h =
      (r() + r() + r() - 1.5) *
      (0.08 + 0.37 / (radius + 0.62) + (stray ? 0.47 : 0));
    const color =
      radius < 0.72 + r() * 0.6
        ? '#ffbb65'
        : stray
          ? '#983f86'
          : r() < 0.45
            ? '#5579ef'
            : r() < 0.45
              ? '#ac79f2'
              : '#77ceff';
    return [
      [
        radius * Math.cos(angle) + delta,
        radius * Math.sin(angle) + delta * 0.48,
        h,
      ],
      color,
      (1.6 + 6.5 * Math.pow(r(), 7)) * (1.32 - radius * 0.11),
    ];
  };
  sparks(
    w,
    disc,
    Math.round(14500 + 17000 * w.particles),
    drawStar,
    `
  ink*=(.52+.17*sin(seed*799.+time*.72))*(1.-smoothstep(3.25,4.75,length(q.xy)));`,
  );
  const dust = group(disc);
  for (let i = 0; i < 4; i++) {
    const painter = texture(1024, 1024, (ctx, a) => {
      for (let j = 0; j < 65; j++) {
        const radius = (4.2 * (j + 0.01)) / 65,
          angle = -3.4 * Math.log(radius + 0.35) + (i * tau) / 4;
        halo(
          ctx,
          a * (0.5 + (radius * Math.cos(angle)) / 10),
          a * (0.5 - (radius * Math.sin(angle)) / 10),
          a * (0.042 + 0.017 * radius),
          radius < 1 ? '#ff9960' : i % 2 ? '#424dff' : '#bd5aff',
          0.25,
        );
      }
    });
    mesh(
      dust,
      new T.PlaneGeometry(10, 10),
      new T.MeshBasicMaterial({
        map: painter,
        side: T.DoubleSide,
        blending: T.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0.69,
      }),
    );
  }
  glow(disc, '#ff9653', 0, 0, 0, 2.8, 0.65);
  glow(disc, '#fff7bd', 0, 0, 0.05, 0.85, 1);
  glow(disc, '#ffffff', 0, 0, 0.05, 0.25, 1, 10);
  stars(w, 1750);
  w.frames.push((t) => {
    disc.rotation.z = t * 0.048;
    g.rotation.x = 1 + 0.085 * Math.sin(t * 0.12);
  });
}

export function eclipse(w: World) {
  sky(w, ['#120d18', '#24111b', '#080915']);
  stars(w, 1250);
  const g = group(w.hero, -0.45, -0.39, 0.1);
  const aura = shader(
    w,
    `
 void main(){
   vec2 p=pos.xy;
   float r=length(p);vec2 uv=p/max(.01,r);
   float alt=r-1.76;float a=atan(p.y,p.x);
   float strands=fbm(uv*vec2(25.,24.)+vec2(time*.26,alt*.7-time*.14));
   float band=fbm(uv*7.+.42*vec2(alt,time*.21));
   float flare=pow(max(.0,band+.38*strands),4.);
   float prom=fbm(uv*51.+vec2(alt*4.,alt*7.-time*.25))*flare;
   vec3 c=vec3(.95,.42,.09)*pow(max(.0,strands*.87+.15),2.)*exp(-max(0.,alt)*1.6)*1.65;
   c+=vec3(1.,.23,.055)*exp(-abs(alt)*10.)*prom*4.;
   c+=vec3(1.,.71,.32)*exp(-abs(alt)*28.)*1.4;
   c+=vec3(.97,.69,.36)*exp(-abs(alt-.018)*126.)*2.3;
   c+=vec3(.16,.068,.025)*exp(-abs(alt)*.8);
   gl_FragColor=vec4(c,1.-smoothstep(4.,5.5,r));
 }`,
    { transparent: true, blending: T.AdditiveBlending, depthWrite: false },
  );
  mesh(g, new T.PlaneGeometry(11, 11), aura);
  ball(
    g,
    1.758,
    shader(
      w,
      `void main(){
  float f=1.-max(0.,dot(normalize(n),eye));
  vec3 color=mix(vec3(.025,.023,.054),vec3(.115,.059,.071),f*f);
  gl_FragColor=vec4(color,1.);
 }`,
    ),
    0,
    0,
    0,
    120,
  );
  const diamond = group(g);
  glow(diamond, '#ff9743', 0, 0, 0.45, 2, 0.95);
  glow(diamond, '#ffe6b2', 0, 0, 0.46, 0.65, 1.3);
  glow(diamond, '#fffceb', 0, 0, 0.5, 0.11, 1.25, 16);
  glow(diamond, '#fffdf1', 0, 0, 0.5, 0.28, 1.85, 0.24);
  w.frames.push((t) => {
    const a = 2.32 + Math.sin(t * 0.11) * 0.78;
    diamond.position.set(1.774 * Math.cos(a), 1.774 * Math.sin(a), 0);
  });
}

export function comet(w: World) {
  const r = w.rand;
  sky(w, ['#050918', '#0c2043', '#0d0c2c'], (ctx, a, b) =>
    halo(ctx, a * 0.7, b * 0.29, b * 0.66, '#415c86', 0.28),
  );
  stars(w, 3200);
  light(w, '#c9ffff', '#83bcef', 3.8);
  const head = group(w.hero, -1.44, -1.09, 0);
  head.rotation.z = 0.39;
  const core = mesh(
    head,
    new T.DodecahedronGeometry(0.335, 1),
    solid('#85dbeb', 0.2, 0.25),
  );
  core.material.flatShading = true;
  core.scale.set(1.4, 1, 0.84);
  glow(head, '#67e3ff', 0, 0, 0, 2.2, 1);
  glow(head, '#c9ffff', -0.22, 0.08, 0.48, 0.68, 1.3);
  glow(head, '#e2ffff', 0.04, 0, 0.54, 0.28, 0.95, 5);
  for (let i = 0; i < 2; i++) {
    sparks(
      w,
      head,
      Math.round(3900 + 5800 * w.particles),
      () => {
        const d = Math.pow(r(), 1.8);
        return [
          [d, r() + r() + r() - 1.5, (r() - 0.5) * 1.8],
          i
            ? r() < 0.24
              ? '#ffe58e'
              : '#ff9150'
            : r() < 0.3
              ? '#496aff'
              : '#86ffff',
          r() * 5 + 1.9,
        ];
      },
      `float u=fract(q.x+time*(.085+.032*seed));float v=u*u;float width=.19+v*1.56;
   q=vec3(v*10.,q.y*width+` +
        (i ? '1.1' : '-.8') +
        `*v*v+v*` +
        (i ? '2.1' : '.1') +
        `+.06*sin(v*21.-time*1.3+seed),q.z*width);
   ink*=(1.-u)*.66;size+=6.*seed*seed*seed;`,
    );
  }
  for (let i = 0; i < 20; i++) {
    const d = r() * 6;
    glow(
      head,
      i % 2 ? '#489cfd' : '#f48c56',
      d,
      d * (i % 2 ? -0.04 : 0.27),
      -0.06,
      0.6 + 0.17 * d,
      0.125,
      2.2,
    );
  }
  const moon = ball(
    w.stage,
    1.17,
    shader(
      w,
      `void main(){
  float c=fbm(tc*34.);
  float light =max(.0,dot(normalize(n),normalize(vec3(.78,.45,-.65))));
  vec3 rgb=mix(vec3(.055,.09,.19),vec3(.84,.68,.67),light*c);
  rgb+=.14*pow(1.-max(.0,dot(n,eye)),3.);
  gl_FragColor=vec4(rgb,1.);
 }`,
    ),
    -5.42,
    2.06,
    -5,
  );
  w.frames.push((t) => {
    head.position.x = -1.48 - 0.45 * Math.sin(0.18 * t);
    head.position.y = -1.15 - 0.24 * Math.sin(0.18 * t);
    core.rotation.set(t * 0.25, t * 0.17, 0);
    moon.rotation.y = 0.025 * t;
  });
}

export function lunar(w: World) {
  const r = w.rand;
  sky(w, ['#030615', '#09163a', '#1f4062']);
  stars(w, 1600);
  light(w, '#fff5ea', '#a1bcff', 3);
  const earth = ball(
    w.stage,
    1.86,
    shader(
      w,
      `void main(){
   vec3 dir=normalize(n);
   vec2 p=tc*vec2(13.,6.)+vec2(time*.043,0);
   float land=smoothstep(.56,.61,fbm(p));
   vec3 rgb=mix(vec3(.04,.29,.76),vec3(.34,.63,.51),land);
   float cloud=smoothstep(.43,.68,fbm(p*2.+vec2(.069*time+sin(p.y*7.)*.21,p.x*.25)));
   rgb=mix(rgb,vec3(.92,.97,1.),cloud);
   rgb*=.15+1.05*smoothstep(-.3,.68,dot(dir,normalize(vec3(.86,.37,-.12))));
   rgb+=vec3(.33,.76,1.)*pow(1.-max(0.,dot(dir,eye)),3.);
   gl_FragColor=vec4(rgb,1.);
 }`,
    ),
    -4.85,
    2.18,
    -6,
    80,
  );
  earth.rotation.z = -0.4;
  glow(w.stage, '#6eaffc', -4.85, 2.18, -6.1, 6, 0.6);
  const ground = new T.PlaneGeometry(55, 34, 145, 116);
  ground.rotateX(-Math.PI / 2);
  const attr = ground.getAttribute('position');
  const pits = Array.from({ length: 49 }, () => [
    (r() - 0.65) * 29,
    (r() - 0.56) * 21,
    r() * 1.05 + 0.45,
  ]);
  for (let i = 0; i < attr.count; i++) {
    const x = attr.getX(i),
      z = attr.getZ(i) - 6;
    let h =
      0.12 * (r() - 0.5) +
      0.11 * Math.sin(x + z * 0.73) +
      Math.max(0, -z - 5) * (0.09 + 0.06 * Math.sin(x * 0.9) + r() * 0.03);
    for (const [cx, cz, radius] of pits) {
      const d = Math.hypot(x - cx, z - cz) / radius;
      h +=
        radius *
        (Math.exp(-((d - 1) ** 2) * 21) * 0.15 - 0.21 * Math.exp(-3 * d * d));
    }
    attr.setY(i, h * Math.min(1, Math.hypot(x, z) / 3));
  }
  ground.computeVertexNormals();
  const dust = solid('#9298a4');
  dust.flatShading = true;
  mesh(w.stage, ground, dust, 0, -1.83, -6);
  const pole = group(w.hero, 0.56, -1.89, 0);
  pole.rotation.y = -0.3;
  drum(pole, 0.86, 1.13, 0.35, '#273953', 0, 0.23, 0, 12);
  drum(pole, 0.49, 0.8, 0.29, '#ecf1ff', 0, 0.54, 0, 12);
  drum(pole, 0.24, 0.3, 1.04, '#9da8ba', 0, 1.18, 0, 12);
  drum(pole, 0.33, 0.33, 0.15, basic('#51d9ff'), 0, 1.42);
  for (const side of [-1, 1])
    box(pole, [0.17, 1, 0.36], '#e69242', side * 0.45, 1.59).rotation.z =
      -side * 0.24;
  const unit = group(pole, 0, 2.1);
  const dish = group(unit);
  dish.rotation.x = 0.76;
  const profile = Array.from(
    { length: 15 },
    (_, i) => new T.Vector2(i * 0.105, (i * 0.105) ** 2 * 0.26),
  );
  const plate = solid('#ecf5ff');
  plate.side = T.DoubleSide;
  mesh(dish, new T.LatheGeometry(profile, 48), plate);
  hoop(dish, 1.47, 0.036, '#a1b2c7', 0, 0.56).rotation.x = Math.PI / 2;
  for (let i = 0; i < 12; i++) {
    const arm = group(dish);
    arm.rotation.y = (tau * i) / 12;
    pipe(
      arm,
      [
        [0, -0.08, 0],
        [0.74, 0.085, 0],
        [1.47, 0.55, 0],
      ],
      0.025,
      '#344761',
    );
    if (i % 3 === 0)
      pipe(
        arm,
        [
          [1.29, 0.45, 0],
          [0, 1.35, 0],
        ],
        0.021,
        '#41536a',
      );
  }
  drum(dish, 0.16, 0.11, 0.39, '#d89844', 0, 1.37);
  ball(dish, 0.082, basic('#8dfaff'), 0, 1.6);
  const hub = group(w.stage, -2.23, -1.82, -1.2);
  hub.rotation.y = 0.42;
  const house = drum(hub, 0.6, 0.6, 2.4, '#e3eeff', 0, 0.51, 0, 12);
  house.rotation.z = Math.PI / 2;
  for (let i = -1; i <= 1; i++)
    hoop(hub, 0.597, 0.05, '#324563', i * 1.07, 0.51).rotation.y = Math.PI / 2;
  box(hub, [1.86, 0.24, 0.12], basic('#86ebff'), 0, 0.6, 0.55);
  batches(w.stage, new T.DodecahedronGeometry(0.2, 0), '#67748c', 180, (o) => {
    o.position.set((r() - 0.6) * 36, -1.78, (r() - 0.52) * 17);
    o.scale.setScalar(0.08 + r() * 0.91);
    o.rotation.set(r() * 2, r(), 0);
  });
  w.frames.push((t) => {
    unit.rotation.y = -0.51 + 0.55 * Math.sin(t * 0.26);
    dish.rotation.x = 0.75 + 0.094 * Math.sin(t * 0.37);
  });
}
export function solar(w: World) {
  sky(w, ['#100e1b', '#342825', '#111624'], (ctx, a, b) => {
    halo(ctx, a * 0.55, b * 0.34, 0.63 * b, '#975534', 0.44);
  });
  stars(w, 1600, true, '#fbd59a');
  light(w, '#ffecb5', '#b7c4e3', 3.1);
  const base = group(w.hero, -0.32, -0.34, 0);
  base.rotation.x = 0.24;
  const brass = solid('#e8ac59', 0.5, 0.24),
    ebony = solid('#302627', 0.14, 0.39);
  drum(base, 1.5, 1.72, 0.29, ebony, 0, -1.9, 0, 64);
  drum(base, 1.25, 1.54, 0.18, brass, 0, -1.69, 0, 64);
  drum(base, 0.62, 1.21, 0.21, ebony, 0, -1.49);
  drum(base, 0.1, 0.24, 1.77, brass, 0, -0.61);
  for (let i = 0; i < 4; i++)
    drum(base, 0.23, 0.23, 0.068, brass, 0, -1.12 + i * 0.26);
  const orbit = group(base, 0, 0.28);
  orbit.rotation.set(0.23, -0.02, 0.29);
  ball(
    orbit,
    0.624,
    shader(
      w,
      `void main(){
 float d=fbm(tc*14.+vec2(time*.2,0.));
 vec3 color=mix(vec3(1.,.34,.08),vec3(1.,1.,.67),d+.28*n.z);
 gl_FragColor=vec4(color,1.);
 }`,
    ),
    0,
    0,
    0,
    56,
  );
  const lamp = new T.PointLight('#ffad46', 6, 6);
  orbit.add(lamp);
  glow(orbit, '#ffaa32', 0, 0, 0, 3.6, 0.88);
  const color = ['#e1a26d', '#6fcad9', '#c47049', '#efce98', '#4f899e'];
  const angles = [0.41, 3.04, 4.56, 5.88, 2.47];
  for (let i = 0; i < 5; i++) {
    const a = 1.07 + 0.48 * i;
    hoop(orbit, a, 0.018, brass).rotation.x = Math.PI / 2;
    const arm = group(orbit);
    const planet = group(arm, a, 0, 0);
    const radius = [0.13, 0.239, 0.17, 0.358, 0.292][i];
    ball(planet, radius, solid(color[i], 0.16, 0.24));
    if (i === 1) ball(planet, 0.075, '#e4e4da', 0.292, 0.068, 0.124);
    if (i === 3) {
      const rings = group(planet);
      rings.rotation.x = 0.98;
      for (let j = 0; j < 4; j++) hoop(rings, 0.43 + j * 0.045, 0.015, brass);
    }
    pipe(
      arm,
      [
        [0, -0.42 - i * 0.08, 0],
        [a * 0.78, -0.42 - i * 0.08, 0],
        [a, -0.34 - i * 0.06, 0],
        [a, 0, 0],
      ],
      0.018,
      brass,
    );
    w.frames.push((t) => {
      arm.rotation.y = angles[i] + t * (0.19 / (0.75 + i));
    });
  }
  batches(orbit, new T.BoxGeometry(0.026, 0.035, 0.12), brass, 144, (o, i) => {
    const a = (tau * i) / 144;
    o.position.set(Math.sin(a) * 3.32, 0, Math.cos(a) * 3.32);
    o.rotation.y = a;
    o.scale.z = i % 6 === 0 ? 1.75 : 0.55;
  });
  hoop(orbit, 3.45, 0.03, brass).rotation.x = Math.PI / 2;
  w.frames.push((t) => {
    orbit.rotation.z = 0.19 + Math.sin(0.1 * t) * 0.08;
  });
}

export function nebula(w: World) {
  const clouds = shader(
    w,
    `
 void main(){
  vec2 p=pos.xy*.15;
  p=mat2(.83,-.55,.55,.83)*p;
  float t=time*.024;
  vec2 v=vec2(fbm(p*1.65+vec2(1.5,t)),fbm(p*1.97-3.86-vec2(t,0.)));
  float fog=fbm(p*2.25+(v-.5)*2.2-t*.44);
  float veil=fbm(p*6.+v*4.+fog*1.6+t*.34);
  float density=smoothstep(-.06,1.01,1.04-abs(p.y-.34*(v.x-.43))*1.45-abs(p.x)*.19);
  vec3 cool=mix(vec3(.08,.05,.28),vec3(.01,.65,1.),smoothstep(.25,.92,fog));
  vec3 warm=mix(vec3(.48,.05,.45),vec3(1.2,.36,.26),smoothstep(.35,.79,veil));
  vec3 c=mix(warm,cool,smoothstep(.31,.71,v.y*.74+fog*.26-p.x*.19));
  float wisps=.19+pow(fog*veil,1.2)*2.45;
  c*=density*wisps*(.35+smoothstep(.34,.61,veil));
  c+=vec3(.6,.34,.56)*pow(max(.01,veil-.34),3.)*6.*density;
  c+=vec3(.025,.015,.095)+vec3(.18,.028,.17)*pow(fog,2.);
  gl_FragColor=vec4(c,1.);
 }`,
  );
  mesh(w.stage, new T.PlaneGeometry(72, 40), clouds, 0, 0, -5);
  stars(w, 8700);
  const r = w.rand;
  for (let i = 0; i < 18; i++) {
    const x = (r() - 0.56) * 13,
      y = x * 0.61 + (r() - 0.5) * 4;
    const s = 0.12 + 0.72 * r(),
      flare = group(w.hero, x, y, -1);
    glow(flare, i % 2 ? '#79b0ff' : '#ff95c6', 0, 0, 0, s * 1.24, 0.65);
    glow(flare, '#fffeff', 0, 0, 0, s * 0.19, 1.65);
    glow(flare, '#ffe0b8', 0, 0, 0.01, s * 0.042, 1, 11);
    glow(flare, '#ffe9eb', 0, 0, 0.01, s * 0.34, 1, 0.1);
    w.frames.push((t) => {
      flare.scale.setScalar(0.84 + 0.25 * Math.sin(i + t * 0.89));
    });
  }
}
