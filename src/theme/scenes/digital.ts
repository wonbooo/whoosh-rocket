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
  texture,
  type World,
} from './shared';
export function geometry(w: World) {
  sky(w, ['#d9d8ff', '#f4efff', '#dbf5fb', '#ebeaff'], (c, a, b) => {
    halo(c, a * 0.79, b * 0.18, 366, '#ffffff', 0.9);
    halo(c, a * 0.66, b * 0.43, 470, '#a7dbff', 0.63);
  });
  const knot = mesh(
    w.hero,
    new T.TorusKnotGeometry(0.97, 0.343, 260, 40, 2, 3),
    shader(
      w,
      `
 void main(){
 vec3 normal=normalize(n);
 vec3 view=normalize(eye);
 vec3 r=reflect(-view,normal);
 vec3 lavender=vec3(.52,.38,.87),cyan=vec3(.27,.8,.95);
 vec3 c=mix(lavender,cyan,.5+.5*sin(pos.x*1.4+pos.y*1.3+time*.16));
 c=mix(c,vec3(.98,.68,.94),.38+.36*sin(2.*r.y+pos.z));
 float d=dot(normal,normalize(vec3(-1.,.83,1.)));
 float rim=1.-abs(dot(normal,view));
 c*=(.85+.27*d);
 c+=.22*pow(rim,2.)+.41*pow(max(.0,d),12.);
 c+=.59*smoothstep(.8,.95,r.x)*smoothstep(-.05,.22,r.y);
 c+=.38*smoothstep(.65,.95,r.y);
 c-=.14*(1.-smoothstep(-.8,-.4,r.y));
 gl_FragColor=vec4(c,1.);
 }`,
    ),
  );
  light(w);
  const gems = group(w.hero);
  for (let i = 0; i < 14; i++) {
    const a = (i * tau) / 14,
      d = 2.02 + 0.76 * w.rand();
    mesh(
      gems,
      new T.IcosahedronGeometry(0.04 + w.rand() * 0.132, i % 2 ? 2 : 0),
      solid(['#b5acfa', '#70cfef', '#ffce9e'][i % 3], 0.36, 0.2),
      Math.sin(a) * d,
      Math.cos(a) * d * 0.53,
      0.64 * Math.sin(a),
    );
  }
  const rings = group(w.hero);
  for (let i = 0; i < 3; i++) {
    const ring = mesh(
      rings,
      new T.TorusGeometry(2.15 + i * 0.37, 0.014 + i * 0.009, 9, 120),
      solid(i % 2 ? '#a587dd' : '#effaff', 0.32, 0.32),
    );
    ring.rotation.set(0.96, 0.26 * i, 0.05 * i);
  }
  w.frames.push((t, x, y) => {
    knot.rotation.set(t * 0.14 + 0.3 * y, t * 0.19 + x * 0.3, t * 0.06);
    rings.rotation.z = 0.37 + Math.sin(t * 0.29) * 0.15;
    gems.rotation.z = t * 0.17;
  });
}
export function gears(w: World) {
  sky(w, ['#18212c', '#31333a', '#0f151e'], (c, a, b) => {
    const r = w.rand;
    for (let i = 0; i < a; i += 38)
      for (let j = 0; j < b; j += 38) {
        c.fillStyle = '#8cafcb26';
        c.fillRect(i, j, 1.45, 1.45);
      }
    for (let i = 0; i < 210; i++) {
      c.fillStyle = '#ffffff05';
      c.fillRect(0, r() * b, a, 1);
    }
    halo(c, a * 0.755, b * 0.21, 260, '#927145', 0.34);
  });
  light(w, '#ffdeb0', '#a1c4ff', 3.4);
  const rig = group(w.hero);
  const bronze = solid('#e6a74f', 0.43, 0.33),
    silver = solid('#c0cfe2', 0.37, 0.33),
    dark = solid('#62718c', 0.35, 0.37);
  bronze.emissive.set('#774319');
  silver.emissive.set('#333b42');
  dark.emissive.set('#1a2536');
  function gear(
    teeth: number,
    x: number,
    y: number,
    z: number,
    metal: T.MeshStandardMaterial,
    direction: number,
    phase: number,
  ) {
    const rad = teeth * 0.049,
      shape = new T.Shape(),
      wheel = group(rig, x, y, z);
    for (let i = 0; i < teeth; i++)
      for (const [f, s] of [
        [0, -0.046],
        [0.17, -0.046],
        [0.3, 0.064],
        [0.7, 0.064],
        [0.83, -0.046],
      ]) {
        const a = ((i + f) * tau) / teeth;
        const point = [
          Math.cos(a) * (rad + s),
          Math.sin(a) * (rad + s),
        ] as const;
        if (!i && !f) shape.moveTo(...point);
        else shape.lineTo(...point);
      }
    shape.closePath();
    function hole(x: number, y: number, r: number) {
      const path = new T.Path();
      path.absarc(x, y, r, 0, tau, true);
      shape.holes.push(path);
    }
    hole(0, 0, rad * 0.16);
    for (let n = 0; n < 6; n++) {
      const a = (tau * n) / 6,
        xx = Math.cos(a) * rad,
        yy = Math.sin(a) * rad;
      hole(xx * 0.566, yy * 0.566, rad * 0.18);
      mesh(
        wheel,
        new T.CylinderGeometry(0.043, 0.043, 0.032, 6),
        dark,
        xx * 0.32,
        yy * 0.32,
        0.228,
      ).rotation.x = Math.PI / 2;
    }
    mesh(
      wheel,
      new T.ExtrudeGeometry(shape, {
        depth: 0.2,
        bevelThickness: 0.012,
        bevelSize: 0.009,
        bevelSegments: 2,
        curveSegments: 12,
      }),
      metal,
    );
    for (const rr of [0.245, 0.79])
      mesh(
        wheel,
        new T.TorusGeometry(rr * rad, 0.022, 8, 108),
        metal,
        0,
        0,
        0.211,
      );
    mesh(
      wheel,
      new T.CylinderGeometry(rad * 0.12, rad * 0.12, 0.43, 24),
      silver,
      0,
      0,
      0.1,
    ).rotation.x = Math.PI / 2;
    w.frames.push((t) => {
      wheel.rotation.z = phase + (t * direction * 4) / teeth;
    });
  }
  gear(24, 0, 0, 0, bronze, 1, 0);
  gear(16, 1.96, 0, 0, silver, -1, Math.PI / 16);
  gear(18, -2.058, 0, 0, silver, -1, Math.PI / 18);
  gear(14, 0, -1.862, 0, dark, -1, 0);
  gear(32, -0.92, 0.04, -0.52, dark, -1, 0.02);
  const ticks = [];
  for (let i = 0; i < 144; i++) {
    const a = (tau * i) / 144,
      b = 2.51 + (i % 6 ? 0.042 : 0.182);
    ticks.push(
      Math.cos(a) * 2.51,
      Math.sin(a) * 2.51,
      -0.61,
      Math.cos(a) * b,
      Math.sin(a) * b,
      -0.61,
    );
  }
  strokes(rig, ticks, '#facf87', 0.65, true);
  const ring = mesh(
    rig,
    new T.TorusGeometry(2.42, 0.012, 8, 200),
    basic('#e2b674', 0.5),
    0,
    0,
    -0.62,
  );
  ring.rotation.x = 0.04;
  w.frames.push((t, x, y) => {
    rig.rotation.set(
      0.46 + y * 0.11,
      -0.18 + x * 0.2,
      0.39 + 0.05 * Math.sin(t * 0.26),
    );
  });
}
export function matrix(w: World) {
  sky(w, ['#01110e', '#032622', '#020b0c']);
  const glyphs = '0123456789ABCDEF';
  const atlas = texture(512, 512, (c) => {
    c.fillStyle = '#000000';
    c.fillRect(0, 0, 512, 512);
    c.fillStyle = '#ffffff';
    c.font = 'bold 96px monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < 16; i++)
      c.fillText(glyphs[i], 64 + (i % 4) * 128, 64 + Math.floor(i / 4) * 128);
  });
  const rig = group(w.hero);
  for (let i = 0; i < 3; i++) {
    const mat = shader(
      w,
      `
 uniform sampler2D glyphs;uniform float index;
 void main(){
 vec2 uv=pos.xy*vec2(4.6,3.4);
 float x=floor(uv.x);
 float v=hash(vec2(x,4.2+index));
 float speed=1.+2.6*v;
 float stream=uv.y+time*speed;
 float band=fract((stream+v*74.)/22.);
 float row=floor(stream);
 float change=floor(time*1.5+v*15.);
 float glyph=floor(16.*hash(vec2(x+11.*index,row+step(.89,hash(vec2(row,change)))*change)));
 vec2 offset=vec2(mod(glyph,4.),floor(glyph*.25));
 vec2 coord=vec2(fract(uv.x),fract(stream));
 float mask=texture2D(glyphs,(coord+offset)*.25).r;
 float tail=exp(-band*4.4);
 vec3 c=mix(vec3(.03,.99,.64),vec3(.76,1.,1.),1.-smoothstep(.0,.076,band));
 gl_FragColor=vec4(c,mask*tail*(.42+v)*(.91-index*.19));
 }`,
      {
        uniforms: { glyphs: { value: atlas }, index: { value: i } },
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        side: T.DoubleSide,
      },
    );
    const layer = mesh(
      rig,
      new T.PlaneGeometry(46, 26, 2, 2),
      mat,
      -3.3,
      -2.1,
      -i * 6,
    );
    layer.rotation.y = 0.11 * (i - 1);
  }
  const knot = group(w.hero);
  const core = new T.IcosahedronGeometry(1.25, 1);
  knot.add(
    new T.LineSegments(
      new T.EdgesGeometry(core),
      new T.LineBasicMaterial({
        color: '#5affce',
        transparent: true,
        opacity: 0.48,
      }),
    ),
  );
  core.dispose();
  glow(knot, '#13be81', 0, 0, -1, 4, 0.3);
  w.frames.push((t, x) => {
    rig.rotation.y = 0.085 * x;
    knot.rotation.y = t * 0.24;
    knot.rotation.x = 0.31 + t * 0.1;
  });
  stars(w, 280, true, '#89efc8');
}
