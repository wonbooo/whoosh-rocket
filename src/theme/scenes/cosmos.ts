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
  strokes,
  tau,
  type World,
} from './shared';

function starry(w: World, skyColor: string, nebula: string, cloud: string) {
  sky(w, [skyColor, w.sky.bg, '#030713'], (ctx, width, height) => {
    const r = w.rand;
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 95; i++) {
      const a = r(),
        x = a * width,
        y = (0.62 - 0.42 * a) * height + (r() - 0.5) * 340;
      halo(
        ctx,
        x,
        y,
        60 + r() * 240,
        r() > 0.5 ? nebula : cloud,
        0.024 + r() * 0.09,
      );
    }
    for (let i = 0; i < Math.floor(1100 * w.particles); i++) {
      const a = r() * width,
        b = r() * height;
      ctx.globalAlpha = r() * 0.72;
      ctx.fillStyle = '#def2ff';
      ctx.fillRect(a, b, 1.15, 1.15);
      if (i % 85 === 0) {
        halo(ctx, a, b, 13, '#b0dbff', 0.45);
        ctx.fillRect(a - 3, b, 7, 0.5);
        ctx.fillRect(a, b - 3, 0.5, 7);
      }
    }
  });
  stars(w, 1300);
}
function rocket(w: World) {
  const ship = group(w.hero);
  const shell = solid('#f3fafb', 0.3, 0.3),
    body = solid('#fc6949', 0.23, 0.45);
  shell.emissive.set('#a7bcd4');
  body.emissive.set('#bd3422');
  const profile = [
    [0, -0.6],
    [0.19, -0.59],
    [0.26, -0.18],
    [0.25, 0.25],
    [0.18, 0.52],
    [0, 0.82],
  ];
  mesh(
    ship,
    new T.LatheGeometry(
      profile.map((v) => new T.Vector2(...v)),
      28,
    ),
    shell,
  );
  mesh(ship, new T.ConeGeometry(0.195, 0.34, 28), body, 0, 0.68);
  const lens = mesh(
    ship,
    new T.SphereGeometry(0.135, 20, 14),
    basic('#145489'),
    0,
    0.11,
    0.22,
  );
  lens.scale.z = 0.35;
  mesh(
    ship,
    new T.TorusGeometry(0.13, 0.025, 6, 32),
    solid('#60e5fc'),
    0,
    0.11,
    0.235,
  );
  mesh(
    ship,
    new T.CylinderGeometry(0.185, 0.235, 0.14, 24),
    solid('#69889d', 0.63),
    0,
    -0.61,
  );
  for (const dir of [-1, 1]) {
    const fin = mesh(
      ship,
      new T.ConeGeometry(0.165, 0.58, 4),
      body,
      0.27 * dir,
      -0.37,
      0,
    );
    fin.rotation.z = 0.35 * dir;
    fin.scale.z = 0.4;
  }
  const flame = mesh(
    ship,
    new T.ConeGeometry(0.115, 0.77, 16),
    basic('#ffe592'),
    0,
    -1,
    0,
  );
  flame.rotation.z = Math.PI;
  const tail = glow(ship, '#ffb44c', 0, -0.87, 0, 1.44, 1, 0.75);
  ship.scale.setScalar(0.436);
  w.frames.push((t) => {
    const a = 2.57 - t * 0.19,
      r = 3.5;
    ship.position.set(
      r * Math.cos(a),
      Math.sin(a) * 1.19 + 0.32 * Math.cos(a),
      Math.sin(a) * 1.48,
    );
    const dx = r * Math.sin(a),
      dy = -1.19 * Math.cos(a) + 0.32 * Math.sin(a);
    ship.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
    flame.scale.y = 0.82 + 0.15 * Math.sin(t * 39);
    tail.material.opacity = 0.75 + 0.13 * Math.sin(t * 26);
  });
}
export function planet(w: World, lava = false) {
  starry(
    w,
    lava ? '#220c16' : '#081331',
    lava ? '#862421' : '#115bc4',
    lava ? '#932444' : '#674cce',
  );
  light(w);
  const system = group(w.hero);
  const sphere = mesh(
    system,
    new T.SphereGeometry(1.245, 80, 56),
    shader(
      w,
      lava
        ? `
 void main(){
 vec3 p=normalize(pos);vec2 uv=p.xy*3.1+p.z*vec2(1.5,2.);
 float u=fbm(uv+fbm(uv*2.-time*.035));
 float lines=abs(u-.525+.026*sin(time+u*20.));
 float lava=(1.-smoothstep(.008,.071,lines))*.85+pow(1.-smoothstep(0.,.019,lines),2.)*.84;
 vec3 stone=mix(vec3(.105,.043,.085),vec3(.38,.118,.071),fbm(uv*5.));
 float edge=pow(1.-abs(dot(normalize(n),eye)),3.);
 vec3 c=stone+vec3(1.,.22,.012)*lava+vec3(.65,.57,.22)*pow(lava*.69,3.);
 c+=vec3(.98,.37,.065)*(edge*1.5+.2*pow(sin(uv.x*2.+time)*.5+.5,4.));
 gl_FragColor=vec4(c,1.);
 }`
        : `
 void main(){
 vec3 p=normalize(pos);
 float lat=p.y+.033*sin(p.x*5.+p.z*3.)+.02*fbm(p.xy*13.+time*.08);
 float belts=fbm(vec2(p.x*.8+p.z+time*.03,lat*12.))*.86+.115*sin(lat*43.)+.065*sin(lat*104.);
 vec3 c=mix(vec3(.07,.23,.53),vec3(.25,.73,.96),smoothstep(.13,.76,belts));
 c=mix(c,vec3(.69,.96,1.),pow(smoothstep(.44,.93,belts),2.));
 float light=dot(normalize(n),normalize(vec3(-1.,1.2,.46)));
 float edge=pow(1.-max(dot(normalize(n),eye),0.),2.5);
 c=mix(vec3(.022,.056,.2)+c*.22,c,smoothstep(-.4,.72,light));
 c+=vec3(.38,.75,1.)*edge*(.45+.55*smoothstep(-.65,.6,light));
 c+=vec3(.4,.49,1.)*pow(max(light,0.),6.)*.46;
 gl_FragColor=vec4(c,1.);
 }`,
    ),
  );
  sphere.rotation.z = 0.3;
  glow(system, lava ? '#ff4d0a' : '#3788fb', 0, 0, -1.4, 5.6, 0.8);
  glow(system, lava ? '#d72e07' : '#69b2ff', -0.58, 0.65, -0.97, 3.75, 0.45);
  if (!lava) {
    const assembly = group(system);
    assembly.rotation.z = 0.29;
    const ringMaterial = shader(
      w,
      `
  void main(){
    float r=length(pos.xy);
    float stripe=.5+.5*sin(r*410.);
    float rocks=noise(pos.xy*228.+time*.2);
    float flow=sin(r*46.)*.3+.33+stripe*.28;
    float gap=1.-smoothstep(0.,.027,abs(r-2.07));
    float light=.4+.6*smoothstep(-1.,1.,pos.y+sin(r*1.3));
    float edge=smoothstep(1.42,1.76,r)*(1.-smoothstep(2.29,2.72,r));
    vec3 c=mix(vec3(.27,.71,.95),vec3(.98,.93,.74),smoothstep(1.6,2.38,r));
    c+=.15*rocks+.2*flow;
    gl_FragColor=vec4(c,(.55+.36*flow+.10*rocks)*edge*(1.-gap)*light);
  }`,
      { transparent: true, side: T.DoubleSide, depthWrite: false },
    );
    const ring = mesh(
      assembly,
      new T.RingGeometry(1.42, 2.75, 180),
      ringMaterial,
    );
    ring.rotation.x = 1.24;
    for (const rad of [1.58, 1.9, 2.16, 2.53, 2.86, 3.11, 4.76]) {
      const track = mesh(
        assembly,
        new T.RingGeometry(rad, rad + (rad === 2.16 ? 0.028 : 0.009), 190),
        basic(rad < 2.65 ? '#b5f6ff' : '#6fa7f6', rad < 2.65 ? 0.74 : 0.38),
      );
      track.rotation.x = 1.24;
    }
    const satellite = mesh(
      assembly,
      new T.SphereGeometry(0.105, 30, 20),
      solid('#ffc79f'),
    );
    w.frames.push((t) => {
      const a = 0.58 + t * 0.33;
      satellite.position.set(
        3.11 * Math.cos(a),
        1.01 * Math.sin(a),
        2.94 * Math.sin(a),
      );
      assembly.rotation.z = 0.29 + 0.028 * Math.sin(t * 0.24);
    });
    rocket(w);
  } else {
    const count = Math.round(130 * w.particles);
    const debris = new T.InstancedMesh(
      new T.DodecahedronGeometry(1),
      solid('#843c29', 0.45),
      count,
    );
    const matrix = new T.Object3D();
    for (let i = 0; i < count; i++) {
      const a = w.rand() * tau,
        d = 1.65 + w.rand() * 1.85;
      matrix.position.set(
        d * Math.cos(a),
        d * Math.sin(a),
        (w.rand() - 0.5) * 0.36,
      );
      matrix.rotation.set(a, 0, 2 * a);
      matrix.scale.setScalar(0.013 + Math.pow(w.rand(), 4) * 0.096);
      matrix.updateMatrix();
      debris.setMatrixAt(i, matrix.matrix);
      debris.setColorAt(
        i,
        new T.Color(w.rand() > 0.78 ? '#fff1d9' : '#493045'),
      );
    }
    const belt = group(w.hero);
    belt.rotation.x = 1.05;
    belt.rotation.y = -0.46;
    belt.add(debris);
    w.frames.push((t) => {
      debris.rotation.z = t * 0.045;
    });
  }
  w.frames.push((t, x, y) => {
    sphere.rotation.y = t * 0.063;
    system.rotation.x = 0.03 * Math.sin(t * 0.26) + 0.05 * y;
    system.rotation.y = x * 0.045;
  });
}
export function horizon(w: World) {
  starry(w, '#080611', '#473671', '#802834');
  const disc = mesh(
    w.hero,
    new T.PlaneGeometry(10, 6),
    shader(
      w,
      `
 void main(){
 vec2 p=pos.xy;float r=length(p);
 float bend=exp(-abs(r-.97)*3.5)*.91;
 float tilt=abs(p.y+.09*p.x);
 float h=tilt*(1.-.92*bend);
 float d=sqrt(p.x*p.x+h*h*29.);
 float swirl=atan(p.y*2.,p.x);
 float grain=fbm(vec2(d*6.7,swirl*2.2-time*.36));
 float disc=(.57+.78*grain)*(1.-smoothstep(1.75,4.7,d))*exp(-abs(h)*4.6);
 float streak=exp(-abs(p.y+.09*p.x)*34.)*(1.-smoothstep(1.9,5.,abs(p.x)));
 float photon=exp(-abs(r-.946)*15.)+exp(-abs(r-1.)*42.)*.65;
 float corona=.42*exp(-abs(r-1.)*2.8)*(1.+.55*sin(swirl-time*.32));
 float brightness=disc+photon*.84+corona+streak*.82;
 vec3 c=mix(vec3(.94,.27,.055),vec3(1.,.85,.58),smoothstep(.16,1.23,brightness));
 c=c*(brightness+.2)+.35*pow(brightness*.6,3.);
 float inner=smoothstep(.843,.925,r);
 float a=max(clamp(brightness,0.,1.),1.-inner);
 c=mix(vec3(.008,.006,.025),c,inner);
 gl_FragColor=vec4(c,a);
 }`,
      { transparent: true, depthWrite: false },
    ),
  );
  w.frames.push((t, x) => {
    disc.rotation.z = 0.36 + 0.035 * Math.cos(t * 0.17) + x * 0.056;
  });
}
export function warp(w: World) {
  sky(w, ['#050e29', '#160d35', '#06071a'], (c, a, b) =>
    halo(c, 0.75 * a, 0.24 * b, 390, '#35228e', 0.75),
  );
  const r = w.rand,
    lines: number[] = [],
    colors: number[] = [];
  const count = Math.ceil(950 * w.particles);
  for (let i = 0; i < count; i++) {
    const a = r() * tau,
      d = 2.4 + 12 * r(),
      z = -r() * 85;
    const x = Math.cos(a) * d,
      y = Math.sin(a) * d;
    lines.push(x, y, z, x, y, z - 1.3 - r() * 6);
    const shade = new T.Color(
      ['#86e8ff', '#787bff', '#ea7ffd', '#00c5ff', '#ffffff'][i % 5],
    );
    colors.push(shade.r, shade.g, shade.b, 0, 0, 0);
  }
  const tunnel = group(w.hero);
  for (let i = 0; i < 2; i++) {
    const segments = strokes(tunnel, lines, '#ffffff', 0.85, true);
    segments.geometry.setAttribute(
      'color',
      new T.Float32BufferAttribute(colors, 3),
    );
    segments.material.vertexColors = true;
    segments.material.blending = T.AdditiveBlending;
    w.frames.push((t) => {
      segments.position.z = ((t * 6) % 85) - i * 85 + 14;
    });
  }
  for (let i = 0; i < 16; i++) {
    const hoop = mesh(
      tunnel,
      new T.TorusGeometry(2.25, 0.018, 5, 94),
      basic(i % 2 ? '#18d0ff' : '#ac80ff', 0.42),
    );
    w.frames.push((t) => {
      hoop.position.z = ((t * 6 + i * 5) % 80) - 68;
      hoop.material.opacity = 0.55 * (1 - Math.max(0, hoop.position.z / 12));
    });
  }
  glow(tunnel, '#6587ff', 0, 0, -48, 18, 0.82);
  glow(tunnel, '#e9fdff', 0, 0, -39, 3.6, 1);
  w.frames.push((t) => {
    tunnel.rotation.z = t * 0.038;
  });
}
