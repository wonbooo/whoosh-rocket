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
import {
  ball,
  batches,
  box,
  drum,
  hoop,
  pipe,
  ridges,
  strip,
  sun,
  tide,
} from './studio';

export function clouds(w: World, count = 16, tone = '#fffce8') {
  const r = w.rand,
    mat = new T.MeshLambertMaterial({ color: tone, flatShading: true });
  const centers = Array.from({ length: count }, () => [
    (r() - 0.59) * 38,
    (r() - 0.56) * 6 + 2,
    -5 - r() * 7,
    0.6 + r() * 0.9,
  ]);
  const cloud = batches(
    w.stage,
    new T.IcosahedronGeometry(1, 1),
    mat,
    count * 9,
    (o, i) => {
      const [x, y, z, s] = centers[Math.floor(i / 9)],
        j = i % 9;
      o.position.set(x + (0.46 * j - 2) * s, y + r() * 0.22, z + r() * 0.3);
      const factor = s * (0.4 + 0.5 * r()) * (1 - Math.abs(j - 4) * 0.113);
      o.scale.set(factor * 1.6, factor * (j % 2 ? 0.74 : 1), factor);
    },
  );
  w.frames.push((t) => {
    cloud.position.x = 2.7 * Math.sin(t * 0.047);
  });
}
function sunshine(w: World) {
  sky(w, ['#68bff1', '#bceaff', '#fffacf', '#ecdcaa'], (ctx, a, b) =>
    halo(ctx, 0.68 * a, b * 0.26, b * 0.54, '#fffde8', 0.58),
  );
  light(w, '#fff1d9', '#c5f3ff', 2.49);
  clouds(w, 18);
  ridges(w, ['#afceaa', '#88bfa4', '#60a792'], -0.14, 1.24, 0.035);
}

export function balloon(w: World) {
  sunshine(w);
  const r = w.rand;
  for (let i = 0; i < 3; i++) {
    const land = ball(
      w.stage,
      1,
      ['#acd773', '#7ac967', '#4db895'][i],
      (i % 2 ? 1 : -1) * 5,
      -6.06 - 0.52 * i,
      -6 + 1.5 * i,
      54,
    );
    land.scale.set(18, 5.6, 4);
  }
  batches(w.stage, new T.ConeGeometry(0.21, 1.06, 5), '#ffffff', 72, (o, i) => {
    const x = (r() - 0.53) * 25;
    o.position.set(x, -1.54 - (i % 2) * 0.15, -2.3 + r() * 0.5);
    o.scale.setScalar(r() * 0.9 + 0.2);
    return i % 2 ? '#188377' : '#1f9173';
  });
  const colors = [
    ['#e63f33', '#fdac42', '#faf1b4', '#008aa5'],
    ['#e77061', '#5b87c9', '#fff0bb', '#ecb13d'],
    ['#315787', '#ec9950', '#e34a62', '#fddeae'],
    ['#04acbe', '#ffd995', '#f47472', '#ffbd38'],
    ['#f37651', '#fff3df', '#1599b1', '#144682'],
  ];
  const balloons = [
    [0.34, 0.34, 0, 1.12],
    [-3.36, 0.03, -2, 0.63],
    [4.66, 1.85, -3, 0.46],
    [-1.83, 2.99, -5, 0.38],
    [-6.34, 2.42, -3, 0.41],
  ];
  for (const [i, [x, y, z, scale]] of balloons.entries()) {
    const g = group(w.hero, x, y, z);
    g.scale.setScalar(scale);
    const profile = [
      [0.203, -1.34],
      [0.262, -1.14],
      [0.44, -0.88],
      [0.804, -0.37],
      [0.962, 0.015],
      [1, 0.38],
      [0.9, 0.78],
      [0.68, 1.067],
      [0.36, 1.228],
      [0.02, 1.284],
    ];
    const geom = new T.LatheGeometry(
      profile.map(([a, b]) => new T.Vector2(a, b)),
      128,
    );
    const p = geom.getAttribute('position');
    for (let j = 0; j < p.count; j++) {
      const radius =
        1 - 0.046 * Math.cos(Math.atan2(p.getZ(j), p.getX(j)) * 16);
      p.setX(j, p.getX(j) * radius);
      p.setZ(j, p.getZ(j) * radius);
    }
    geom.computeVertexNormals();
    const map = texture(1024, 512, (ctx, a, b) => {
      for (let j = 0; j < 16; j++) {
        const offset = (j * a) / 16;
        ctx.fillStyle = colors[i][j % 4];
        ctx.fillRect(offset, 0, a / 16, b);
        ctx.fillStyle = colors[i][(j + 2) % 4];
        ctx.fillRect(offset, 305, 64, 51);
        ctx.fillStyle = '#fff0c7';
        ctx.fillRect(offset, 294, 64, 9);
        ctx.fillRect(offset, 360, 64, 8);
        ctx.fillStyle = '#774637';
        ctx.fillRect(offset, 478, 64, 34);
        ctx.fillRect(offset, 0, 64, 34);
      }
    });
    mesh(g, geom, new T.MeshStandardMaterial({ map, side: T.DoubleSide }));
    drum(g, 0.235, 0.164, 0.282, '#a66130', 0, -1.847, 0, 8);
    hoop(g, 0.22, 0.023, '#613623', 0, -1.725).rotation.x = Math.PI / 2;
    for (let j = 0; j < 4; j++) {
      const a = (j * tau) / 4;
      pipe(
        g,
        [
          [0.177 * Math.cos(a), -1.715, 0.177 * Math.sin(a)],
          [0.212 * Math.cos(a), -1.32, 0.212 * Math.sin(a)],
        ],
        0.011,
        '#553d2a',
        3,
      );
    }
    glow(g, '#ffae34', 0, -1.331, 0.1, 0.56, 0.59);
    w.frames.push((t) => {
      g.position.y = y + 0.12 * Math.sin(t * 0.49 + i);
      g.position.x = x + 0.26 * Math.sin(0.19 * t + i);
      g.rotation.z = 0.062 * Math.sin(0.48 * t + i);
      g.rotation.y = t * 0.075 + i;
    });
  }
}

export function windmill(w: World) {
  sunshine(w);
  const r = w.rand;
  const field = mesh(
    w.stage,
    new T.PlaneGeometry(65, 32, 12, 14),
    solid('#86a954'),
    0,
    -1.78,
    -5,
  );
  field.rotation.x = -Math.PI / 2;
  const g = group(w.hero, 0.44, -1.8, -0.6);
  g.rotation.y = -0.24;
  drum(g, 0.59, 1.04, 2.7, '#fff6de', 0, 1.35, 0, 14);
  drum(g, 0.82, 1.06, 0.44, '#a4472c', 0, 0.22, 0, 14);
  drum(g, 0.08, 0.92, 1.02, '#c44126', 0, 3.2, 0, 14);
  drum(g, 0.862, 0.84, 0.107, '#4f3028', 0, 2.69, 0, 14);
  ball(g, 0.113, '#ebc46c', 0, 3.74);
  box(g, [0.48, 0.91, 0.12], '#673726', 0, 0.46, 0.957);
  for (const i of [-1, 0, 1]) {
    const window = group(g);
    window.rotation.y = 0.92 * i;
    box(window, [0.29, 0.47, 0.085], '#572e24', 0, 1.71, 0.766);
    box(window, [0.21, 0.38, 0.08], basic('#ffbc5b'), 0, 1.71, 0.776);
    box(window, [0.035, 0.41, 0.087], '#53372b', 0, 1.71, 0.8);
  }
  const rotor = group(g, 0, 2.68, 0.967);
  drum(rotor, 0.23, 0.19, 0.64, '#663d2e').rotation.x = Math.PI / 2;
  ball(rotor, 0.19, '#ba5634', 0, 0, 0.3);
  for (let i = 0; i < 4; i++) {
    const blade = group(rotor);
    blade.rotation.z = (i * tau) / 4;
    box(blade, [0.072, 2.04, 0.085], '#5d3626', 0, 1.09);
    box(blade, [0.32, 1.52, 0.034], '#fff7d5', 0.192, 1.32);
    box(blade, [0.041, 1.58, 0.055], '#864024', 0.36, 1.33);
    for (let j = 0; j < 6; j++)
      box(blade, [0.37, 0.033, 0.05], '#763924', 0.19, 0.58 + j * 0.291, 0.036);
  }
  const flowers = [
    '#f86155',
    '#ef3673',
    '#fecc45',
    '#fff9ab',
    '#f3432e',
    '#ff9ab9',
    '#ed3f45',
    '#f4b829',
  ];
  const coords = Array.from({ length: 3950 }, () => {
    const x = (r() - 0.59) * 24,
      z = r() * 15 - 5;
    return [
      x,
      -1.56 + r() * 0.14,
      z,
      0.5 + 0.62 * r(),
      Math.floor((x + 0.62 * z + 40) / 1.4) % 8,
    ];
  });
  batches(
    w.stage,
    new T.ConeGeometry(0.068, 0.46, 4),
    '#4d8732',
    coords.length,
    (o, i) => {
      const [x, y, z, s] = coords[i];
      o.position.set(x, y - 0.19, z);
      o.scale.setScalar(s);
    },
  );
  const heads = batches(
    w.stage,
    new T.IcosahedronGeometry(0.079, 0),
    '#ffffff',
    coords.length,
    (o, i) => {
      const [x, y, z, s, v] = coords[i];
      o.position.set(x, y, z);
      o.scale.set(s, 1.4 * s, s);
      o.rotation.z = r() - 0.5;
      return flowers[v];
    },
  );
  w.frames.push((t) => {
    rotor.rotation.z = 0.48 + t * 0.41;
    heads.position.x = 0.047 * Math.sin(t * 1.76);
  });
}

export function island(w: World) {
  const r = w.rand;
  sky(w, ['#71c6eb', '#a7edfe', '#ffeede', '#ecd3f4']);
  light(w, '#fff5e2', '#b4effd', 2.65);
  clouds(w, 28);
  w.scene.fog = new T.Fog('#e5faff', 17, 41);
  const islands = [
    [0, 0.34, 0, 1.23],
    [-3.77, -0.5, -4, 0.72],
    [5, 1.26, -6, 0.93],
    [-7.48, 2.91, -6, 0.49],
    [-9.88, -4, -3, 1.02],
  ];
  for (const [i, [x, y, z, scale]] of islands.entries()) {
    const land = group(w.hero, x, y, z);
    land.scale.setScalar(scale);
    const rock = solid('#89797e');
    rock.flatShading = true;
    drum(land, 1.49, 0.342, 1.46, rock, 0, -0.83, 0, 9);
    drum(land, 1.41, 1.54, 0.268, '#71ba46', 0, 0, 0, 9);
    batches(land, new T.DodecahedronGeometry(0.48, 0), rock, 20, (o, j) => {
      const a = (j * tau) / 20;
      o.position.set(
        1.03 * Math.cos(a),
        -0.33 - r() * 0.23,
        1.03 * Math.sin(a),
      );
      o.scale.set(0.63, 0.44 + r() * 1.64, 0.81);
    });
    batches(land, new T.ConeGeometry(0.27, 0.91, 6), '#ffffff', 19, (o, j) => {
      const a = j * 2.4,
        s = 0.45 + r() * 0.67;
      o.position.set(
        0.76 * Math.cos(a),
        0.16 + 0.39 * s,
        0.64 * Math.sin(a) - 0.27,
      );
      o.scale.set(s, s, s);
      return j % 2 ? '#228663' : '#44a350';
    });
    box(land, [0.81, 0.69, 0.68], '#fff6db', 0.11, 0.47, 0.24);
    drum(land, 0.03, 0.724, 0.58, '#ee6743', 0.11, 1.07, 0.24, 4).rotation.y =
      Math.PI / 4;
    box(land, [0.13, 0.56, 0.16], '#c85d38', 0.34, 1.1, 0.25);
    box(land, [0.23, 0.45, 0.036], '#653637', 0.12, 0.364, 0.59);
    box(land, [0.178, 0.19, 0.035], '#3b7894', -0.135, 0.585, 0.59);
    const stream = group(land, -0.48, 0.14, 1.392);
    box(stream, [0.385, 0.037, 1.85], basic('#63deff'), 0, 0.01, -0.91);
    const waterfall = strip(
      stream,
      32,
      (a, edge) => [(edge - 0.5) * (0.4 + 0.11 * a), -a * a * 4.8, 0.54 * a],
      shader(
        w,
        `void main(){gl_FragColor=vec4(.5,.93,1.,.74*(1.-smoothstep(.62,1.,tc.x)));}`,
        { transparent: true, depthWrite: false, side: T.DoubleSide },
      ),
    );
    const foam = batches(
      stream,
      new T.BoxGeometry(0.031, 0.273, 0.043),
      basic('#e9ffff'),
      82,
      (o) => {
        o.position.set((r() - 0.5) * 0.57, -r() * 4, 0.36);
        o.scale.y = 0.21 + r();
      },
    );
    const pose = new T.Object3D();
    const drops = Array.from({ length: 82 }, () => [
      (r() - 0.5) * 0.47,
      r(),
      r(),
    ]);
    w.frames.push((t) => {
      land.position.y = y + 0.193 * Math.sin(0.63 * t + 0.5 + i);
      waterfall.scale.x = 0.96 + 0.067 * Math.sin(t * 3);
      drops.forEach(([k, b, d], j) => {
        const u = (b + t * 0.45) % 1;
        pose.position.set(
          k * (1 + u * 0.4),
          -4.94 * u * u,
          0.559 * u + d * 0.047,
        );
        pose.scale.setScalar(Math.sin(u * Math.PI) * (0.54 + 0.47 * d));
        pose.updateMatrix();
        foam.setMatrixAt(j, pose.matrix);
      });
      foam.instanceMatrix.needsUpdate = true;
    });
  }
}
export function sail(
  p: T.Object3D,
  x: number,
  y: number,
  z: number,
  scale = 1,
) {
  const boat = group(p, x, y, z);
  boat.scale.setScalar(scale);
  drum(boat, 0.65, 0.459, 0.22, '#874a36', 0, 0, 0, 10).scale.z = 0.4;
  drum(boat, 0.019, 0.03, 1.46, '#774740', 0, 0.76);
  strip(
    boat,
    20,
    (f, edge) => [
      edge ? -0.037 : -(1 - f) * 0.616 - 0.037,
      0.21 + 1.2 * f,
      edge ? 0 : 0.126 * Math.sin(f * Math.PI),
    ],
    basic('#fff8e4'),
  );
  strip(
    boat,
    20,
    (f, edge) => [edge ? 0.05 : (1 - f) * 0.46 + 0.05, 0.18 + 0.952 * f, 0],
    basic('#ffcd8c'),
  );
  return boat;
}

export function beacon(w: World) {
  const r = w.rand;
  sky(w, ['#091640', '#26467a', '#d98884', '#f4c69f']);
  stars(w, 1750);
  ridges(w, ['#344878', '#19294e'], -1.28, 1.05);
  light(w, '#ffd2ab', '#8eb9ff', 1.92);
  const g = group(w.hero, 0.86, -1.735, 0.1);
  tide(w, -1.75, '#031731', '#294a7c', '#ffb77c', 0.86, 1.13);
  batches(g, new T.DodecahedronGeometry(1, 0), solid('#414562'), 46, (o, i) => {
    const f = r(),
      a = (tau * i) / 46;
    o.position.set(
      Math.cos(a) * f * 2.4,
      0.75 - f + r() * 0.24,
      Math.sin(a) * f * 1.6,
    );
    o.rotation.set(r() * 2, r(), r() * 0.6);
    o.scale.set(0.46 + r() * 0.52, 0.36 + r() * 0.53, 0.73);
  });
  const tower = group(g, 0, 0.88, 0);
  for (let i = 0; i < 5; i++)
    drum(
      tower,
      0.64 - 0.051 * (i + 1),
      0.64 - 0.051 * i,
      0.48,
      i % 2 ? '#bc3130' : '#f3e7db',
      0,
      i * 0.48 + 0.24,
    );
  drum(tower, 0.685, 0.63, 0.13, '#303049', 0, 2.43);
  drum(tower, 0.356, 0.369, 0.595, basic('#ffde7f'), 0, 2.784);
  drum(tower, 0.04, 0.556, 0.318, '#b83928', 0, 3.207);
  ball(tower, 0.084, '#ffce87', 0, 3.42);
  for (let i = 0; i < 8; i++) {
    const frame = group(tower);
    frame.rotation.y = (i * tau) / 8;
    box(frame, [0.03, 0.59, 0.03], '#2c2d43', 0, 2.769, 0.362);
    box(frame, [0.027, 0.27, 0.027], '#282637', 0, 2.6, 0.63);
  }
  hoop(tower, 0.64, 0.024, '#333147', 0, 2.72).rotation.x = Math.PI / 2;
  for (let i = 0; i < 3; i++)
    box(
      tower,
      [0.147, 0.244, 0.072],
      basic('#ffe49e'),
      0,
      0.38 + i * 0.721,
      0.6 - i * 0.077,
    );
  const beam = group(tower, 0, 2.8);
  beam.rotation.z = -0.02;
  const shaft = mesh(
    beam,
    new T.ConeGeometry(1.08, 10, 36, 1, true),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `varying float distanceAlong;
    void main(){ distanceAlong=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying float distanceAlong;void main(){gl_FragColor=vec4(1.,.79,.46,.41*pow(distanceAlong,1.67));}`,
    }),
    -5,
  );
  shaft.rotation.z = -Math.PI / 2;
  glow(tower, '#ffd067', 0, 2.81, 0.5, 1.94, 0.8);
  glow(tower, '#fff8d5', 0, 2.81, 0.56, 0.24, 1.2, 9);
  const boat = sail(w.stage, -3, -1.75, -2, 0.96);
  w.frames.push((t) => {
    beam.rotation.y = 0.15 + t * 0.47;
    boat.rotation.z = 0.07 * Math.sin(t * 1.4);
    boat.position.x = -3 + 0.95 * Math.sin(0.15 * t);
    boat.position.y = -1.75 + 0.026 * Math.cos(t * 1.51);
  });
}

export function dunes(w: World) {
  sky(w, ['#e78056', '#ffcf83', '#ffdd91', '#cb7852'], (ctx, a, b) =>
    halo(ctx, a * 0.57, b * 0.29, b * 0.43, '#fff1a7', 0.87),
  );
  sun(w.stage, '#fff3b2', 2.25, 0.73, 2.12, -10);
  light(w, '#ffd187', '#ffb76e', 2.13);
  ridges(w, ['#eaa35f', '#cf7f4d'], -0.51, 1.37);
  for (const [x, scale] of [
    [-3.89, 1.22],
    [-0.71, 0.84],
    [1.58, 0.54],
  ]) {
    const pyramid = drum(
      w.stage,
      0,
      scale * 3.46,
      scale * 3.14,
      '#d48741',
      x,
      scale * 1.57 - 1.45,
      -6,
      4,
    );
    pyramid.rotation.y = 0.39;
  }
  const wave = (x: number, k: number) =>
    -0.96 -
    0.39 * k +
    0.41 * Math.sin(x * 0.57 + k * 2.6) +
    0.26 * Math.cos(x * 0.286 - k * 3);
  for (const [i, c] of [
    '#ffbf67',
    '#ed9950',
    '#b8552e',
    '#833333',
    '#431d2a',
  ].entries()) {
    strip(
      w.stage,
      228,
      (d, e) => {
        const x = (d - 0.5) * 48;
        return [x, e ? wave(x, i) : -28, -3 + 1.71 * i];
      },
      basic(c),
    );
  }
  const ink = basic('#542332');
  for (let i = 0; i < 5; i++) {
    const camel = group(w.hero);
    camel.scale.setScalar(0.77);
    ball(camel, 0.318, ink, 0, 0.77).scale.set(1.48, 0.78, 0.48);
    ball(camel, 0.222, ink, -0.031, 0.94).scale.set(1.06, 1.12, 0.67);
    pipe(
      camel,
      [
        [0.21, 0.77, 0],
        [0.45, 0.71, 0],
        [0.593, 0.94, 0],
        [0.66, 1.33, 0],
      ],
      0.092,
      ink,
      18,
    );
    ball(camel, 0.108, ink, 0.725, 1.345).scale.set(1.58, 0.9, 0.85);
    drum(camel, 0.014, 0.041, 0.128, ink, 0.638, 1.46, 0, 6).rotation.z = 0.49;
    pipe(
      camel,
      [
        [-0.288, 0.848, 0],
        [-0.464, 0.73, 0],
        [-0.53, 0.367, 0],
      ],
      0.023,
      ink,
      9,
    );
    for (let j = 0; j < 4; j++) {
      const leg = group(
        camel,
        j < 2 ? 0.278 : -0.283,
        0.68,
        ((j % 2) - 0.5) * 0.21,
      );
      pipe(
        leg,
        [
          [0, 0, 0],
          [j < 2 ? -0.03 : -0.087, -0.32, 0],
          [0, -0.66, 0],
          [0.062, -0.686, 0],
        ],
        0.039,
        ink,
        8,
      );
      w.frames.push((t) => {
        leg.rotation.z =
          0.318 *
          Math.sin(2.4 * t + (j === 1 || j === 2 ? Math.PI : 0) + i * 0.963);
      });
    }
    const rider = group(camel, -0.164, 1.04);
    box(rider, [0.19, 0.39, 0.142], ink, 0, 0.14);
    ball(rider, 0.111, ink, 0, 0.392);
    pipe(
      rider,
      [
        [0, 0.235, 0],
        [0.195, 0.14, 0],
        [0.82, 0.23, 0],
      ],
      0.022,
      ink,
      9,
    );
    w.frames.push((t) => {
      const u = ((i * 1.846 + t * 0.274 + 4.187) % 12.9) - 7.82;
      camel.position.set(u, wave(u, 1) - 0.054, -1.25);
      camel.rotation.z =
        Math.atan((wave(u + 0.14, 1) - wave(u - 0.14, 1)) / 0.28) * 0.59;
      rider.position.y = 1.048 + 0.025 * Math.cos(t * 4.8 + i);
    });
  }
}

export function flock(w: World) {
  sky(w, ['#562c62', '#eb7376', '#ffc48d', '#672249'], (ctx, a, b) =>
    halo(ctx, a * 0.48, b * 0.47, b * 0.48, '#ffb557', 0.92),
  );
  sun(w.stage, '#ffdfaa', 2.5, -1.78, 0.87, -12);
  ridges(w, ['#d97271', '#a74e60', '#5c3250'], -0.96, 1.5);
  tide(w, -1.51, '#2d1c3e', '#cf6366', '#ffb970', -0.928, 1.25);
  const r = w.rand;
  // A tapered wing in local flight coordinates. Each bird gets its own banking and flap phase.
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (const sign of [-1, 1]) {
    const offset = vertices.length / 3;
    for (let j = 0; j <= 16; j++) {
      const u = j / 16,
        index = offset + j * 2;
      const h = 0.23 * Math.sin(u * Math.PI) + 0.06 * u;
      vertices.push(
        -u * 0.28 - 0.33 * (1 - u),
        h,
        u * sign,
        -u * 0.28 + 0.32 * Math.pow(1 - u, 0.78),
        h + 0.048,
        u * sign,
      );
      uv.push(u, 0, u, 1);
      if (j < 16)
        indices.push(
          index,
          index + 1,
          index + 2,
          index + 2,
          index + 1,
          index + 3,
        );
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  const mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { time: { value: 0 } },
    vertexShader: `uniform float time;varying float fog;
  void main(){
    vec3 p=position;
    float phase=instanceMatrix[3].z*.77+time*2.92;
    p.y+=uv.x*(.48*sin(phase-uv.x*.64)+.19);
    p.z*=1.-.17*abs(sin(phase));p.x+=.14*uv.x*uv.x;
    vec4 v=modelViewMatrix*instanceMatrix*vec4(p,1.);
    fog=smoothstep(14.,29.,-v.z);gl_Position=projectionMatrix*v;
  }`,
    fragmentShader: `varying float fog;void main(){gl_FragColor=vec4(mix(vec3(.146,.071,.17),vec3(.69,.26,.32),fog),1.);}`,
  });
  const birds = batches(w.hero, geo, mat, 47, (o, i) => {
    const f = i / 47,
      d = i % 2 ? 1 : -1;
    o.position.set(
      0.18 + d * (i < 3 ? i * 1.64 : 0.83 + f * 11 + r()),
      0.8 - Math.min(i, 10) * 0.086 + f * 2.4 + (r() - 0.42) * 1.04,
      -f * 12 + r() * 0.65,
    );
    o.rotation.set(0.34 + r() * 0.28, 1.17 + r() * 0.88, 0.29 * (0.5 - r()));
    o.scale.setScalar(i < 3 ? 0.77 : 0.291 + r() * 0.362);
  });
  w.frames.push((t) => {
    mat.uniforms.time.value = t;
    birds.position.x = 1.023 * Math.sin(t * 0.218);
    birds.rotation.z = 0.053 * Math.sin(t * 0.34);
    birds.position.y = 0.17 * Math.sin(0.52 * t);
  });
}
