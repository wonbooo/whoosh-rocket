import { useMemo } from 'react';
import { useOffice } from './book';
import { useBusinessDay } from '@/lib/useBusinessDay';
import { useInbox, taskEvents } from './inbox';
export function useEvents() {
  const today = useBusinessDay(),
    tickets = useOffice((s) => s.book.tickets),
    inbox = useInbox();
  return useMemo(() => {
    const { cal, list } = taskEvents(tickets, today);
    return {
      ...inbox,
      alerts: [...list, ...inbox.alerts].sort((a, b) =>
        a.day.localeCompare(b.day),
      ),
      calendar: [...cal, ...inbox.calendar].sort((a, b) =>
        a.day.localeCompare(b.day),
      ),
    };
  }, [today, tickets, inbox]);
}
