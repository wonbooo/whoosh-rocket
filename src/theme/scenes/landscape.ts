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
function ridge(
  w: World,
  c: string,
  y: number,
  z: number,
  peaks: number,
  amplitude: number,
  ink = false,
) {
  const heights: number[] = [];
  let a = 0.4;
  const r = w.rand,
    phase = r() * 45;
  const steps = ink ? 740 : 230;
  const shape = new T.Shape();
  shape.moveTo(-32, -20);
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * 50 - 32;
    a = a * 0.87 + (r() - 0.5) * 0.14;
    const v = peaks * x + phase;
    const h =
      y +
      (Math.sin(v * 0.61) * 0.34 +
        Math.sin(v * 0.95) * 0.28 +
        Math.sin(v * 1.78) * 0.16 +
        Math.sin(v * 4.84) * 0.054 +
        a) *
        amplitude;
    heights.push(h);
    shape.lineTo(x, h);
  }
  shape.lineTo(18, -20);
  shape.closePath();
  const g = mesh(w.stage, new T.ShapeGeometry(shape), basic(c), 0, 0, z);
  if (ink) {
    const points: number[] = [];
    for (let i = 0; i < steps; i++) {
      const x = (i / steps) * 50 - 32,
        h = heights[i];
      for (let n = 0; n < 7; n++) {
        const j = r() * 0.3;
        points.push(
          x,
          h - j,
          z + 0.008,
          x + (r() - 0.5) * 0.24,
          h - 0.32 - j - r() * 0.75,
          z + 0.01,
        );
      }
    }
    strokes(w.stage, points, '#e4eadc', 0.105, true);
  }
  w.frames.push((t, x) => {
    g.position.x = x * (0.13 + 0.01 * z) + 0.023 * Math.sin(t * 0.1 + phase);
  });
}
export function lake(
  w: World,
  mode: 'aurora' | 'port' | 'ink' | 'sakura' | 'forest',
) {
  const palettes = {
    aurora: ['#061625', '#28978b', '#5c649e'],
    port: ['#130d33', '#e34eaf', '#4278ef'],
    ink: ['#eaf0e3', '#ea8055', '#829f94'],
    sakura: ['#f8dde3', '#fff7ed', '#eca2be'],
    forest: ['#081c1f', '#5aa990', '#41757d'],
  };
  const [base, c1, c2] = palettes[mode];
  const convert = (hex: string) => new T.Color(hex).convertLinearToSRGB();
  const surface = mesh(
    w.stage,
    new T.PlaneGeometry(56, 14),
    shader(
      w,
      `
 uniform vec3 water; uniform vec3 left; uniform vec3 right;uniform float type;
 void main(){
 float depth=1.-tc.y;
 vec2 p=pos.xy;
 float ripples=noise(vec2(p.x*2.+time*.36,p.y*95.-time*.85));
 float wave=sin(p.y*(63.-depth*32.)+time*1.12+p.x*1.53+noise(p*vec2(4.,17.))*3.2)*(.36+.61*ripples);
 float offset=(ripples-.5)*(.55+depth*5.)+.08*wave;
 float u=p.x+offset;
 float lamp=exp(-abs(u-.86)*1.66);
 float ref=pow(noise(vec2(u*1.67,0.)),2.);
 vec3 reflection=mix(right,left,.5+.5*sin(u*2.+time*.37));
 float mask=.4*ref+lamp*.4;
 if(type==1.)mask=.27+noise(vec2(u*1.5+time*.18,3.))*.67;
 if(type==2.)mask=.34*lamp+ref*.16;
 if(type==3.)mask=.2+pow(noise(vec2(u*2.8,23.)),4.)*1.8;
 float sparkle=pow(max(.0,ripples*.77+wave*.23),3.);
 float amount=(.52+ripples*.43+sparkle*1.4)*exp(-depth*9.);
 vec3 color=mix(water,reflection,clamp(amount*mask,0.,.97))+.065*wave*exp(-depth*6.);
 gl_FragColor=vec4(color,1.);
 }`,
      {
        uniforms: {
          water: { value: convert(base) },
          left: { value: convert(c1) },
          right: { value: convert(c2) },
          type: {
            value:
              mode === 'aurora'
                ? 1
                : mode === 'ink'
                  ? 2
                  : mode === 'port'
                    ? 3
                    : 0,
          },
        },
      },
    ),
    0,
    -8.04,
    0,
  );
  surface.renderOrder = 1;
}
function cloud(
  w: World,
  x: number,
  y: number,
  z: number,
  size: number,
  ink = false,
) {
  const map = texture(512, 160, (c, a, b) => {
    for (let i = 0; i < 60; i++) {
      const u = w.rand() - 0.5;
      halo(
        c,
        a / 2 + u * 405,
        b * 0.5 + 14 * w.rand(),
        20 + (1 - Math.abs(u) * 1.88) * 55,
        ink ? '#f9f8e9' : '#fdfdff',
        0.15,
      );
    }
  });
  const puff = new T.Sprite(
    new T.SpriteMaterial({
      map,
      depthWrite: false,
      opacity: ink ? 0.54 : 0.78,
    }),
  );
  puff.position.set(x, y, z);
  puff.scale.set(size, size * 0.28, 1);
  w.stage.add(puff);
  w.frames.push((t, mx) => {
    puff.position.x = x + Math.sin(t * 0.1 + x) * 0.46 + mx * 0.23;
  });
}
function sun(
  w: World,
  x: number,
  y: number,
  z: number,
  r: number,
  color: string,
  glare: string,
) {
  mesh(w.stage, new T.CircleGeometry(r, 64), basic(color), x, y, z);
  glow(
    w.stage,
    glare,
    x,
    y,
    z - 0.05,
    r * 6.7,
    0.57,
    1,
    !w.sky.dark ? false : true,
  );
}
function birds(w: World, count: number) {
  const flock = group(w.stage);
  for (let i = 0; i < count; i++) {
    const positions = [
      -0.12, 0.045, 0, -0.05, 0.04, 0, 0, 0, 0, 0.07, 0.043, 0, 0.127, 0.043, 0,
    ];
    const bird = strokes(flock, positions, '#132c2b', 0.96);
    const a = bird.geometry.getAttribute('position');
    const size = 0.68 + w.rand() * 0.54;
    bird.scale.setScalar(size);
    bird.position.set(
      -i * 0.36,
      Math.sin(i * 1.7) * 0.11 + Math.abs(i - 3) * 0.085,
      0,
    );
    w.frames.push((t) => {
      const flap = 0.03 + 0.06 * Math.sin(2.6 * t + i);
      a.setY(0, flap);
      a.setY(4, flap);
      a.setY(1, flap * 0.5 + 0.018);
      a.setY(3, flap * 0.5 + 0.018);
      a.needsUpdate = true;
    });
  }
  w.frames.push((t) => {
    flock.position.set(
      -0.4 + Math.sin(t * 0.084) * 1.46,
      0.92 + 0.095 * Math.cos(t * 0.33),
      0.26,
    );
  });
}
export function ink(w: World) {
  sky(w, ['#f4f0e1', '#f8f4e9', '#dde8df'], (c, a, b) => {
    const rand = w.rand;
    for (let i = 0; i < 38000; i++) {
      c.fillStyle = 'rgba(71,57,33,.055)';
      c.fillRect(rand() * a, rand() * b, 1 + rand() * 2, 1);
    }
  });
  sun(w, 1.47, 1.94, -10, 0.87, '#c86649', '#efa882');
  for (let i = 0; i < 6; i++) {
    const y = 0.28 - 0.243 * i;
    ridge(
      w,
      ['#c6d4c7', '#adbfaf', '#88a898', '#719585', '#4c746d', '#274f4e'][i],
      y,
      -8 + i * 1.46,
      0.77 + i * 0.114,
      1.46 - 0.078 * i,
      true,
    );
    cloud(
      w,
      (i % 2 === 0 ? 2 : -2) + w.rand(),
      y + 0.03,
      -7.65 + i * 1.46,
      9.8,
      true,
    );
  }
  lake(w, 'ink');
  const boat = group(w.hero, 0, -1.28, 1);
  const hull = new T.Shape();
  hull.moveTo(-0.7, 0.09);
  hull.quadraticCurveTo(0, -0.045, 0.67, 0.12);
  hull.lineTo(0.52, -0.07);
  hull.lineTo(-0.45, -0.07);
  hull.closePath();
  mesh(
    boat,
    new T.ExtrudeGeometry(hull, { depth: 0.14, bevelEnabled: false }),
    basic('#393c32'),
  );
  mesh(
    boat,
    new T.BoxGeometry(0.018, 0.86, 0.016),
    basic('#765d40'),
    0,
    0.4,
    0,
  );
  const sail = new T.Shape();
  sail.moveTo(0.035, 0.8);
  sail.quadraticCurveTo(0.47, 0.44, 0.42, 0.11);
  sail.lineTo(0.035, 0.085);
  sail.closePath();
  mesh(boat, new T.ShapeGeometry(sail), basic('#a64c37'), 0, 0, 0.06);
  mesh(
    boat,
    new T.SphereGeometry(0.05, 12, 9),
    basic('#252825'),
    -0.29,
    0.17,
    0,
  );
  mesh(
    boat,
    new T.ConeGeometry(0.082, 0.16, 6),
    basic('#543d3c'),
    -0.29,
    0.075,
    0,
  );
  for (let i = 0; i < 8; i++)
    strokes(
      boat,
      [
        -0.77 - w.rand() * 0.4,
        -i * 0.028 - 0.09,
        0,
        0.45 + w.rand() * 0.4,
        -0.09 - i * 0.028,
        0,
      ],
      '#51615b',
      0.13,
    );
  w.frames.push((t) => {
    boat.position.x = 0.63 + Math.sin(t * 0.12) * 0.48;
    boat.rotation.z = 0.026 * Math.sin(t * 1.46);
  });
  birds(w, 7);
}
function peak(
  w: World,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
) {
  const positions: number[] = [],
    colors: number[] = [],
    cols = 14,
    levels = 10;
  const points: T.Vector3[][] = [];
  const r = w.rand;
  for (let n = 0; n <= levels; n++) {
    const band = [];
    const scale = n / levels;
    for (let i = 0; i < cols; i++) {
      const a = tau * (i / cols + 0.022 * r()),
        radius = scale * (0.77 + 0.34 * r()) * width;
      band.push(
        new T.Vector3(
          Math.cos(a) * radius + scale * 0.44,
          height * (1 - scale) + (r() - 0.5) * scale * 0.52,
          Math.sin(a) * radius * 0.65,
        ),
      );
    }
    points.push(band);
  }
  function face(a: T.Vector3, b: T.Vector3, c: T.Vector3) {
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const strength = new T.Vector3(-0.84, 0.2, 0.57).dot(normal);
    const snow = Math.min(a.y, b.y, c.y) > height * (0.47 + r() * 0.27);
    const color = new T.Color(
      (snow
        ? ['#7dadd7', '#b8ddf7', '#e9f8ff', '#ffffff']
        : ['#315b92', '#5187bf', '#699bd0', '#a9cff0'])[
        Math.max(0, Math.min(3, Math.floor((strength + 1) * 2)))
      ],
    );
    for (const p of [a, b, c]) {
      positions.push(...p.toArray());
      colors.push(...color.toArray());
    }
  }
  for (let i = 0; i < levels; i++)
    for (let j = 0; j < cols; j++) {
      const k = (j + 1) % cols;
      const a = points[i][j],
        b = points[i + 1][j],
        c = points[i + 1][k],
        d = points[i][k];
      face(a, c, b);
      if (i) face(a, d, c);
    }
  const geom = new T.BufferGeometry();
  geom.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  mesh(
    w.stage,
    geom,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
    x,
    y,
    z,
  );
}
export function summit(w: World) {
  sky(w, ['#8cc4ec', '#d5eeff', '#f8fcfd', '#b0d0ef']);
  sun(w, -2.82, 1.85, -8, 0.65, '#fffcef', '#ffefbc');
  ridge(w, '#bad8f3', -0.21, -10, 1.5, 2.48);
  ridge(w, '#9bc7e8', -0.68, -8, 2, 2.1);
  for (let i = 0; i < 11; i++)
    peak(
      w,
      (i - 7) * 2.23,
      -3.8,
      -6 + w.rand() * 1.2,
      3 + w.rand(),
      3.38 + w.rand() * 1.65,
    );
  peak(w, 2.24, -3.5, -1.9, 3.65, 4.62);
  peak(w, -1.81, -3.5, -1.42, 3.61, 4.42);
  peak(w, 0.09, -3.5, -0.6, 3.73, 5.27);
  ridge(w, '#4886b2', -2.29, 0.9, 0.74, 1.45);
  for (let i = 0; i < 15; i++)
    cloud(
      w,
      (i - 9) * 1.9,
      -0.98 - w.rand() * 1.4,
      1.8 + w.rand() * 1.2,
      4.8 + w.rand() * 6,
    );
  for (let i = 0; i < 5; i++) cloud(w, i * 4 - 11, 0.49 + w.rand(), -3, 5.86);
  stars(w, 310, true, '#ffffff');
}
export function aurora(w: World) {
  sky(w, ['#040d25', '#114250', '#092135'], (c, a, b) =>
    halo(c, a * 0.76, b * 0.27, 410, '#307576', 0.62),
  );
  stars(w, 1750);
  const front = shader(
    w,
    `
 void main(){
 float x=pos.x;float y=pos.y;
 vec3 light=vec3(0.);
 for(int i=0;i<3;i++){
  float k=float(i);
  float u=x+.27*sin(x*.5+time*.23)+.06*time;
  float edge=.89*sin(u*.74+k*.67+time*.13)+.31*sin(u*1.24-time*.21)+.06*sin(u*3.3+k)+k*.35;
  float d=y-edge+.24;
  float rays=.4+.42*noise(vec2(u*42.+.22*time,k))+.18*sin(u*94.);
  float a=smoothstep(-.19,.17,d)*exp(-max(0.,d)*1.32);
  vec3 color=mix(vec3(.04,1.,.67),vec3(.47,.32,.96),smoothstep(.17,2.,d+k*.23));
  light+=color*(.55+.38*sin(u*.55+time*.18+k))*rays*a;
 }
 gl_FragColor=vec4(light,1.);
 }`,
    { transparent: true, depthWrite: false, blending: T.AdditiveBlending },
  );
  mesh(w.stage, new T.PlaneGeometry(54, 22), front, 0, 0, -6);
  for (let i = 0; i < 4; i++)
    ridge(
      w,
      ['#34707e', '#205366', '#163049', '#0a2330'][i],
      -0.72 - i * 0.15,
      -4 + i,
      0.83 + i * 0.13,
      0.91 - i * 0.1,
    );
  lake(w, 'aurora');
  for (let i = 0; i < 17; i++) {
    const x = w.rand() * 15 - 10;
    mesh(
      w.stage,
      new T.DodecahedronGeometry(0.12 + w.rand() * 0.22),
      basic('#5d939e'),
      x,
      -1.38 - w.rand(),
      0.48,
    ).scale.set(2, 0.21, 1);
  }
}
