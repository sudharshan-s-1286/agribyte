/**
 * Notifications are backed by the real audit feed (`GET /api/dashboard/activity`,
 * ADMIN/MANAGER only — backend `dashboard:activity`). There is no per-user
 * notification store on the server, so "read" state is client-side: a
 * last-seen timestamp plus individually-read ids, per user (localStorage).
 * Other roles get no bell.
 */
import { useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getDashboardActivity } from '../api/dashboard.js';
import { useAuth } from '../auth/useAuth.js';
import { ACTIVITY_ROLES, can } from './access.js';

const seenKey = (userId) => `agribyte.notifications.seen.${userId ?? 'anon'}`;

const readKey = (userId) => `agribyte.notifications.read.${userId ?? 'anon'}`;

function readSeen(userId) {
  try { return Number(localStorage.getItem(seenKey(userId)) ?? 0) || 0; } catch { return 0; }
}

function readIds(userId) {
  try {
    const value = JSON.parse(localStorage.getItem(readKey(userId)) ?? '[]');
    return new Set(Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

export function useNotifications() {
  const { role, user } = useAuth();
  const enabled = can(role, ACTIVITY_ROLES);
  const [lastSeen, setLastSeen] = useState(() => readSeen(user?.id));
  const [readSet, setReadSet] = useState(() => readIds(user?.id));

  const query = useQuery({
    queryKey: ['dashboard', 'activity'],
    queryFn: getDashboardActivity,
    enabled,
    refetchInterval: enabled ? 60_000 : false,
  });

  const items = useMemo(() => (enabled ? query.data ?? [] : []), [enabled, query.data]);
  const isUnread = useCallback((item) => new Date(item.at).getTime() > lastSeen && !readSet.has(item.id), [lastSeen, readSet]);
  const unreadCount = useMemo(() => items.filter(isUnread).length, [items, isUnread]);

  const markAllRead = useCallback(() => {
    const newest = items.reduce((max, item) => Math.max(max, new Date(item.at).getTime() || 0), Date.now());
    setLastSeen(newest);
    try { localStorage.setItem(seenKey(user?.id), String(newest)); } catch { /* storage unavailable */ }
  }, [items, user?.id]);

  const markRead = useCallback((id) => {
    setReadSet((prev) => {
      const next = new Set(prev);
      next.add(id);
      const capped = [...next].slice(-200);
      try { localStorage.setItem(readKey(user?.id), JSON.stringify(capped)); } catch { /* storage unavailable */ }
      return new Set(capped);
    });
  }, [user?.id]);

  return { enabled, items, unreadCount, isUnread, markAllRead, markRead, query };
}
