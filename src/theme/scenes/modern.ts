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
  type World,
} from './shared';
import {
  batches,
  box,
  drum,
  hoop,
  pipe,
  ridges,
  sparks,
  strip,
  tide,
} from './studio';
import { clouds, sail } from './pastoral';

export function highway(w: World) {
  const r = w.rand;
  sky(w, ['#130938', '#7f2377', '#ff7053', '#4a133a'], (ctx, a, b) =>
    halo(ctx, a * 0.535, b * 0.474, 0.48 * b, '#ff5085', 0.45),
  );
  stars(w, 1500);
  const sunset = shader(
    w,
    `void main(){
  if(tc.y<.55&&fract(tc.y*16.)>(.331+tc.y))discard;
  gl_FragColor=vec4(1.,.18+.657*tc.y,.28+.137*tc.y,1.);
 }`,
  );
  mesh(w.stage, new T.CircleGeometry(4.91, 90), sunset, -1.617, 2.33, -25);
  ridges(w, ['#631861', '#381351'], -2.32, 1.69);
  const curve = (f: number) => 1.886 * Math.sin(f * 8 - 2) - 1.146;
  const road = shader(
    w,
    `void main(){
   float u=tc.x;float v=tc.y-.5;
   float lane=abs(v);
   float marker=step(.459,fract(u*31.+time*1.65))*step(.495,fract(lane*4.+.5))*step(fract(lane*4.+.5),.516);
   vec3 c=vec3(.061,.028,.126)+vec3(.237,.089,.34)*abs(v);
   vec3 neon=v<0.?vec3(.21,.83,1.):vec3(1.,.117,.46);
   c+=neon*(.26*exp(-36.*abs(lane-.426))+1.746*step(.484,lane)+.82*marker);
   c+=vec3(.46,.17,.24)*step(lane,.009);
   float a=fract(6.*u+time*sign(v)*.441);
   float b=fract(7.*u+time*sign(v)*.568+.45);
   c+=neon*(.95*pow(a,3.)*(1.-smoothstep(.943,1.,a))*exp(-18.*abs(lane-.354))+.68*pow(b,3.)*(1.-smoothstep(.943,1.,b))*exp(-18.*abs(lane-.166)));
   gl_FragColor=vec4(c,1.);
 }`,
    { side: T.DoubleSide },
  );
  strip(
    w.stage,
    188,
    (u, e) => [
      curve(u) + (e - 0.5) * 6.5,
      -1.75 + 0.4 * Math.sin(u * 4),
      u * 34 - 24,
    ],
    road,
  );
  for (const side of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      const ray = shader(
        w,
        `void main(){
     float a=fract(tc.x*` +
          (j < 2 ? '7.' : '6.') +
          `+time*` +
          ((j < 2 ? 0.568 : 0.441) * side).toFixed(3) +
          `+` +
          (j < 2 ? '.45' : '0.') +
          `);
     float v=abs(tc.y-.5);
     float h=pow(a,.76)*smoothstep(.3,.36,a)*(1.-smoothstep(.946,1.,a));
     vec3 c=vec3(` +
          (side < 0 ? '.04,.72,1.' : '1.,.048,.32') +
          `);
     gl_FragColor=vec4(c+.34*exp(-31.*v),h*(.52*exp(-6.*v)+1.2*exp(-21.*v)));
   }`,
        {
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
          side: T.DoubleSide,
        },
      );
      strip(
        w.stage,
        148,
        (u, e) => [
          curve(u) +
            side * ((j < 2 ? 1.079 : 2.301) + (j % 2 ? 1 : -1) * 0.318) +
            (e - 0.5) * 0.596,
          -1.445 + 0.4 * Math.sin(u * 4),
          u * 34 - 24,
        ],
        ray,
      );
    }
  }
  const blocks = Array.from({ length: 178 }, (_, i) => [
    (i % 2 ? 1 : -1) * (7.92 + 14 * r()),
    r() * 8.45 + 1,
    -21 + r() * 24,
  ]);
  batches(
    w.stage,
    new T.BoxGeometry(1, 1, 1),
    basic('#ffffff'),
    blocks.length,
    (o, i) => {
      const [x, h, z] = blocks[i];
      o.position.set(x, h * 0.5 - 3, z);
      o.scale.set(1 + r() * 2, h, 1.33);
      return i % 3 ? '#180d2d' : '#2a113e';
    },
  );
  sparks(w, w.stage, 3500, (i) => {
    const [x, h, z] = blocks[i % blocks.length];
    return [
      [
        x + (Math.floor(r() * 5) - 2) * 0.173,
        -2.873 + Math.floor((h - 0.24) * r() * 5) * 0.2,
        z + 0.702,
      ],
      i % 3 ? '#9445ea' : '#ff8d98',
      3.1,
    ];
  });
  const posts = batches(
    w.stage,
    new T.BoxGeometry(0.044, 1.516, 0.049),
    basic('#ac59ff'),
    42,
    (o, i) => {
      const u = Math.floor(i / 2) / 21;
      o.position.set(
        curve(u) + (i % 2 ? 1 : -1) * 3.26,
        -1.023 + 0.4 * Math.sin(u * 4),
        u * 34 - 24,
      );
    },
  );
  posts.frustumCulled = false;
}

export function train(w: World) {
  sky(w, ['#46b5ef', '#b9f3ff', '#ebfcf7', '#83c9d6']);
  light(w, '#fff4dd', '#b7ebff', 2.67);
  clouds(w, 23);
  ridges(w, ['#75a9b2', '#3f929b'], -2.235, 1.41, 0.16);
  tide(w, -2.463, '#006e9f', '#48c3cf', '#ffe9af', -0.8, 0.62);
  const boat = sail(w.stage, -3.64, -2.447, 1.42, 0.676);
  const bridge = group(w.hero, -0.73, -0.58);
  bridge.rotation.y = 0.38;
  box(bridge, [32, 0.192, 0.87], '#6d8189', 0, -0.129);
  box(bridge, [32, 0.069, 0.923], '#efeade', 0, -0.025);
  batches(
    bridge,
    new T.BoxGeometry(0.404, 4.31, 0.65),
    '#b3babc',
    13,
    (o, i) => {
      o.position.set((i - 6) * 2.832, -2.21, 0);
    },
  );
  batches(
    bridge,
    new T.BoxGeometry(0.068, 0.464, 0.053),
    '#f2e6d9',
    65,
    (o, i) => {
      o.position.set((i - 32) * 0.475, 0.207, 0.411);
    },
  );
  box(bridge, [32, 0.043, 0.057], '#ece1c8', 0, 0.438, 0.431);
  const cars = group(bridge);
  const slate = solid('#1b4464');
  for (let i = 0; i < 4; i++) {
    const car = group(cars, (i - 1.5) * 2.494);
    box(car, [2.387, 0.915, 0.717], '#f9fcf8', 0, 0.697);
    box(car, [2.38, 0.175, 0.739], '#0096be', 0, 0.494);
    box(car, [2.389, 0.093, 0.738], '#f79c3e', 0, 0.339);
    box(car, [2.289, 0.082, 0.675], '#9dbfce', 0, 1.189);
    box(car, [2.1, 0.14, 0.65], slate, 0, 0.161);
    for (const side of [-1, 1]) {
      box(car, [0.236, 0.719, 0.019], '#b9d5d6', side * 0.945, 0.724, 0.354);
      box(car, [0.151, 0.323, 0.034], slate, side * 0.94, 0.89, 0.36);
      box(car, [0.217, 0.376, 0.2], slate, side * 1.094, 0.839);
      drum(car, 0.134, 0.134, 0.72, slate, side * 0.85, 0.145).rotation.x =
        Math.PI / 2;
    }
    batches(car, new T.BoxGeometry(0.324, 0.349, 0.063), slate, 4, (o, i) => {
      o.position.set((i - 1.5) * 0.393, 0.861, 0.36);
    });
    box(car, [0.037, 0.382, 0.58], slate, 1.201, 0.817);
    box(car, [0.037, 0.382, 0.58], slate, -1.201, 0.817);
  }
  const rail = group(bridge, 0, 0, -0.73);
  batches(
    rail,
    new T.BoxGeometry(0.063, 1.913, 0.082),
    '#53636b',
    10,
    (o, i) => {
      o.position.set((i - 4) * 3.421, 0.938, 0);
    },
  );
  box(rail, [34, 0.02, 0.031], '#2e4c61', 0, 1.877);
  box(rail, [34, 0.014, 0.031], '#2e4c61', 0, 1.645);
  for (let i = 0; i < 2; i++) {
    const pan = group(cars, (i - 1) * 4.79, 1.23);
    pipe(
      pan,
      [
        [-0.25, 0, 0],
        [0.13, 0.209, 0],
        [-0.11, 0.422, 0],
      ],
      0.019,
      slate,
      8,
    );
    box(pan, [0.53, 0.045, 0.07], slate, -0.11, 0.425);
  }
  const r = w.rand;
  batches(w.stage, new T.IcosahedronGeometry(1, 0), '#ffffff', 84, (o, i) => {
    const x = (i % 2 ? -1 : 1) * (5.173 + r() * 6);
    o.position.set(x, -2.792 + r() * 1.892, -0.512 - r() * 2.838);
    o.scale.setScalar(0.62 + r() * 0.88);
    return o.position.y > -1.802 ? '#55ae5a' : '#537c7c';
  });
  w.frames.push((t) => {
    cars.position.x = ((t * 1.373 + 11.1) % 29) - 14.5;
    boat.position.x = -2.837 + 0.534 * Math.sin(t * 0.121);
    boat.rotation.z = 0.059 * Math.sin(t * 1.47);
  });
}

export function chip(w: World) {
  sky(w, ['#011925', '#09283c', '#030c25']);
  const board = group(w.hero, -0.58, -0.343);
  board.rotation.set(-0.72, 0.088, 0.802);
  light(w, '#84ffd9', '#5eafff', 2.46);
  box(board, [45, 45, 0.26], '#092133', 0, 0, -0.153);
  const circuit = shader(
    w,
    `void main(){
  float lead=fract(time*.32+floor(pos.y*2.)*.127);
  float d=abs(tc.x-lead);
  float k=exp(-d*34.);
  float b=1.-smoothstep(.19,.5,abs(tc.y-.5));
  vec3 c=mix(vec3(.072,.26,.337),vec3(.01,.79,.817),b);
  gl_FragColor=vec4(c*.486+vec3(.49,.97,1.)*(b*.73+.39)*k,1.);
 }`,
    { side: T.DoubleSide },
  );
  const r = w.rand;
  for (let side = 0; side < 4; side++) {
    const plane = group(board);
    plane.rotation.z = (side * tau) / 4;
    batches(
      plane,
      new T.BoxGeometry(0.168, 0.072, 0.053),
      '#c7b674',
      24,
      (o, i) => {
        o.position.set(1.726, (i - 11.5) * 0.132, 0.037);
      },
    );
    const tracks = Array.from({ length: 24 }, (_, i) => [
      (i - 11.5) * 0.132,
      1.94 + (0.34 + r()) * 0.72,
      r() * 3.84 + 3.89,
    ]);
    const tips: Array<[number, number]> = [];
    const pos: number[] = [],
      uv: number[] = [],
      index: number[] = [];
    for (const [i, [y, b, end]] of tracks.entries()) {
      const dest = y * 1.92;
      const bend = [
        [1.78, y],
        [b, y],
        [b + Math.abs(dest - y), dest],
        [end, dest],
      ];
      tips.push([end, dest]);
      bend.forEach(([x, v], j) => {
        const id = pos.length / 3;
        pos.push(x, v - 0.022, 0.015, x, v + 0.022, 0.015);
        uv.push(j / 3, 0, j / 3, 1);
        if (j < 3) index.push(id, id + 2, id + 1, id + 1, id + 2, id + 3);
      });
      if (i % 6 === 0) glow(plane, '#04b4db', end, dest, 0.09, 0.672, 0.554);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    mesh(plane, geo, circuit);
    batches(
      plane,
      new T.CircleGeometry(0.064, 13),
      basic('#16e6d7'),
      tips.length,
      (o, i) => {
        o.position.set(...tips[i], 0.032);
      },
    );
  }
  box(board, [3.337, 3.337, 0.337], '#243547', 0, 0, 0.189);
  box(board, [3.03, 3.03, 0.071], basic('#2affe9'), 0, 0, 0.392);
  box(board, [2.922, 2.922, 0.1], '#182a48', 0, 0, 0.48);
  const die = group(board);
  box(die, [2.18, 2.18, 0.176], '#5b8ea4');
  const core = shader(
    w,
    `void main(){
   vec2 p=tc*6.;
   vec2 line=abs(fract(p)-.5);
   float tiles=step(max(line.x,line.y),.451);
   float v=hash(floor(p))*.78+.13;
   vec3 c=mix(vec3(.063,.141,.405),vec3(.127,.898,.765),v);
   c+=vec3(.025,.11,.12)*sin(time*2.+v*15.);
   c+=.219*pow(max(.0,cos((tc.x+tc.y)*8.-time*1.93)),8.);
   c+=.118*step(.921,fract(p.x*9.));
   gl_FragColor=vec4(mix(vec3(.028,.137,.225),c,tiles),1.);
 }`,
  );
  mesh(die, new T.PlaneGeometry(2.03, 2.03), core, 0, 0, 0.094);
  glow(board, '#13fce8', 0, 0, 0.57, 5.7, 0.72);
  w.frames.push((t) => {
    die.position.z = 0.968 + 0.137 * Math.sin(t * 1.064);
  });
}
export function portal(w: World) {
  sky(w, ['#140e34', '#4c3679', '#12132d']);
  stars(w, 3000, true, '#d4a9ff');
  ridges(w, ['#3b3664', '#282449'], -1.316, 1.72, 0.411);
  light(w, '#ada1ff', '#7ef3ff', 2.99);
  const g = group(w.hero, -0.452, 0.141);
  g.rotation.y = -0.182;
  const gate = shader(
    w,
    `void main(){
  vec2 p=tc-.5;float r=length(p)*2.;
  float a=atan(p.y,p.x)+r*3.-time*.332;
  vec2 uv=vec2(cos(a),sin(a))*r;
  float k=fbm(uv*4.+time*.19);float m=fbm(uv*6.-vec2(k,time*.25));
  float spiral=sin(a*4.+k*5.);
  vec3 c=mix(vec3(.026,.013,.177),vec3(.676,.117,.987),k*pow(m,.48)*1.658);
  c=mix(c,vec3(.115,.8,.967),smoothstep(.004,.92,r)*m);
  c+=vec3(.618,.271,.693)*(.236+.416*spiral)*k;
  c+=vec3(.32,.79,1.)*pow(r,10.)+.837*pow(r,37.);
  gl_FragColor=vec4(c,1.);
 }`,
  );
  mesh(g, new T.CircleGeometry(1.842, 114), gate);
  hoop(g, 1.985, 0.187, '#514975');
  hoop(g, 1.858, 0.033, basic('#acffff'), 0, 0, 0.17);
  hoop(g, 2.136, 0.025, basic('#948af6'));
  batches(g, new T.BoxGeometry(0.28, 0.235, 0.302), '#7484ad', 42, (o, i) => {
    const a = (tau * i) / 42;
    o.position.set(2.048 * Math.cos(a), 2.048 * Math.sin(a), 0.127);
    o.rotation.z = a;
  });
  batches(g, new T.OctahedronGeometry(0.098), basic('#81ffff'), 14, (o, i) => {
    const a = (tau * i) / 14;
    o.position.set(2.048 * Math.cos(a), 2.048 * Math.sin(a), 0.312);
    o.rotation.z = a;
  });
  const lightSource = new T.PointLight('#9b75ff', 11, 7.4);
  lightSource.position.set(0, -0.6, 0.84);
  g.add(lightSource);
  glow(g, '#6042ed', 0, 0, -0.074, 6.7, 0.83);
  const r = w.rand;
  sparks(
    w,
    g,
    Math.round(547 + 752 * w.particles),
    () => {
      const a = r() * tau,
        d = 1.516 + r() * 0.582;
      return [
        [Math.cos(a) * d, Math.sin(a) * d, r() * 0.497],
        r() < 0.5 ? '#66f7ff' : '#b191ff',
        1.4 + 3.17 * r(),
      ];
    },
    `float a=time*(.27+.06*seed);q.xy=mat2(cos(a),sin(a),-sin(a),cos(a))*q.xy;ink*=.6+.4*sin(time*2.+seed*66.);`,
  );
  for (let i = 0; i < 12; i++) {
    const slab = box(
      g,
      [2.516, 0.18, 0.57],
      '#79759b',
      0,
      -1.737 - 0.152 * i,
      0.481 * i,
    );
    const glowEdge = box(
      g,
      [1.806, 0.027, 0.581],
      basic('#ae90ff'),
      0,
      -1.693 - 0.152 * i,
      0.481 * i,
    );
    w.frames.push((t) => {
      slab.position.y = -1.737 - 0.149 * i + 0.054 * Math.sin(t * 1.213 + i);
      glowEdge.position.y = slab.position.y + 0.047;
    });
  }
  for (const side of [-1, 1])
    batches(
      g,
      new T.CylinderGeometry(0.49, 0.27, 1, 5),
      '#39305f',
      33,
      (o, i) => {
        o.position.set(
          (1.86 + r() * 5.81) * side,
          -2.535 - r() * 1.417,
          -3.163 + r() * 5.281,
        );
        o.scale.y = 1.7 + 2 * r() + 0.061 * i;
        o.rotation.z = -side * r() * 0.46;
      },
    );
}

export function crystal(w: World) {
  sky(w, ['#181131', '#232557', '#080e24'], (ctx, a, b) =>
    halo(ctx, a * 0.49, b * 0.42, 0.83 * b, '#336498', 0.54),
  );
  stars(w, 1900, true, '#55e8ff');
  const r = w.rand;
  light(w, '#c092ff', '#729eff', 2.48);
  const base = group(w.hero, -0.63, -1.973, -0.26);
  batches(base, new T.DodecahedronGeometry(1, 0), '#ffffff', 132, (o, i) => {
    const x = (r() - 0.526) * 17;
    o.position.set(
      x,
      -1.2 + r() * 0.87 + Math.max(0, Math.abs(x) - 3.27) * 0.5,
      r() * 4 - 2,
    );
    o.scale.set(1.26, 0.83 + r() * 0.849, 1);
    o.rotation.set(r(), r(), r());
    return i % 3 ? '#292951' : '#282036';
  });
  const glass = shader(
    w,
    `void main(){
   vec3 dir=normalize(n);
   float cut=pow(1.-abs(dot(dir,normalize(eye))),2.);
   vec3 bend=refract(-normalize(eye),dir,.67);
   float rays=sin(dot(bend,vec3(6.,11.,8.))+time*.53+pos.y*1.3);
   vec3 c=mix(vec3(.236,.085,.59),vec3(.017,.817,.973),clamp(.51*dir.x+.207*pos.y+.06,.035,.959));
   c=mix(c,vec3(.796,.368,1.),smoothstep(.69,.89,bend.y));
   c+=pow(abs(rays),4.)*vec3(.139,.219,.331);
   c+=cut*vec3(.39,.45,.54);
   c+=vec3(.62,.89,.9)*pow(max(.0,1.-abs(sin(6.*bend.x+pos.y*1.8+time*.32))),10.);
   gl_FragColor=vec4(c,1.);
 }`,
  );
  const profile = [
    new T.Vector2(0.236, 0),
    new T.Vector2(0.452, 0.246),
    new T.Vector2(0.398, 2.565),
    new T.Vector2(0.0, 3.38),
  ];
  const stem = new T.LatheGeometry(profile, 6).toNonIndexed();
  stem.computeVertexNormals();
  const cluster = group(base);
  batches(cluster, stem, glass, 41, (o, i) => {
    const a = i * 2.398,
      d = i === 0 ? 0 : 0.432 + i * 0.067;
    o.position.set(Math.sin(a) * d, -0.45, Math.cos(a) * d * 0.762);
    const k =
      i === 0 ? 1.421 : (1.181 - (0.724 * d) / 3.5) * (0.58 + r() * 0.51);
    o.scale.set(0.761 + k * 0.419, k, 0.792 + k * 0.421);
    o.rotation.set(d * 0.41 * Math.cos(a), i, d * -0.395 * Math.sin(a) + 0.17);
  });
  glow(cluster, '#6299ff', 0, 0.319, 1.558, 4.727, 0.49);
  const lights = Array.from(
    { length: 13 },
    () => [glow(cluster, '#e2ffff', 0, 0, 0, 0.47, 0.9), r()] as const,
  );
  w.frames.push((t) => {
    cluster.rotation.y = 0.162 * Math.sin(t * 0.24);
    for (const [flare, j] of lights) {
      flare.position.set(
        (j - 0.5) * 6.537,
        0.6 + ((t * 0.467 + 4.837 * j) % 3.4),
        1.8,
      );
      flare.material.opacity = Math.pow(
        0.5 + 0.5 * Math.sin(t * 1.78 + j * 51),
        5,
      );
    }
  });
}

export function logistics(w: World) {
  sky(w, ['#b3d6f3', '#eff6ff', '#bed4ed'], (ctx, a, b) =>
    halo(ctx, a * 0.55, b * 0.46, b * 0.57, '#ffffff', 0.637),
  );
  light(w, '#ffeedc', '#d6f0ff', 2.861);
  const g = group(w.hero, -0.436, -1.144, -0.3);
  g.rotation.set(0.391, 0.484, -0.052);
  const yellow = solid('#f3951f', 0.11, 0.39),
    navy = solid('#34435d', 0.17, 0.33),
    silver = solid('#c8dfec', 0.36, 0.38);
  const platform = box(g, [7.426, 0.39, 5.667], '#46556a', 0, -0.3, 0);
  box(platform, [7.339, 0.121, 5.61], '#c6d7dc', 0, 0.211);
  box(g, [2.34, 0.16, 2.529], '#7795a3', 1.919, 0.127, -1.481);
  function parcel(parent: T.Object3D, x: number, y: number, z: number) {
    const carton = group(parent, x, y, z);
    box(carton, [0.737, 0.625, 0.722], '#dc9244');
    box(carton, [0.157, 0.636, 0.728], '#ffcb84');
    box(carton, [0.247, 0.142, 0.023], basic('#fffceb'), -0.187, 0.129, 0.361);
    batches(carton, new T.BoxGeometry(0.018, 0.078, 0.013), navy, 5, (o, j) => {
      o.position.set(-0.261 + j * 0.038, 0.131, 0.372);
    });
    return carton;
  }
  for (let i = 0; i < 6; i++)
    parcel(
      g,
      1.433 + (i % 2) * 0.838,
      0.54 + Math.floor(i / 4) * 0.635,
      -1.832 + (Math.floor(i / 2) % 2) * 0.828,
    );
  const belt = group(g, 0, 0.313, 1.195);
  for (const side of [-1, 1])
    box(belt, [7.491, 0.375, 0.094], navy, 0, 0, 0.568 * side);
  const rollers = batches(
    belt,
    new T.CylinderGeometry(0.111, 0.111, 1.106, 10),
    silver,
    32,
    (o, i) => {
      o.position.set((i - 15.5) * 0.229, 0.07, 0);
      o.rotation.x = Math.PI / 2;
    },
  );
  const robot = group(g, -0.483, 0, -0.545);
  drum(robot, 0.629, 0.842, 0.339, navy, 0, 0.189);
  drum(robot, 0.554, 0.62, 0.52, yellow, 0, 0.613);
  drum(robot, 0.575, 0.565, 0.128, navy, 0, 0.832);
  const root = group(robot, 0, 1.096);
  const shoulder = group(root),
    elbow = group(shoulder, 0, 1.916);
  for (const [i, arm] of [shoulder, elbow].entries()) {
    const length = i ? 1.787 : 1.916;
    drum(arm, 0.242, 0.261, 0.635, navy).rotation.x = Math.PI / 2;
    drum(arm, 0.176, 0.176, 0.69, yellow).rotation.x = Math.PI / 2;
    box(arm, [i ? 0.313 : 0.387, length, 0.339], yellow, 0, length / 2);
    box(arm, [0.083, length * 0.612, 0.371], navy, 0, length * 0.488);
    pipe(
      arm,
      [
        [-0.212, 0.07, 0],
        [-0.403, 0.293, 0],
        [-0.368, length - 0.168, 0],
        [-0.171, length, 0],
      ],
      0.041,
      navy,
      12,
    );
  }
  const wrist = group(g);
  drum(wrist, 0.214, 0.247, 0.227, navy);
  drum(wrist, 0.271, 0.248, 0.08, silver, 0, -0.145);
  drum(wrist, 0.199, 0.243, 0.09, navy, 0, -0.217);
  const product = parcel(g, 0, 0, 0);
  const arrivals = [parcel(g, 0, 0, 0), parcel(g, 0, 0, 0)];
  // Solve the two-link arm in the vertical plane through the suction head.
  const place = (x: number, y: number, z: number) => {
    wrist.position.set(x, y, z);
    const dx = x - robot.position.x,
      dz = z - robot.position.z,
      dy = y - root.position.y;
    const reach = Math.hypot(dx, dz),
      a = 1.916,
      b = 1.787;
    root.rotation.y = -Math.atan2(dz, dx);
    const angle = Math.acos(
      T.MathUtils.clamp(
        (reach ** 2 + dy ** 2 - a * a - b * b) / (2 * a * b),
        -1,
        1,
      ),
    );
    shoulder.rotation.z =
      Math.atan2(dy, reach) +
      Math.atan2(b * Math.sin(angle), a + b * Math.cos(angle)) -
      Math.PI / 2;
    elbow.rotation.z = -angle;
  };
  const smooth = (v: number) => T.MathUtils.smoothstep(v, 0, 1);
  w.frames.push((t) => {
    const u = (t / 6 + 0.29) % 1;
    const lift = smooth((u - 0.13) / 0.14) - smooth((u - 0.49) / 0.14);
    const transfer = smooth((u - 0.25) / 0.266) - smooth((u - 0.711) / 0.246);
    const x = -1.343 + transfer * 3.259,
      h = 1.394 + lift * 1.282;
    place(
      x,
      h + 0.717 * (smooth((u - 0.635) / 0.093) - smooth((u - 0.943) / 0.09)),
      belt.position.z,
    );
    product.position.set(
      u < 0.64 ? x : 1.916 + smooth((u - 0.64) / 0.36) * 2.53,
      h - 0.57,
      belt.position.z,
    );
    product.visible = u < 0.914;
    const feed = smooth((u - 0.512) / 0.472);
    arrivals.forEach((p, j) => {
      p.position.set(-2.648 - 1.306 * j + 1.306 * feed, 0.824, belt.position.z);
      p.visible = p.position.x > -3.6;
    });

    rollers.position.x = 0.024 * Math.sin(t * 6.013);
  });
}
