/**
 * Activity (ADMIN/MANAGER — backend `dashboard:activity`).
 * Left: "All activity" — the real audit log (latest 20 entries, the backend
 * limit), polled every 30 s. Right: "Up next" from real dated records (open
 * order deadlines, batch planned starts) and "Notifications" with client-side
 * read state. No fabricated events.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Bell, Check, MapPin, X } from 'lucide-react';
import { getDashboardActivity } from '../../api/dashboard.js';
import { listBatches } from '../../api/batches.js';
import { apiErrorMessage } from '../../api/client.js';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { Avatar, Chip, GlassCard, IconTile } from '../../components/glass/Glass.jsx';
import { Segmented } from '../../components/glass/Controls.jsx';
import { ACTIVITY_STYLE, activityLink, activityType, actionLabel, actorLabel } from '../../app/activityMeta.js';
import { useShell } from '../../app/ShellContext.js';
import { dayKey, formatDateIN, formatRelative, toDate } from '../../lib/format.js';
import { addDays, fetchOrdersSince, scheduleEvents, startOfWeek } from '../dashboard/dashboardData.js';

const FILTERS = ['all', 'completed', 'milestone', 'payment', 'security'];

export function ActivityPage() {
  const { t, i18n } = useTranslation();
  const [filter, setFilter] = useState('all');
  const activity = useQuery({ queryKey: ['dashboard', 'activity'], queryFn: getDashboardActivity, refetchInterval: 30_000 });
  const items = activity.data ?? [];
  const visible = filter === 'all' ? items : items.filter((a) => activityType(a.action) === filter);

  return (
    <section>
      <PageHeader title={t('activity.title')} subtitle={t('activity.subtitle')} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <GlassCard className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-bold tracking-tight text-ink">{t('activity.all')}</h2>
              <Chip tone="error"><span className="ab-live-dot h-1.5 w-1.5 rounded-full bg-[#E5484D]" aria-hidden="true" />{t('activity.live')}</Chip>
            </div>
            <Segmented size="sm" label={t('activity.filterLabel')} value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ value: f, label: t(`activity.filters.${f}`) }))} />
          </div>
          <div className="mt-4">
            {activity.isLoading ? <LoadingState />
              : activity.isError ? <ErrorState message={apiErrorMessage(activity.error)} onRetry={() => activity.refetch()} />
              : visible.length === 0 ? <EmptyState title={t('m7.dashboard.activityEmpty')} message={t('activity.emptyBody')} />
              : (
                <ul className="space-y-1" aria-live="polite">
                  {visible.map((a) => {
                    const type = activityType(a.action);
                    const style = ACTIVITY_STYLE[type];
                    const to = activityLink(a);
                    const row = (
                      <>
                        <IconTile icon={style.icon} tone={style.tone} size={40} />
                        <div className="min-w-0 flex-1 text-[15px] leading-snug">
                          <p><span className="font-semibold text-ink">{actorLabel(t, a.actorRole)}</span> <span className="text-ink-2">{actionLabel(t, a.action).toLowerCase()}</span></p>
                          {a.summary ? <p className="truncate text-[13px] text-ink-muted">{a.summary}</p> : null}
                        </div>
                        <time dateTime={a.at} title={new Date(a.at).toLocaleString()} className="shrink-0 text-xs text-ink-muted">{formatRelative(a.at, i18n.language)}</time>
                      </>
                    );
                    return (
                      <li key={a.id}>
                        {to ? (
                          <Link to={to} className="flex items-center gap-3 rounded-[20px] px-3 py-3 transition-colors hover:bg-white/70">{row}</Link>
                        ) : (
                          <div className="flex items-center gap-3 rounded-[20px] px-3 py-3 transition-colors hover:bg-white/70">{row}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
          </div>
          <p className="mt-4 px-3 text-xs text-ink-muted">{t('activity.limitNote')}</p>
        </GlassCard>

        <div className="space-y-5">
          <UpNextCard />
          <NotificationsCard />
        </div>
      </div>
    </section>
  );
}

function UpNextCard() {
  const { t, i18n } = useTranslation();
  const today = useMemo(() => new Date(), []);
  const sinceKey = dayKey(addDays(startOfWeek(today), -7 * 11)); // same window/cache as the dashboard
  const orders = useQuery({ queryKey: ['dashboard', 'orders', sinceKey], queryFn: () => fetchOrdersSince(sinceKey) });
  const batches = useQuery({ queryKey: ['dashboard', 'batches'], queryFn: () => listBatches({ limit: 100, sort: '-plannedStart' }) });
  const [dismissed, setDismissed] = useState(() => new Set());
  const todayKey = dayKey(today);
  const upcoming = scheduleEvents(orders.data?.items ?? [], batches.data?.items ?? []).filter((e) => e.date >= todayKey && !dismissed.has(e.id));
  const next = upcoming[0];
  const loading = orders.isLoading || batches.isLoading;

  return (
    <GlassCard delay={0.05} className="p-5 sm:p-6">
      <p className="section-label">{t('activity.upNext')}</p>
      {loading ? <div className="ab-skeleton mt-4 h-24 rounded-[18px]" />
        : !next ? <p className="mt-4 text-sm text-ink-muted">{t('activity.upNextEmpty')}</p>
        : (
          <div className="mt-4">
            <div className="flex items-baseline justify-between gap-2">
              <p className="display-num text-3xl text-ink">{next.date === todayKey ? t('dashboard.today.today') : formatDateIN(next.date, i18n.language)}</p>
              <Chip tone="accent">{next.date === todayKey ? t('activity.dueToday') : formatRelative(toDate(next.date), i18n.language)}</Chip>
            </div>
            <div className="mt-4 flex gap-3">
              <span className={['w-1 shrink-0 rounded-full', next.kind === 'deadline' ? 'bg-[#D08A1E]' : 'bg-accent-700'].join(' ')} aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-lg font-semibold text-ink">{t(`dashboard.today.kind.${next.kind}`, { ref: next.title })}</p>
                {next.meta ? <p className="mt-0.5 flex items-center gap-1.5 text-sm text-ink-2"><MapPin size={14} aria-hidden="true" />{next.meta}</p> : null}
              </div>
            </div>
            <div className="mt-5 flex items-center gap-2">
              <Link to={next.to} className="btn-pill flex-1 bg-accent-700 text-white hover:bg-accent-900">{t('activity.open')} <ArrowUpRight size={16} aria-hidden="true" /></Link>
              <button type="button" className="icon-btn" aria-label={t('activity.dismiss')} onClick={() => setDismissed((d) => new Set(d).add(next.id))}><X size={17} aria-hidden="true" /></button>
            </div>
            {upcoming.length > 1 ? <p className="mt-3 text-xs text-ink-muted">{t('activity.moreUpcoming', { count: upcoming.length - 1 })}</p> : null}
          </div>
        )}
    </GlassCard>
  );
}

function NotificationsCard() {
  const { t, i18n } = useTranslation();
  const { notifications } = useShell();
  const { items, unreadCount, isUnread, markRead, markAllRead } = notifications;
  return (
    <GlassCard delay={0.1} className="p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-ink text-white" aria-hidden="true"><Bell size={18} /></span>
          <div>
            <h2 className="text-lg font-bold tracking-tight text-ink">{t('shell.notifications')}</h2>
            <p className="text-xs text-ink-muted">{t('activity.unreadCount', { count: unreadCount })}</p>
          </div>
        </div>
        <button type="button" onClick={markAllRead} disabled={unreadCount === 0} className="rounded-full px-2 py-1 text-sm font-semibold text-accent-900 hover:underline disabled:text-ink-muted disabled:no-underline">{t('shell.markAllRead')}</button>
      </div>
      <ul className="mt-4 space-y-1">
        {items.length === 0 ? <li className="py-4 text-sm text-ink-muted">{t('m7.dashboard.activityEmpty')}</li> : null}
        {items.slice(0, 6).map((a) => {
          const style = ACTIVITY_STYLE[activityType(a.action)];
          const unread = isUnread(a);
          return (
            <li key={a.id} className={['flex items-center gap-3 rounded-[18px] px-2.5 py-2.5', unread ? 'bg-white/75' : ''].join(' ')}>
              <span className="relative">
                <Avatar name={actorLabel(t, a.actorRole)} size={36} />
                <span className="absolute -bottom-1 -right-1"><IconTile icon={style.icon} tone={style.tone} size={18} round className="ring-2 ring-white" /></span>
              </span>
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate"><span className="font-semibold text-ink">{actorLabel(t, a.actorRole)}</span> <span className="text-ink-2">{actionLabel(t, a.action).toLowerCase()}</span></p>
                <p className="text-xs text-ink-muted">{formatRelative(a.at, i18n.language)}</p>
              </div>
              <button
                type="button"
                onClick={() => markRead(a.id)}
                disabled={!unread}
                aria-label={unread ? t('activity.markRead') : t('activity.read')}
                className={['inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors', unread ? 'border-black/15 text-ink-2 hover:bg-white' : 'border-transparent bg-accent-700/15 text-accent-900'].join(' ')}
              >
                <Check size={20} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </GlassCard>
  );
}

export default ActivityPage;
