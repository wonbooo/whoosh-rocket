import { useEffect } from 'react';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { useOffice, type Office } from './book';
import { notifyAlerts, refreshInbox, stopInbox, useInbox } from './inbox';
import { useEvents } from './useEvents';
import { useMinute } from './useMinute';

export function OfficeMonitor() {
  const { book, ready } = useOffice(),
    scope = useKingdeeStore(connectionKey),
    online = useKingdeeStore((s) => !!s.sessionId);
  const { alerts } = useEvents(),
    now = useMinute();
  const { onStart, refreshMinutes } = book.prefs;
  const schedule = book.schedule.join('|'),
    day = useBusinessDay();
  useEffect(() => {
    if (!ready || !online || !schedule) return;
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        void import('./reports')
          .then(({ runReports }) =>
            runReports(
              schedule.split('|') as Office['schedule'],
              controller.signal,
              day,
            ),
          )
          .catch((e) => {
            if (!controller.signal.aborted)
              useInbox.setState({
                notice: e instanceof Error ? e.message : '自动报告未完成',
              });
          }),
      1200,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [ready, online, schedule, day, scope]);
  useEffect(() => {
    if (!ready || !online) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const first = setTimeout(() => void refreshInbox(!onStart), 500);
    if (refreshMinutes >= 5)
      timer = setInterval(() => {
        if (!document.hidden) void refreshInbox();
      }, refreshMinutes * 60000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      stopInbox();
    };
  }, [ready, scope, online, onStart, refreshMinutes]);
  useEffect(() => {
    if (ready) void notifyAlerts(alerts);
  }, [ready, book.alarms, book.prefs, alerts, now]);
  return null;
}
