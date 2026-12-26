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
  sparks,
  strip,
  sun,
  tide,
} from './studio';

export function koi(w: World) {
  const r = w.rand;
  light(w, '#fffaea', '#c8fffb', 2.79);
  mesh(
    w.stage,
    new T.PlaneGeometry(46, 36),
    shader(
      w,
      `
 void main(){
  vec2 p=pos.xy*.44;
  float a=fbm(p+vec2(.09,.14)*time);
  float b=fbm(1.3*p+vec2(a+.1*time,a-.07*time));
  vec3 c=mix(vec3(.043,.376,.387),vec3(.59,.9,.79),a*.68+b*.47);
  float film=1.-smoothstep(.0,.045,abs(sin((a+b)*9.6)));
  c+=vec3(.52,.96,1.)*.139*film;
  gl_FragColor=vec4(c,1.);
 }`,
    ),
    0,
    0,
    -2,
  );
  for (const [i, [radius, scale, angle]] of [
    [2.05, 1.03, 0.82],
    [1.85, 0.96, 4.37],
    [3.68, 0.657, 2.93],
    [4.73, 0.65, 5.86],
  ].entries()) {
    const fish = group(w.hero);
    fish.scale.setScalar(scale);
    const color = i === 1 ? '#f6cc64' : '#fc5f2c';
    const profile = [
      [0.027, -1.029],
      [0.104, -0.695],
      [0.211, -0.25],
      [0.279, 0.117],
      [0.256, 0.445],
      [0.176, 0.69],
      [0.044, 0.79],
      [0.001, 0.8],
    ];
    const body = new T.LatheGeometry(
      profile.map(([x, y]) => new T.Vector2(x, y)),
      32,
    );
    const pigment = shader(
      w,
      `void main(){
     float a=fbm(pos.xy*6.+vec2(` +
        i +
        `.,0.));
     float scarlet=smoothstep(.49,.519,a)+step(.625,pos.y);
     vec3 c=mix(vec3(.998,.961,.881),vec3(` +
        (i === 1 ? '1.,.601,.056' : '1.,.217,.08') +
        `),min(1.,scarlet));
     c=mix(c,vec3(.103,.164,.2),1.-smoothstep(.28,.303,a));
     c+=.04*sin(58.*pos.y+cos(51.*pos.x));
     gl_FragColor=vec4(c*(.67+.38*n.z),1.);
   }`,
    );
    const torso = mesh(fish, body, pigment);
    torso.scale.z = 0.81;
    const vertex = body.getAttribute('position');
    const original = vertex.clone();
    const tail = group(fish, 0, -0.911);
    const fins = basic('#ffefcf', 0.86);
    for (const side of [-1, 1]) {
      ball(fish, 0.041, basic('#142436'), side * 0.163, 0.645, 0.099, 12);
      ball(fish, 0.014, basic('#ffffff'), side * 0.15, 0.648, 0.139, 8);
      strip(
        tail,
        20,
        (v, e) => [
          side * (0.02 + v * 0.309 + e * 0.117 * Math.sin(v * Math.PI)),
          -v * 0.56 - 0.11 * e * Math.sin(v * Math.PI),
          -0.023 * v,
        ],
        fins,
      );
      strip(
        fish,
        18,
        (v, e) => [
          side * (0.193 + Math.sin(Math.PI * v * 0.86) * (0.294 + 0.05 * e)),
          0.351 - 0.35 * v - e * 0.318 * Math.sin(v * 3.14),
          -0.08 - 0.13 * v,
        ],
        fins,
      );
      pipe(
        fish,
        [
          [side * 0.024, 0.748, 0.052],
          [side * 0.193, 0.824, 0.081],
          [side * 0.23, 0.761, 0.063],
        ],
        0.009,
        color,
        9,
      );
    }
    const shadow = ball(fish, 0.25, basic('#16494c', 0.21), 0.22, -0.26, -0.36);
    shadow.scale.set(1.08, 3.54, 0.04);
    w.frames.push((t) => {
      const a = angle + t * (0.124 + i * 0.026);
      fish.position.set(
        -0.83 + radius * 1.22 * Math.cos(a),
        radius * 0.781 * Math.sin(a) - 0.36,
        -0.39,
      );
      fish.rotation.z = Math.atan2(1.22 * Math.sin(a), 0.781 * Math.cos(a));
      const bend = (y: number) =>
        0.068 * (1 - y) ** 2 * Math.sin(t * 2.67 + 3.11 * y + i) + 0.13 * y * y;
      for (let k = 0; k < vertex.count; k++)
        vertex.setX(k, original.getX(k) + bend(original.getY(k)));
      vertex.needsUpdate = true;
      tail.position.x = bend(-0.911);
      tail.rotation.z = 0.44 * Math.sin(t * 2.67 + i - 2.87);
    });
  }
  for (const [i, [x, y, scale]] of [
    [0.09, -0.43, 0.82],
    [3.51, 1.87, 1.25],
    [-4.25, 1.64, 1],
    [-5.891, -2.26, 1.26],
    [3.72, -2.68, 1.4],
    [-2.81, 2.79, 0.72],
    [-6.5, 1.218, 1.17],
    [-3.31, -4.57, 1.65],
  ].entries()) {
    const g = group(w.hero, x, y, 0.38);
    g.scale.setScalar(scale);
    const pad = mesh(
      g,
      new T.CircleGeometry(0.818, 52, 0.27, tau - 0.51),
      shader(
        w,
        `void main(){
   vec2 p=tc-.5;float a=atan(p.y,p.x);
   vec3 c=mix(vec3(.34,.69,.31),vec3(.015,.40,.25),length(p)*1.93);
   c+=.075*pow(max(0.,cos(a*25.)),18.);
   gl_FragColor=vec4(c,1.);
  }`,
      ),
    );
    pad.rotation.z = i * 1.74;
    if (i % 2 === 0) {
      batches(g, new T.SphereGeometry(0.138, 13, 8), '#ffffff', 21, (o, j) => {
        const a = (j * tau) / 7 + j * 0.12,
          dist = 0.32 - 0.11 * Math.floor(j / 7);
        o.position.set(
          dist * Math.sin(a),
          dist * Math.cos(a),
          0.065 + j * 0.007,
        );
        o.rotation.set(0, 0, -a);
        o.rotateX(0.28 + j * 0.029);
        o.scale.set(1, 1.98 - j * 0.042, 0.41);
        return j < 7 ? '#fa7899' : j < 14 ? '#ffaabc' : '#ffe4d4';
      });
      ball(g, 0.117, basic('#ffc33e'), 0, 0, 0.312);
    }
    w.frames.push((t) => {
      g.position.y = y + 0.058 * Math.sin(0.49 * t + i);
      g.rotation.z = 0.11 * Math.sin(t * 0.27 + i);
    });
  }
  for (let i = 0; i < 7; i++) {
    const ripple = hoop(
      w.stage,
      0.78,
      0.009,
      basic('#e0fff5', 0.51),
      r() * 11 - 6,
      r() * 7 - 4,
      0.146,
    );
    w.frames.push((t) => {
      const v = (i * 0.42 + t * 0.224) % 1;
      ripple.scale.setScalar(0.2 + v);
      (ripple.material as T.MeshBasicMaterial).opacity =
        0.35 * Math.sin(v * Math.PI);
    });
  }
}

function pagoda(p: T.Object3D, count: number, night: boolean) {
  const red = night ? basic('#1c1022') : solid('#ad3827');
  const roof = night ? basic('#211529') : solid('#1b5354');
  const gold = basic(night ? '#f89e52' : '#e8af5b');
  const walls = night ? basic('#352036') : solid('#ffefcc');
  const step = 0.659;
  for (let i = 0; i < count; i++) {
    const g = group(p, 0, i * step);
    g.scale.set(1 - i * 0.095, 1, 1 - i * 0.095);
    box(g, [1.254, 0.52, 1.254], walls, 0, 0.253);
    box(g, [1.57, 0.111, 1.57], red);
    batches(g, new T.BoxGeometry(0.062, 0.515, 0.062), red, 16, (o, j) => {
      const a = (Math.floor(j / 4) * tau) / 4,
        x = ((j % 4) - 1.5) * 0.421;
      o.position.set(
        0.643 * Math.sin(a) + x * Math.cos(a),
        0.25,
        0.643 * Math.cos(a) - x * Math.sin(a),
      );
    });
    if (night) box(g, [1.273, 0.223, 1.278], gold, 0, 0.269);
    const geometry = new T.PlaneGeometry(2.29, 2.29, 18, 18);
    geometry.rotateX(-Math.PI / 2);
    const attr = geometry.getAttribute('position');
    for (let j = 0; j < attr.count; j++) {
      const x = attr.getX(j),
        z = attr.getZ(j),
        d = Math.max(Math.abs(x), Math.abs(z));
      attr.setY(j, 0.43 + 0.396 * (1 - d) ** 2 + 0.134 * (x * z) ** 2);
    }
    geometry.computeVertexNormals();
    roof.side = T.DoubleSide;
    mesh(g, geometry, roof);
  }
  const height = count * step;
  drum(p, 0.021, 0.071, 0.77, roof, 0, height + 0.341);
  ball(p, 0.081, gold, 0, height + 0.664);
  for (let i = 0; i < 3; i++)
    drum(
      p,
      0.117 - i * 0.018,
      0.142 - i * 0.018,
      0.054,
      gold,
      0,
      height + 0.192 + i * 0.115,
    );
}

export function lantern(w: World) {
  sky(w, ['#0e1233', '#632441', '#ee7138'], (ctx, a, b) =>
    halo(ctx, 0.55 * a, 0.86 * b, b * 0.48, '#ff8d34', 0.77),
  );
  stars(w, 1350);
  ridges(w, ['#62213a', '#321730'], -2.98, 1.51);
  for (let i = 0; i < 2; i++) {
    const house = group(w.stage, i ? 4.87 : -5.76, -6.26, -2.76);
    house.scale.setScalar(i ? 1.21 : 1.455);
    house.rotation.y = i ? 0.34 : -0.59;
    pagoda(house, i ? 3 : 5, true);
  }
  const r = w.rand;
  const paper = shader(
    w,
    `void main(){
   float d=tc.y;
   vec3 c=mix(vec3(1.,.19,.045),vec3(1.,.915,.41),pow(1.-d,2.));
   c+=.07*cos(tc.x*50.26)*(.54+d);
   c+=.06*noise(tc*108.);
   c*=.57+.44*abs(n.z);c+=.03*sin(time*3.+pos.x);
   gl_FragColor=vec4(c,1.);
 }`,
    { side: T.DoubleSide },
  );
  const profile = [
    [0.265, -0.46],
    [0.399, -0.31],
    [0.421, 0.369],
    [0.317, 0.515],
    [0, 0.515],
  ];
  const shell = new T.LatheGeometry(
    profile.map(([a, b]) => new T.Vector2(a, b)),
    8,
  );
  const many = new T.InstancedMesh(shell, paper, 72);
  w.hero.add(many);
  many.frustumCulled = false;
  const rim = new T.InstancedMesh(
    new T.TorusGeometry(0.263, 0.022, 4, 18),
    basic('#833223'),
    72,
  );
  w.hero.add(rim);
  rim.frustumCulled = false;
  const locs = Array.from({ length: 72 }, (_, i) =>
    i < 4
      ? [
          [-0.47, 0.07, 0, 1.57],
          [2.475, 1.746, -2, 0.854],
          [-3.05, 1.36, -2.93, 0.701],
          [1.976, -1.92, -1.05, 1.128],
        ][i]
      : [
          (r() - 0.6) * 27,
          (r() - 0.51) * 14,
          -r() * 9 - 4,
          r() * 0.596 + 0.123,
        ],
  );
  const fires = locs
    .slice(0, 15)
    .map(() => glow(w.hero, '#ff9e33', 0, 0, 0, 1, 0.88));
  const temp = new T.Object3D();
  w.frames.push((t) => {
    locs.forEach(([x, y, z, s], i) => {
      temp.position.set(
        x + 0.346 * Math.sin(t * 0.27 + i),
        ((y + 7 + t * (0.18 + s * 0.066)) % 14) - 7,
        z,
      );
      temp.rotation.set(
        0.198,
        0.393 * Math.sin(t * 0.225 + i),
        0.133 * Math.sin(t * 0.31 + i * 21),
      );
      temp.scale.setScalar(s);
      temp.updateMatrix();
      many.setMatrixAt(i, temp.matrix);
      temp.translateY(-0.45);
      temp.rotateX(Math.PI / 2);
      temp.updateMatrix();
      rim.setMatrixAt(i, temp.matrix);
      if (fires[i]) {
        fires[i].position.copy(temp.position);
        fires[i].scale.setScalar(s * 1.477);
      }
    });
    many.instanceMatrix.needsUpdate = true;
    rim.instanceMatrix.needsUpdate = true;
  });
}
function leafShape() {
  const path = new T.Shape();
  path.moveTo(0, 0);
  path.bezierCurveTo(0.39, 0.173, 0.68, 0.022, 1, -0.29);
  path.bezierCurveTo(0.641, -0.14, 0.432, -0.14, 0, 0);
  return new T.ShapeGeometry(path, 8);
}

export function bamboo(w: World) {
  const r = w.rand;
  sky(w, ['#e5eddc', '#faf6e6', '#c1dace'], (ctx, a, b) => {
    ctx.fillStyle = '#dbd3b8';
    ctx.globalAlpha = 0.21;
    for (let i = 0; i < 36000; i++) ctx.fillRect(r() * a, r() * b, 1.17, 1.6);
  });
  sun(w.stage, '#e18663', 1.478, -1.28, 1.43, -7.8);
  ridges(w, ['#dce6d5', '#c2dcca'], -2.68, 2.57, 0.12);
  const leaf = leafShape();
  const ink = ['#acc9af', '#81a98e', '#467f67', '#255e49', '#153f36'];
  for (let i = 0; i < 15; i++) {
    const depth = Math.floor(i / 3);
    const x =
      i === 14 ? 3.42 : i === 13 ? -4.81 : i === 12 ? 1.307 : (r() - 0.53) * 24;
    const g = group(w.hero, x, 0, -7 + depth * 1.87);
    const lean = i % 2 ? -0.16 : 0.24;
    const stalk = basic(ink[depth]);
    const width = (0.081 + depth * 0.024) * (0.65 + r() * 0.44);
    const step = 1.665 + r() * 0.682;
    batches(
      g,
      new T.CylinderGeometry(width * 0.913, width, step - 0.065, 8),
      stalk,
      10,
      (o, j) => {
        o.position.y = (j - 5) * step;
      },
    );
    batches(
      g,
      new T.CylinderGeometry(width * 1.073, width * 1.116, 0.061, 8),
      stalk,
      10,
      (o, j) => {
        o.position.y = (j - 5.5) * step;
      },
    );
    const offsets: Array<[number, number, number, number]> = [];
    const stems: number[] = [];
    for (let j = 0; j < 6; j++) {
      const y = (j - 2.5) * step,
        side = (j + i) % 2 ? 1 : -1;
      const extent = (0.88 + r() * 1.076) * side;

      for (let b = 0; b < 3; b++) {
        const rise = 0.25 + r() * 0.799,
          origin = extent * b * 0.308;
        const dx = extent * 0.62;
        stems.push(origin, y + 0.4 * b * 0.308, 0, origin + dx, y + rise, 0);
        for (let k = 0; k < 6; k++) {
          const u = 0.12 + (0.87 * k) / 6;
          offsets.push([
            origin + dx * u,
            y + 0.4 * b * 0.308 * (1 - u) + rise * u,
            (r() - 0.47) * 1.73,
            side * (0.4 + r() * 0.7),
          ]);
        }
      }
    }
    const geom = new T.BufferGeometry();
    geom.setAttribute('position', new T.Float32BufferAttribute(stems, 3));
    g.add(
      new T.LineSegments(geom, new T.LineBasicMaterial({ color: ink[depth] })),
    );
    const leaves = batches(g, leaf, stalk, offsets.length, (o, j) => {
      const [x, y, turn, s] = offsets[j];
      o.position.set(x, y, 0.03);
      o.rotation.z = s > 0 ? turn : Math.PI - turn;
      o.scale.set(Math.abs(s), Math.abs(s) * 0.671, 1);
    });
    w.frames.push((t) => {
      g.rotation.z = lean + 0.018 * Math.sin(t * 0.61 + i);
      leaves.rotation.z = 0.009 * Math.sin(t * 1.226 + i);
    });
  }
}

export function temple(w: World) {
  sky(w, ['#99cbd0', '#f2f4db', '#eee7ce', '#c6d8c3'], (ctx, a, b) =>
    halo(ctx, a * 0.43, b * 0.32, b * 0.46, '#fff3d3', 0.78),
  );
  light(w, '#ffedc7', '#c8eff7', 2.68);
  sun(w.stage, '#ec9671', 1.77, -3.89, 2.377, -7.2);
  ridges(w, ['#adc9bb', '#86b6af', '#699f97', '#397579'], -0.366, 3.2, 0.27);
  const g = group(w.hero, 0.598, -1.294, -0.6);
  g.rotation.y = -0.438;
  pagoda(g, 5, false);
  const r = w.rand;
  const cliff = solid('#476a64');
  cliff.flatShading = true;
  batches(g, new T.CylinderGeometry(0.572, 0.88, 1, 6), cliff, 86, (o, i) => {
    const d = r() * 4.26;
    const x = d * Math.sin(i * 2.4),
      z = 0.65 * d * Math.cos(i * 2.4);
    const h = 9.39 - 0.251 * d * d + r() * 0.499;
    o.position.set(x, h / 2 - 9.6, z);
    o.scale.set(1, h, 1);
    o.rotation.y = r();
  });
  batches(g, new T.ConeGeometry(0.271, 0.967, 8), '#ffffff', 97, (o, i) => {
    const a = (tau * i) / 97,
      d = 1.55 + r() * 2.31;
    o.position.set(
      d * Math.sin(a),
      -0.24 * d * d + 0.19,
      d * 0.6 * Math.cos(a),
    );
    o.scale.setScalar(0.43 + r() * 0.991);
    return i % 2 ? '#1e544d' : '#2d7262';
  });
  const cloud = texture(512, 128, (ctx, a, b) => {
    for (let i = 0; i < 37; i++)
      halo(
        ctx,
        a * (r() * 0.75 + 0.13),
        b * (r() * 0.263 + 0.4),
        r() * 26 + 19,
        '#f9f6e6',
        0.567,
      );
  });
  for (let i = 0; i < 15; i++) {
    const veil = mesh(
      w.stage,
      new T.PlaneGeometry(15, 1.22),
      new T.MeshBasicMaterial({
        map: cloud,
        transparent: true,
        depthWrite: false,
      }),
      0,
      r() * 4 - 4,
      (i % 4) * 3 - 6,
    );
    const x = (r() - 0.61) * 21;
    w.frames.push((t) => {
      veil.position.x = x + 1.87 * Math.sin(i + t * 0.112);
    });
  }
}

export function festival(w: World) {
  sky(w, ['#080929', '#252454', '#753778']);
  stars(w, 1300);
  tide(w, -2.38, '#0e102d', '#4c3262', '#ff92b6', 0, 0.91);
  const r = w.rand;
  batches(w.stage, new T.BoxGeometry(1, 1, 1), basic('#181733'), 130, (o) => {
    o.position.set((r() - 0.58) * 36, -2.47, -5 - r() * 2.14);
    o.scale.set(0.21 + r() * 0.731, 0.23 + r() * 1.81, 0.415);
  });
  sparks(w, w.stage, 460, () => [
    [(r() - 0.58) * 34, -2.352 + r() * 0.223, -4.05],
    r() > 0.5 ? '#fe9751' : '#a3b9ff',
    1.1 + r() * 4.8,
  ]);
  const colors = [
    '#f5aa55',
    '#ff478a',
    '#58ffee',
    '#b098ff',
    '#ffc579',
    '#ff7999',
  ];
  const bursts = [
    [-0.396, 0.851, 0, 1.542, 0.12],
    [-3.682, -0.05, -1, 0.926, 0.067],
    [2.75, 0.119, -0.552, 1.258, 0.211],
    [0.96, 2.54, -3, 0.9, 0.678],
    [-1.37, -0.44, -1.22, 1.086, 0.421],
    [-5.24, 1.28, -2.58, 1.276, 0.803],
  ];
  for (const [i, [x, y, z, s, offset]] of bursts.entries()) {
    const burst = group(w.hero, x, y, z);
    burst.scale.setScalar(s);
    const arms = Array.from(
      { length: Math.round(92 + 68 * w.particles) },
      (_, j) => {
        const a = j * 2.401,
          h = 1 - 2 * r(),
          k = Math.sqrt(1 - h * h) * (r() * 0.33 + 0.78);
        return [Math.cos(a) * k, Math.sin(a) * k, h];
      },
    );
    sparks(
      w,
      burst,
      arms.length * 15,
      (j) => {
        const [a, b, c] = arms[Math.floor(j / 15)],
          v = (j % 15) / 15;
        return [
          [a, b, c],
          j % 15 === 0 ? '#fff6c4' : colors[i],
          6.24 - v * 3.87,
        ];
      },
      `float age=fract(time*.22+` +
        offset +
        `);
    float tail=(6.24-size)/3.87;
    float t=age*2.7-tail*.22;
    float dt=max(t,0.);
    q*=1.29*(1.-exp(-dt*2.44));q.y-=.55*dt*dt;
    ink*=step(.0,t)*(1.-smoothstep(.62,1.57,dt))*(1.4-.84*tail);
    ink*=.86+.24*sin(28.*time+seed*46.);
    if(age>.8){q=vec3(.012*sin(time*7.),(age-1.)*15.-tail*.49,.1);ink=tint*(1.-tail);}
   `,
    );
    const light = glow(burst, colors[i], 0, 0, 0, 2.93, 0.246);
    w.frames.push((t) => {
      const age = (t * 0.22 + offset) % 1;
      light.material.opacity = Math.exp(-age * 6) * 0.687;
    });
  }
}

export function tea(w: World) {
  sky(w, ['#beded6', '#fcf6e2', '#eed8b5']);
  light(w, '#fff1db', '#c8ede4', 2.17);
  const table = shader(
    w,
    `void main(){
  float fiber=noise(vec2(pos.x*.73,pos.y*39.+2.*noise(pos.xy)));
  gl_FragColor=vec4(mix(vec3(.659,.486,.343),vec3(.924,.787,.586),fiber*.44+.39),1.);
 }`,
  );
  mesh(
    w.stage,
    new T.PlaneGeometry(50, 24, 10, 10),
    table,
    0,
    -2.217,
    -3,
  ).rotation.x = -Math.PI / 2;
  const g = group(w.hero, -0.326, -1.52);
  g.rotation.x = 0.279;
  const map = texture(1024, 512, (ctx, a, b) => {
    ctx.fillStyle = '#c5e2d7';
    ctx.fillRect(0, 0, a, b);
    ctx.strokeStyle = '#2d736b';
    ctx.lineWidth = 4;
    for (const v of [38, 51, 399, 412]) {
      ctx.beginPath();
      ctx.moveTo(0, v);
      ctx.lineTo(a, v);
      ctx.stroke();
    }
    for (let i = 0; i < 16; i++) {
      ctx.save();
      ctx.translate(i * 64 + 32, 228);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, 28, 93, 0, 0, tau);
      ctx.stroke();
      for (let j = 0; j < 6; j++) {
        ctx.beginPath();
        ctx.moveTo(0, 79 - j * 21);
        ctx.quadraticCurveTo(j % 2 ? 32 : -32, 54 - j * 21, 0, 21 - j * 21);
        ctx.stroke();
      }
      ctx.restore();
    }
  });
  const ceramic = solid('#afdad0', 0.082, 0.16);
  drum(g, 2.01, 1.77, 0.093, ceramic, 0, 0.028, 0, 88);
  hoop(g, 2.015, 0.048, '#d6a15a', 0, 0.109).rotation.x = Math.PI / 2;
  const cup = new T.LatheGeometry(
    [
      [0.52, 0.11],
      [0.581, 0.19],
      [0.62, 0.25],
      [0.952, 0.412],
      [1.212, 0.587],
      [1.385, 0.961],
      [1.506, 1.52],
    ].map(([a, b]) => new T.Vector2(a, b)),
    96,
  );
  const glaze = new T.MeshStandardMaterial({
    roughness: 0.19,
    map,
    side: T.DoubleSide,
  });
  mesh(g, cup, glaze);
  hoop(g, 1.51, 0.039, '#d5ac67', 0, 1.526).rotation.x = Math.PI / 2;
  const tea = shader(
    w,
    `void main(){
  float r=length(tc-.5);
  float v=sin(42.*r-time*1.79)*.08;
  vec2 q=pos.xy+.065*vec2(v,sin(time*.6+pos.y*5.));
  float pane=step(.05,fract(q.x*2.68))*step(.06,fract(q.y*2.687))*smoothstep(.2,.98,q.x-q.y*.52);
  vec3 c=mix(vec3(.35,.173,.034),vec3(.94,.63,.132),r*1.48+v);
  gl_FragColor=vec4(c+vec3(.59,.65,.677)*pane*.79,1.);
 }`,
  );
  mesh(g, new T.CircleGeometry(1.464, 96), tea, 0, 1.386).rotation.x =
    -Math.PI / 2;
  const leaf = leafShape(),
    green = basic('#326838');
  for (let i = 0; i < 8; i++) {
    const blade = mesh(
      g,
      leaf,
      green,
      Math.sin(i * 7.77) * 0.74,
      1.39,
      Math.cos(i * 7.77) * 0.676,
    );
    blade.scale.setScalar(0.518);
    blade.rotation.x = -Math.PI / 2;
    w.frames.push((t) => {
      blade.rotation.z = i * 0.792 + 0.14 * Math.sin(t * 0.412 + i);
    });
  }
  const steam = shader(
    w,
    `void main(){
  float u=tc.y;
  vec2 p=vec2(pos.x*.79-u*.2,u*3.4-time*.284);
  float ribbon=abs(pos.x-u*(.34+sin(u*6.-.79*time)*.358)-.84*(fbm(p)-.49));
  float a=.38*exp(-ribbon*4.)+.3*exp(-abs(ribbon-.18)*13.);
  gl_FragColor=vec4(1.,1.,.98,1.52*a*(1.-u)*smoothstep(.0,.126,u));
 }`,
    { transparent: true, depthWrite: false },
  );
  mesh(g, new T.PlaneGeometry(4.3, 3.63), steam, 0, 3.101);
  for (const side of [-1, 1]) {
    const stem = group(w.stage, side * 4.31, -2.32, -0.458);
    stem.rotation.z = -0.41 * side;
    pipe(
      stem,
      [
        [0, 0, 0],
        [0, 1.7, 0],
        [side * 0.31, 4.896, 0],
      ],
      0.024,
      '#3a763a',
    );
    for (let i = 0; i < 13; i++) {
      const blade = mesh(
        stem,
        leaf,
        basic(i % 2 ? '#407d5c' : '#719d59'),
        0,
        0.58 + i * 0.26,
        0,
      );
      blade.rotation.z = i % 2 ? 0.513 : 2.64;
      blade.scale.setScalar(1.344);
    }
    w.frames.push((t) => {
      stem.rotation.z = -0.41 * side + 0.041 * Math.sin(t * 0.46 + side);
    });
  }
}
