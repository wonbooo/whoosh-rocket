import { useEffect, useRef } from 'react';
import { WebGLRenderer } from 'three';
import { useAppearance } from '@/theme/appearance';
import { buildWorld } from '@/theme/scenes/world';
import type { World } from '@/theme/scenes/shared';

function mountScene(host: HTMLDivElement) {
  let view: World | undefined,
    frame = 0,
    t = 0.5,
    last = 0,
    lastActivity = performance.now(),
    power = 60,
    slow = 0,
    fast = 0;
  let width = 0,
    height = 0,
    full = false,
    disposed = false,
    broken = false;
  let x = 0,
    y = 0,
    tx = 0,
    ty = 0,
    previous = 0,
    skyYaw = 0,
    skyPitch = 0,
    zoom = 1;
  let start: { x: number; y: number; pitch: number; yaw: number } | undefined;
  let revision = 0,
    lastCheck = 0,
    workload = false;
  let renderer: WebGLRenderer;
  const fallback = () => {
    broken = true;
    host.dataset.webglUnavailable = 'true';
    document.documentElement.dataset.renderer = 'poster';
    const id = useAppearance.getState().scene.id;
    host.style.backgroundImage = 'url("/scenes/' + id + '.webp")';
    host.style.backgroundSize = 'cover';
    host.style.backgroundPosition = '50% 40%';
    cancelAnimationFrame(frame);
    if (renderer) renderer.domElement.style.visibility = 'hidden';
  };
  try {
    renderer = new WebGLRenderer({
      alpha: false,
      antialias: true,
      powerPreference: 'low-power',
    });
  } catch {
    fallback();
    const unsubscribe = useAppearance.subscribe(fallback);
    return () => {
      unsubscribe();
      delete document.documentElement.dataset.renderer;
    };
  }
  const canvas = renderer.domElement;
  host.appendChild(canvas);
  renderer.debug.onShaderError = () => fallback();
  function resize() {
    if (!view) return;
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    full = document.documentElement.dataset.immersive === 'true';
    const dpr = Math.min(
      window.devicePixelRatio || 1,
      power <= 15 ? 1 : 1.5,
      Math.sqrt(3200000 / (width * height)),
    );
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    view.resize(width, height, full);
  }
  function render(now: number, force = false) {
    if (!view || broken || disposed || document.hidden) return;
    const { opts, reduced } = useAppearance.getState();
    const moving = opts.motion && !reduced && opts.fps > 0;
    const idle = opts.idle && now - lastActivity > 45000;
    if (!lastCheck || now - lastCheck > 500) {
      workload =
        document.documentElement.dataset.workload === 'busy' ||
        !!document.querySelector('[aria-busy=true]');
      lastCheck = now;
    }
    const heavy = opts.adaptive && workload;
    const cap = Math.min(
      opts.fps,
      opts.adaptive ? power : 60,
      idle ? 5 : 60,
      heavy ? 15 : 60,
    );
    if (moving) frame = requestAnimationFrame((time) => render(time));
    if (!force && moving && now - last + 1 < 1000 / cap) return;
    const d = Math.max(0, now - last);
    if (moving && last)
      t += Math.min(0.24, d * 0.001) * opts.speed * (idle ? 0.35 : 1);
    if (opts.adaptive && moving && !idle && !heavy && last && cap >= 15) {
      slow = d > (1000 / cap) * 1.8 ? slow + 1 : Math.max(0, slow - 1);
      fast = d < (1000 / cap) * 1.28 ? fast + 1 : 0;
      if (slow > 12 && power > 15) {
        power = cap > 30 ? 30 : 15;
        slow = 0;
        resize();
      } else if (fast > 350 && power < 60) {
        power *= 2;
        fast = 0;
        resize();
      }
    }
    last = now;
    const reaction = 1 - Math.exp(-Math.min(d, 220) * 0.006);
    x = opts.parallax && moving ? x + (tx - x) * reaction : 0;
    y = opts.parallax && moving ? y + (ty - y) * reaction : 0;
    if (full !== (document.documentElement.dataset.immersive === 'true'))
      resize();
    try {
      if (view.sky.id === 'default') {
        view.camera.rotation.set(skyPitch, skyYaw, 0, 'YXZ');
        if (view.camera.zoom !== zoom) {
          view.camera.zoom = zoom;
          view.camera.updateProjectionMatrix();
        }
      }
      for (const tick of view.frames) tick(t, x, y);
      renderer.render(view.scene, view.camera);
      if (broken) return;
      canvas.dataset.theme = view.sky.id;
      canvas.dataset.speed = String(moving ? cap : 0);
      document.documentElement.dataset.renderer = 'three';
    } catch {
      fallback();
    }
  }
  async function restart() {
    const ticket = ++revision;
    cancelAnimationFrame(frame);
    last = 0;
    if (broken) {
      fallback();
      return;
    }
    if (disposed || document.hidden) return;
    const { scene, opts } = useAppearance.getState();
    try {
      if (!view || scene !== view.sky || opts.particles !== view.particles) {
        const next = await buildWorld(scene, opts.particles);
        if (
          ticket !== revision ||
          disposed ||
          document.hidden ||
          broken ||
          scene !== useAppearance.getState().scene
        ) {
          next.dispose();
          return;
        }
        view?.dispose();
        renderer.renderLists.dispose();
        view = next;
        power = 60;
        slow = fast = 0;
        t = 0.5;
        x = y = 0;
        previous = 0;
        skyYaw = skyPitch = 0;
        zoom = 1;
      }
      resize();
      render(performance.now(), true);
    } catch {
      if (ticket === revision && !disposed) fallback();
    }
  }
  const schedule = () => {
    revision++;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(restart);
  };
  const lost = (e: Event) => {
    e.preventDefault();
    fallback();
  };
  const restored = () => {
    broken = false;
    canvas.style.visibility = '';
    host.style.backgroundImage = '';
    delete host.dataset.webglUnavailable;
    schedule();
  };
  const active = () => {
    lastActivity = performance.now();
  };
  const pointer = (e: PointerEvent) => {
    active();
    if (lastActivity - previous < 16 || !height || !width) return;
    previous = lastActivity;
    tx = (e.clientX / width - 0.5) * 2;
    ty = (e.clientY / height - 0.5) * 2;
    if (start) {
      skyYaw = start.yaw + ((e.clientX - start.x) * 0.004) / zoom;
      skyPitch = Math.max(
        -1.55,
        Math.min(1.55, start.pitch + ((e.clientY - start.y) * 0.004) / zoom),
      );
    }
  };
  const interactive = (el: EventTarget | null) =>
    el instanceof Element &&
    el.closest('[data-world-zone]') &&
    !el.closest('button,input,a,select');
  const down = (e: PointerEvent) => {
    active();
    if (view?.sky.id === 'default' && interactive(e.target))
      start = { x: e.clientX, y: e.clientY, yaw: skyYaw, pitch: skyPitch };
  };
  const up = () => {
    start = undefined;
  };
  const wheel = (e: WheelEvent) => {
    active();
    if (view?.sky.id === 'default' && interactive(e.target) && e.altKey) {
      e.preventDefault();
      zoom = Math.max(0.86, Math.min(3.5, zoom * Math.exp(-e.deltaY * 0.001)));
      schedule();
    }
  };
  const unsub = useAppearance.subscribe((s, p) => {
    if (s.scene !== p.scene || s.opts !== p.opts || s.reduced !== p.reduced)
      schedule();
  });
  document.addEventListener('visibilitychange', restart);
  window.addEventListener('resize', schedule);
  window.addEventListener('wo-immersive', schedule);
  window.addEventListener('pointermove', pointer, { passive: true });
  window.addEventListener('pointerdown', down, { passive: true });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  window.addEventListener('keydown', active);
  window.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  restart();
  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    unsub();
    document.removeEventListener('visibilitychange', restart);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('wo-immersive', schedule);
    window.removeEventListener('pointermove', pointer);
    window.removeEventListener('pointerdown', down);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    window.removeEventListener('keydown', active);
    window.removeEventListener('wheel', wheel);
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
    view?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    delete document.documentElement.dataset.renderer;
  };
}
export function BuzzScene() {
  const mount = useRef<HTMLDivElement>(null);
  const brightness = useAppearance((s) => s.opts.dim);
  useEffect(() => {
    let stop: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      if (mount.current) stop = mountScene(mount.current);
    });
    return () => {
      cancelAnimationFrame(frame);
      stop?.();
    };
  }, []);
  return (
    <div
      className="wo-world"
      style={{
        filter: brightness === 100 ? 'none' : 'brightness(' + brightness + '%)',
      }}
      ref={mount}
      aria-hidden="true"
    />
  );
}
