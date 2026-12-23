import { animUrl } from '../config';

export interface PlayOptions {
  once: boolean;
  onEnded?: () => void;
}

/**
 * A/B 双视频换源。
 * 新的一段在后台元素加载，loadeddata 后交换 .is-front，CSS 做 0.16s 交叉淡入；
 * 旧元素立刻 pause 并清掉 onended，避免它播完后掐断当前动画。
 */
export class AnimationPlayer {
  private readonly a: HTMLVideoElement;
  private readonly b: HTMLVideoElement;
  private readonly pack: string;
  private front: 0 | 1 = 0;
  private currentName = '';
  private generation = 0;

  constructor(a: HTMLVideoElement, b: HTMLVideoElement, pack = 'lulu') {
    this.a = a;
    this.b = b;
    this.pack = pack;
  }

  get current(): string {
    return this.currentName;
  }

  play(name: string, opts: PlayOptions): void {
    if (!name) return;
    const targetIndex: 0 | 1 = this.front === 0 ? 1 : 0;
    const el = targetIndex === 0 ? this.a : this.b;
    const old = this.front === 0 ? this.a : this.b;
    const gen = ++this.generation;
    this.currentName = name;

    el.loop = !opts.once;
    el.onended = opts.once
      ? () => {
          if (gen === this.generation) opts.onEnded?.();
        }
      : null;
    el.onerror = () => {
      if (gen === this.generation) {
        console.warn('[deskling] 动画加载失败', name);
      }
    };

    let ready = false;
    const onReady = (): void => {
      if (ready) return;
      ready = true;
      el.removeEventListener('loadeddata', onReady);
      if (gen !== this.generation) return;
      el.classList.add('is-front');
      old.classList.remove('is-front');
      old.onended = null;
      old.pause();
      this.front = targetIndex;
      void el.play().catch(() => {});
    };

    el.addEventListener('loadeddata', onReady);
    el.src = animUrl(name, this.pack);
    el.load();
    // 命中缓存时 loadeddata 可能在监听器之前就已满足；补一次。
    if (el.readyState >= 2) onReady();
  }

  private mirrored = false;

  setMirror(mirror: boolean): void {
    this.mirrored = mirror;
    const transform = mirror ? 'scaleX(-1)' : '';
    this.a.style.transform = transform;
    this.b.style.transform = transform;
  }

  /** 朝右是镜像；带文字的动作在这个朝向下要跳过。 */
  get facing(): 'left' | 'right' {
    return this.mirrored ? 'right' : 'left';
  }

  dispose(): void {
    this.generation += 1;
    this.a.pause();
    this.b.pause();
    this.a.removeAttribute('src');
    this.b.removeAttribute('src');
    this.a.load();
    this.b.load();
  }
}
