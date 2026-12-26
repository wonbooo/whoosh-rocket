import { Rocket } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppearance } from './appearance';
export function MotionFeedback() {
  const allowed = useAppearance(
    (s) => s.opts.motion && s.opts.effects && s.opts.fps !== 0 && !s.reduced,
  );
  const [burst, set] = useState(0);
  useEffect(() => {
    if (!allowed) return;
    let timer: ReturnType<typeof setTimeout>;
    const animate = () => {
      clearTimeout(timer);
      set(Date.now());
      timer = setTimeout(() => set(0), 1350);
    };
    window.addEventListener('wo-created', animate);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('wo-created', animate);
    };
  }, [allowed]);
  if (!allowed) return null;
  return (
    <>
      <div className="wo-launch" aria-hidden="true">
        <Rocket size={26} strokeWidth={1.7} />
      </div>
      {!!burst && (
        <div key={burst} className="wo-burst" aria-hidden="true">
          {Array.from({ length: 28 }, (_, i) => (
            <span
              key={i}
              style={{ transform: 'rotate(' + (i * 360) / 28 + 'deg)' }}
            >
              <i
                style={{
                  background: [
                    'var(--wo-mark)',
                    'var(--buzz-gold)',
                    'var(--scene-secondary)',
                  ][i % 3],
                  animationDelay: (i % 6) * 0.036 + 's',
                }}
              />
            </span>
          ))}
        </div>
      )}
    </>
  );
}
