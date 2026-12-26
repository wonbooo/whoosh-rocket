import { useEffect, useState } from 'react';
export function useMinute() {
  const [minute, set] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  return minute;
}
