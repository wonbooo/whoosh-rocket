import {
  type CSSProperties,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { makeScoreParticles } from './score';

/**
 * 接住飞行中宠物的得分信息卡与粒子爆发。
 * 只负责展示：停留时长由 useScoreApi 控制，每次 show 以 seq 重挂一次。
 */
export function ScorePopup({
  x,
  y,
  score,
  speed,
  size,
}: {
  /** 点击点（视口坐标）。 */
  x: number;
  y: number;
  score: number;
  /** 按下瞬间的飞行速度（px/s）。 */
  speed: number;
  /** 宠物宽度（px）。 */
  size: number;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const particles = useMemo(() => makeScoreParticles(), []);

  // 先量后定位：信息卡摆在点击点上方，越界时夹回窗内；定位前隐藏，避免闪一下。
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    setPos({
      left: Math.max(
        4,
        Math.min(x - rect.width / 2, window.innerWidth - rect.width - 4),
      ),
      top: Math.max(4, y - rect.height - 14),
    });
  }, [x, y]);

  return (
    <>
      <div className="score-burst" aria-hidden="true">
        {particles.map((particle, index) => (
          <span
            key={index}
            className="score-particle"
            style={
              {
                left: x,
                top: y,
                width: particle.diameter,
                height: particle.diameter,
                background: particle.color,
                animationDuration: `${particle.life}ms`,
                '--score-mid-x': `${particle.midX}px`,
                '--score-mid-y': `${particle.midY}px`,
                '--score-dx': `${particle.dx}px`,
                '--score-dy': `${particle.dy}px`,
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div
        ref={cardRef}
        className="score-popup"
        role="status"
        style={pos ?? { left: x, top: y, visibility: 'hidden' }}
      >
        <div className="score-popup-val">+{score}</div>
        <div className="score-popup-sub">
          速度 {Math.round(speed)} · 大小 {Math.round(size)}
        </div>
      </div>
    </>
  );
}
