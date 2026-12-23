/**
 * 手机/平板传感器：倾斜重力、摇一摇抛出、振动。
 * 只在支持 DeviceOrientation / DeviceMotion 的浏览器里生效；桌面 Tauri 上是空实现。
 * @module sensors
 */

export interface GravityVector {
  x: number;
  y: number;
}

interface OrientationLike {
  beta: number | null;
  gamma: number | null;
}

/** 倾斜角（度）→ 重力向量；beta 前后倾、gamma 左右倾。 */
export function tiltGravity(
  beta: number,
  gamma: number,
  base: number,
): GravityVector {
  const g = (gamma * Math.PI) / 180;
  const b = (beta * Math.PI) / 180;
  return {
    x: base * Math.sin(g),
    y: base * Math.cos(g) * Math.max(0.2, Math.cos(b)),
  };
}

/** 摇一摇冲量：方向取加速度方向，力度随加速度增大。 */
export function shakeVelocity(
  ax: number,
  ay: number,
  throwPower: number,
): { vx: number; vy: number } {
  const mag = Math.hypot(ax, ay);
  if (mag < 1e-6) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 900 * Math.max(0, throwPower);
    return { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed };
  }
  const speed = (600 + Math.min(1600, mag * 90)) * Math.max(0, throwPower);
  return { vx: (ax / mag) * speed, vy: (ay / mag) * speed };
}

/** 当前环境是否有可用的运动传感器 API。 */
export function hasMotionSensors(): boolean {
  return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
}

/**
 * iOS 需要用户手势里请求一次权限；其他平台直接返回 true。
 * 在用户点击/触摸时调用最稳。
 */
export async function requestSensorPermission(): Promise<boolean> {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window))
    return false;
  const ctor = window.DeviceOrientationEvent as unknown as {
    requestPermission?: () => Promise<'granted' | 'denied'>;
  };
  if (typeof ctor.requestPermission !== 'function') return true;
  try {
    return (await ctor.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

/** 订阅倾斜；返回取消订阅函数。 */
export function subscribeTilt(
  onTilt: (beta: number, gamma: number) => void,
): () => void {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window))
    return () => {};
  const handler = (event: DeviceOrientationEvent): void => {
    if (event.beta === null || event.gamma === null) return;
    onTilt(event.beta, event.gamma);
  };
  window.addEventListener('deviceorientation', handler);
  return () => window.removeEventListener('deviceorientation', handler);
}

/** 订阅摇一摇；返回取消订阅函数。 */
export function subscribeShake(
  onShake: (ax: number, ay: number) => void,
): () => void {
  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window))
    return () => {};
  let last = 0;
  const handler = (event: DeviceMotionEvent): void => {
    const acceleration = event.acceleration;
    if (!acceleration) return;
    const ax = acceleration.x ?? 0;
    const ay = acceleration.y ?? 0;
    const az = acceleration.z ?? 0;
    const mag = Math.hypot(ax, ay, az);
    const now = performance.now();
    if (mag < 12 || now - last < 400) return;
    last = now;
    onShake(ax, ay);
  };
  window.addEventListener('devicemotion', handler);
  return () => window.removeEventListener('devicemotion', handler);
}

/** 振动一下；不支持的设备静默跳过。 */
export function vibrate(pattern: number | number[] = 30): void {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate(pattern);
  }
}
