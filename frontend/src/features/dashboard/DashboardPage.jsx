/**
 * Role-filtered Dashboard — the landing page for every role.
 * Layout (reference "studio workspace"): greeting header → wine hero card with
 * the order-fulfilment ring + Today card → 4 KPI cards → pipeline, recent
 * orders, reorder list, recent activity.
 *
 * Every number comes from existing APIs (dashboard summary, orders, batches,
 * artisans, purchase orders, payments, inventory-status report, audit
 * activity), fetched only when the role may read them. Trend chips and
 * sparklines render only when a real series / comparison exists; otherwise
 * the widget shows an empty state. Currency is always INR.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Trans, useTranslation } from 'react-i18next';
import {
  Activity, ArrowRight, ArrowUpRight, Boxes, CalendarDays, ChevronDown, Clock, Factory, IndianRupee, Package, Plus, Sparkles,
  Truck, Users, Wallet,
} from 'lucide-react';
import { getDashboardSummary, getDashboardActivity } from '../../api/dashboard.js';
import { listBatches } from '../../api/batches.js';
import { listArtisans } from '../../api/artisans.js';
import { listPurchaseOrders } from '../../api/purchaseOrders.js';
import { listPayments } from '../../api/payments.js';
import { getInventoryStatusReport } from '../../api/reports.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import {
  ACTIVITY_ROLES, ARTISAN_CREATE_ROLES, ARTISAN_ROLES, BATCH_CREATE_ROLES, BATCH_ROLES, INVENTORY_REPORT_ROLES, ORDER_ROLES,
  PAYMENT_READ_ROLES, PROCUREMENT_ROLES, can, quickCreateFor,
} from '../../app/access.js';
import { ACTIVITY_STYLE, activityType, actionLabel, actorLabel } from '../../app/activityMeta.js';
import { useDismiss } from '../../lib/hooks.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { AccentCard, Avatar, Chip, GlassCard, IconTile, SectionLabel, TrendChip } from '../../components/glass/Glass.jsx';
import { CountUp, ProgressRing, Sparkline } from '../../components/glass/Charts.jsx';
import { dayKey, formatDateIN, formatPaise, formatPaiseCompact, formatQty, formatRelative } from '../../lib/format.js';
import {
  PIPELINE, PIPELINE_LANES, addDays, batchesDueThisWeek, batchesStartedPerWeek, fetchOrdersSince, greetingKey, monthFulfilment,
  onTimeRate, orderValueWindow, ordersDueOn, scheduleEvents, startOfWeek, wagesThisWeek,
} from './dashboardData.js';

const QUICK_KEYS = ['order', 'batch', 'product', 'po'];

export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const { role, user } = useAuth();
  const lang = i18n.language;
  const today = useMemo(() => new Date(), []);
  const todayKey = dayKey(today);
  const canSeeActivity = can(role, ACTIVITY_ROLES);
  const canOrders = can(role, ORDER_ROLES);
  const canBatches = can(role, BATCH_ROLES) && role !== 'ARTISAN';
  const canPOs = can(role, PROCUREMENT_ROLES);
  const canPayments = can(role, PAYMENT_READ_ROLES);
  const canStock = can(role, INVENTORY_REPORT_ROLES);
  const sinceKey = dayKey(addDays(startOfWeek(today), -7 * 11));
  const [quickOpen, setQuickOpen] = useState(false);

  const summaryQuery = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: getDashboardSummary });
  const activityQuery = useQuery({ queryKey: ['dashboard', 'activity'], queryFn: getDashboardActivity, enabled: canSeeActivity });
  const ordersQuery = useQuery({ queryKey: ['dashboard', 'orders', sinceKey], queryFn: () => fetchOrdersSince(sinceKey), enabled: canOrders });
  const batchesQuery = useQuery({ queryKey: ['dashboard', 'batches'], queryFn: () => listBatches({ limit: 100, sort: '-plannedStart' }), enabled: canBatches });
  const artisansQuery = useQuery({ queryKey: ['dashboard', 'artisans'], queryFn: () => listArtisans({ limit: 6, status: 'ACTIVE' }), enabled: can(role, ARTISAN_ROLES) });
  const lowStockQuery = useQuery({ queryKey: ['dashboard', 'lowStock'], queryFn: () => getInventoryStatusReport({ lowStock: 'true' }), enabled: canStock });
  const posQuery = useQuery({ queryKey: ['dashboard', 'purchaseOrders', 'APPROVED'], queryFn: () => listPurchaseOrders({ status: 'APPROVED', limit: 100 }), enabled: canPOs });
  const paymentsQuery = useQuery({ queryKey: ['dashboard', 'payments', 'RECORDED'], queryFn: () => listPayments({ status: 'RECORDED', limit: 100 }), enabled: canPayments });
  const pipelineQueries = useQueries({
    queries: PIPELINE.map((status) => ({ queryKey: ['dashboard', 'pipeline', status], queryFn: () => listBatches({ status, limit: 1 }), enabled: canBatches })),
  });

  const s = summaryQuery.data;
  const orders = useMemo(() => ordersQuery.data?.items ?? [], [ordersQuery.data]);
  const batches = useMemo(() => batchesQuery.data?.items ?? [], [batchesQuery.data]);
  const pos = useMemo(() => posQuery.data?.items ?? [], [posQuery.data]);

  const statusCount = (status) => {
    const q = pipelineQueries[PIPELINE.indexOf(status)];
    return q?.data ? Number(q.data.meta?.total ?? q.data.items.length) : null;
  };
  const laneCount = (statuses) => {
    const counts = statuses.map(statusCount);
    return counts.some((c) => c === null) ? null : counts.reduce((a, b) => a + b, 0);
  };
  const lanes = PIPELINE_LANES.map((lane) => ({ ...lane, count: canBatches ? laneCount(lane.statuses) : null }));

  const ordersReady = Boolean(ordersQuery.data);
  const fulfil = useMemo(() => (ordersReady ? monthFulfilment(orders, today) : null), [ordersReady, orders, today]);
  const onTime = useMemo(() => (ordersReady ? onTimeRate(orders, today) : null), [ordersReady, orders, today]);
  const dueWeek = ordersReady && batchesQuery.data ? batchesDueThisWeek(batches, orders, today) : null;
  const dueToday = ordersReady ? ordersDueOn(orders, todayKey).length : null;
  const value30 = useMemo(() => (ordersReady ? orderValueWindow(orders, today) : null), [ordersReady, orders, today]);
  const wages = useMemo(() => {
    if (!paymentsQuery.data) return null;
    const { items, meta } = paymentsQuery.data;
    return wagesThisWeek(items, today, { complete: items.length >= Number(meta?.total ?? items.length) });
  }, [paymentsQuery.data, today]);
  const events = useMemo(() => scheduleEvents(orders, batches, pos), [orders, batches, pos]);

  // "N things need your attention": low stock + orders due today + batches failing
  // quality (rework) + purchase orders awaiting receipt — only sources this role can read.
  const attentionParts = [
    typeof s?.lowStockCount === 'number' ? s.lowStockCount : null,
    dueToday,
    canBatches ? statusCount('REWORK') : null,
    canPOs && posQuery.data ? Number(posQuery.data.meta?.total ?? pos.length) : null,
  ].filter((n) => n !== null);
  const attention = attentionParts.length ? attentionParts.reduce((a, b) => a + b, 0) : null;

  const name = (user?.name ?? '').trim();
  const headerDate = new Intl.DateTimeFormat(lang?.startsWith('ta') ? 'ta-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(today);
  const attentionText = attention === null ? '' : attention > 0 ? t(attention === 1 ? 'dashboard.attentionOne' : 'dashboard.attentionMany', { count: attention }) : t('dashboard.attentionNone');

  return (
    <section className="space-y-6">
      <DashboardHeader
        title={t(`dashboard.greeting.${greetingKey(today)}`, { name })}
        meta={attentionText ? `${headerDate} · ${attentionText}` : headerDate}
        role={role}
        canSeeActivity={canSeeActivity}
        quickOpen={quickOpen}
        setQuickOpen={setQuickOpen}
      />

      {summaryQuery.isLoading ? <LoadingState /> : summaryQuery.isError ? <ErrorState message={apiErrorMessage(summaryQuery.error)} onRetry={() => summaryQuery.refetch()} /> : !s ? <EmptyState title={t('m7.dashboard.empty')} /> : (
        <>
          <div className="grid gap-6 xl:grid-cols-3">
            <HeroCard
              s={s}
              role={role}
              fulfil={fulfil}
              onTime={onTime}
              dueWeek={dueWeek}
              inProduction={canBatches ? statusCount('IN_PROGRESS') : null}
              anyBatches={canBatches ? (lanes.some((l) => (l.count ?? 0) > 0) || (s.batches?.active ?? 0) > 0) : (s.batches?.active ?? 0) > 0}
              artisans={artisansQuery.data?.items ?? []}
              className="xl:col-span-2"
            />
            <TodayCard
              events={events}
              today={today}
              loading={ordersQuery.isLoading || batchesQuery.isLoading || posQuery.isLoading}
              available={canOrders || canBatches || canPOs}
              role={role}
              onQuickCreate={() => setQuickOpen(true)}
            />
          </div>

          <KpiRow s={s} value30={value30} partial={ordersQuery.data?.partial} wages={wages} canBatches={canBatches} statusCount={statusCount} laneCount={laneCount} batches={batchesQuery.data ? batches : null} today={today} />

          <div className="grid items-start gap-6 xl:grid-cols-3">
            <div className="space-y-6 xl:col-span-2">
              {canBatches ? <PipelineCard lanes={lanes} /> : null}
              {canOrders ? <RecentOrdersCard query={ordersQuery} orders={orders} /> : null}
            </div>
            <div className="space-y-6">
              {canStock ? <ReorderCard query={lowStockQuery} /> : null}
              {canSeeActivity ? <ActivityCard query={activityQuery} /> : null}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function DashboardHeader({ title, meta, role, canSeeActivity, quickOpen, setQuickOpen }) {
  const { t } = useTranslation();
  const actions = quickCreateFor(role).filter((a) => QUICK_KEYS.includes(a.key));
  const menuRef = useRef(null);
  const buttonRef = useRef(null);
  useDismiss(quickOpen, () => setQuickOpen(false), [menuRef, buttonRef]);
  useEffect(() => {
    if (!quickOpen) return undefined;
    const id = requestAnimationFrame(() => menuRef.current?.querySelector('a')?.focus());
    const onKey = (e) => { if (e.key === 'Escape') { setQuickOpen(false); buttonRef.current?.focus(); } };
    window.addEventListener('keydown', onKey);
    return () => { cancelAnimationFrame(id); window.removeEventListener('keydown', onKey); };
  }, [quickOpen, setQuickOpen]);

  return (
    <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        <h1 className="text-[clamp(2.5rem,1.4rem+2.6vw,3.75rem)] font-bold leading-[1.05] tracking-[-0.035em] text-ink">{title}</h1>
        <p className="mt-2 text-[17px] text-ink-2">{meta}</p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-3">
        {canSeeActivity ? (
          <Link to="/activity" className="btn-pill btn-glass"><Clock size={20} aria-hidden="true" />{t('dashboard.activityLog')}</Link>
        ) : null}
        {actions.length > 0 ? (
          <div className="relative">
            <button ref={buttonRef} type="button" className="btn-pill btn-black" aria-haspopup="menu" aria-expanded={quickOpen} onClick={() => setQuickOpen(!quickOpen)}>
              <Plus size={20} aria-hidden="true" />{t('dashboard.addRecord')}<ChevronDown size={16} aria-hidden="true" className="-mr-1" />
            </button>
            {quickOpen ? (
              <div ref={menuRef} role="menu" aria-label={t('dashboard.addRecord')} className="glass-pop absolute right-0 z-30 mt-2 w-64 p-2">
                {actions.map((a) => (
                  <Link key={a.key} role="menuitem" to={a.to} onClick={() => setQuickOpen(false)} className="flex min-h-[44px] items-center gap-3 rounded-full px-3 text-[15px] font-medium text-ink hover:bg-white/70 focus-visible:bg-white/70">
                    <Plus size={18} aria-hidden="true" />{t(a.labelKey)}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </header>
  );
}

/* -------------------------------------------------------------------------- */

const HEADLINE_CLASS = 'max-w-xl text-[clamp(1.875rem,1.2rem+1.6vw,2.75rem)] font-bold leading-[1.08] tracking-[-0.03em]';
const em = <em className="serif-em text-[1.08em]" />;

function HeroCard({ s, role, fulfil, onTime, dueWeek, inProduction, anyBatches, artisans, className }) {
  const { t } = useTranslation();

  if (!fulfil && !anyBatches) {
    const startTo = can(role, BATCH_CREATE_ROLES) ? '/batches/new' : role === 'ARTISAN' ? '/my-work' : can(role, BATCH_ROLES) ? '/batches' : null;
    return (
      <AccentCard className={['flex min-h-[320px] flex-col justify-between gap-6 p-7 sm:p-9', className].join(' ')}>
        <Chip tone="white"><Sparkles size={14} aria-hidden="true" />{t(`welcome.${(role ?? 'manager').toLowerCase()}Title`)}</Chip>
        <div>
          <h2 className={HEADLINE_CLASS}><Trans i18nKey="dashboard.hero.startFirst" components={{ em }} /></h2>
          <p className="mt-3 max-w-lg text-[16px] text-white/90">{t('dashboard.hero.startFirstBody')}</p>
        </div>
        {startTo ? (
          <div><Link to={startTo} className="btn-pill btn-white">{role === 'ARTISAN' ? t('nav.myWork') : t('dashboard.hero.startBatch')} <ArrowUpRight size={18} aria-hidden="true" /></Link></div>
        ) : null}
      </AccentCard>
    );
  }

  const tone = dueWeek !== null ? (dueWeek >= 5 ? 'busy' : dueWeek >= 1 ? 'steady' : 'calm') : fulfil && fulfil.pct >= 70 ? 'strong' : 'steady';
  const stats = [
    s.batches ? { key: 'active', label: t('dashboard.hero.activeBatches'), value: s.batches.active } : null,
    dueWeek !== null ? { key: 'due', label: t('dashboard.hero.dueThisWeek'), value: dueWeek } : null,
    onTime !== null ? { key: 'ontime', label: t('dashboard.hero.onTime'), value: `${onTime}%` } : null,
  ].filter(Boolean);
  const summary = fulfil && dueWeek !== null
    ? t('dashboard.hero.summary', { pct: fulfil.pct, count: dueWeek })
    : fulfil ? t('dashboard.hero.summaryFulfil', { pct: fulfil.pct })
      : dueWeek !== null ? t('dashboard.hero.summaryDue', { count: dueWeek })
        : t('dashboard.hero.summaryNoOrders');
  const present = s.attendanceToday?.present;
  const chip = inProduction !== null && typeof present === 'number' ? t('dashboard.hero.chip', { batches: inProduction, artisans: present })
    : inProduction !== null ? t('dashboard.hero.chipBatches', { count: inProduction })
      : typeof present === 'number' ? t('dashboard.hero.chipArtisans', { count: present })
        : t(`welcome.${(role ?? 'manager').toLowerCase()}Title`);
  const ring = fulfil?.pct ?? 0;
  const SIZE = 200;

  return (
    <AccentCard className={['grid gap-8 p-7 sm:p-9 md:grid-cols-[1fr_auto] md:items-center', className].join(' ')}>
      <div className="min-w-0">
        <Chip tone="white"><span className="h-2 w-2 rounded-full bg-[#9BE38F]" aria-hidden="true" />{chip}</Chip>
        <h2 className={['mt-5', HEADLINE_CLASS].join(' ')}>
          <Trans i18nKey="dashboard.hero.headline2" values={{ word: t(`dashboard.hero.words.${tone}`) }} components={{ em }} />
        </h2>
        <p className="mt-3 max-w-lg text-[16px] leading-relaxed text-white/90">{summary}</p>
        {stats.length ? (
          <dl className="mt-6 grid max-w-lg" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
            {stats.map((stat, i) => (
              <div key={stat.key} className={['flex flex-col-reverse pr-3', i > 0 ? 'border-l border-white/30 pl-4 sm:pl-5' : ''].join(' ')}>
                <dt className="mt-1 text-[14px] text-white/90">{stat.label}</dt>
                <dd className="display-num text-[32px] leading-none">{stat.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <div className="mt-7 flex flex-wrap gap-3">
          {can(role, BATCH_ROLES) && role !== 'ARTISAN' ? <Link to="/batches" className="btn-pill btn-white">{t('dashboard.hero.viewBatches')} <ArrowUpRight size={18} aria-hidden="true" /></Link> : null}
          {can(role, ARTISAN_CREATE_ROLES) ? <Link to="/artisans/new" className="btn-pill btn-outline-white"><Plus size={18} aria-hidden="true" />{t('dashboard.hero.addArtisan')}</Link> : null}
        </div>
      </div>
      {fulfil || s.orders ? (
        <div className="relative mx-auto" style={{ width: SIZE + 40, height: SIZE + 40 }}>
          <div className="absolute left-5 top-5">
            <ProgressRing pct={ring} size={SIZE} label={fulfil ? t('dashboard.hero.ringLabel2', { pct: ring }) : t('dashboard.hero.noOrdersMonth')}>
              {fulfil ? (
                <>
                  <span className="display-num text-[48px] leading-none">{ring}%</span>
                  <span className="ab-ring-label mt-1.5 text-[15px] text-white/90">{t('dashboard.hero.fulfilled')}</span>
                </>
              ) : <span className="max-w-[120px] text-[14px] text-white/90">{t('dashboard.hero.noOrdersMonth')}</span>}
            </ProgressRing>
          </div>
          {artisans.slice(0, 6).map((a, i, arr) => {
            const angle = (-165 + (i * 150) / Math.max(1, arr.length - 1)) * (Math.PI / 180);
            const r = SIZE / 2 + 6;
            const c = (SIZE + 40) / 2;
            return (
              <span key={a.id ?? i} className="absolute" style={{ left: c + r * Math.cos(angle) - 17, top: c + r * Math.sin(angle) - 17 }}>
                <Avatar name={a.name} size={34} title={a.name} />
              </span>
            );
          })}
          {artisans.length ? <span className="sr-only">{t('dashboard.hero.activeArtisans', { names: artisans.slice(0, 6).map((a) => a.name).join(', ') })}</span> : null}
        </div>
      ) : null}
    </AccentCard>
  );
}

/* -------------------------------------------------------------------------- */

const KIND_STYLE = {
  deadline: { bar: 'bg-[#D08A1E]', Icon: Users },
  batch: { bar: 'bg-accent-700', Icon: Package },
  delivery: { bar: 'bg-[#2F6B3A]', Icon: Truck },
};

function TodayCard({ events, today, loading, available, role, onQuickCreate }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language?.startsWith('ta') ? 'ta-IN' : 'en-IN';
  const todayKey = dayKey(today);
  const [selected, setSelected] = useState(todayKey);
  const week = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(today), i));
  const weekKeys = new Set(week.map(dayKey));
  const daysWithEvents = new Set(events.map((e) => e.date));
  const weekCount = events.filter((e) => weekKeys.has(e.date)).length;
  const dayEvents = events.filter((e) => e.date === selected);
  const monthYear = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(today);
  const weekdayLong = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(today);
  const narrow = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });
  const canCreate = quickCreateFor(role).some((a) => QUICK_KEYS.includes(a.key));

  return (
    <GlassCard delay={0.05} className="flex flex-col p-6 sm:p-7">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="display-num text-[80px] leading-[0.9] text-accent-700">{today.getDate()}</p>
          <p className="mt-2 text-[18px] font-semibold text-ink">{weekdayLong}</p>
          <p className="text-[14px] text-ink-2">{monthYear}{available ? ` · ${t(weekCount === 1 ? 'dashboard.today.eventsOne' : 'dashboard.today.eventsMany', { count: weekCount })}` : ''}</p>
        </div>
        {can(role, BATCH_ROLES) && role !== 'ARTISAN' ? (
          <Link to="/batches" className="icon-btn" aria-label={t('dashboard.today.openSchedule')} title={t('dashboard.today.openSchedule')}><CalendarDays size={20} aria-hidden="true" /></Link>
        ) : null}
      </div>

      <div className="glass-inset mt-5 grid grid-cols-7 gap-1 p-1.5" role="group" aria-label={t('dashboard.today.week')}>
        {week.map((d) => {
          const key = dayKey(d);
          const isToday = key === todayKey;
          const isSelected = key === selected;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelected(key)}
              aria-pressed={isSelected}
              aria-label={`${formatDateIN(d, i18n.language)}${daysWithEvents.has(key) ? ` · ${t('dashboard.today.hasItems')}` : ''}`}
              className={[
                'flex min-h-[58px] flex-col items-center justify-center rounded-[14px] text-[13px] transition-colors',
                isToday ? 'bg-accent-700 text-white' : isSelected ? 'bg-white text-ink shadow-knob' : 'text-ink hover:bg-white/60',
                isSelected && isToday ? 'ring-2 ring-white ring-offset-2 ring-offset-[rgb(var(--accent-700))]' : '',
              ].join(' ')}
            >
              <span className={isToday ? 'text-white' : 'text-ink-2'}>{narrow.format(d)}</span>
              <span className="text-[15px] font-semibold">{d.getDate()}</span>
              <span className={['mt-0.5 h-1.5 w-1.5 rounded-full', daysWithEvents.has(key) ? (isToday ? 'bg-white' : 'bg-accent-700') : 'bg-transparent'].join(' ')} aria-hidden="true" />
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex-1 space-y-2">
        {!available ? <p className="py-4 text-[14px] text-ink-2">{t('dashboard.today.noAccess')}</p>
          : loading ? <div className="ab-skeleton h-16 rounded-[18px]" />
          : dayEvents.length === 0 ? (
            <p className="flex flex-wrap items-center gap-1.5 py-5 text-[15px] text-ink-2">
              <span aria-hidden="true" className="text-accent-700">✦</span>
              {t('dashboard.today.clearDay')}
              {canCreate ? <button type="button" onClick={onQuickCreate} className="font-bold text-ink underline decoration-accent-700 decoration-2 underline-offset-4 hover:text-accent-700">{t('dashboard.today.addSomething')}</button> : null}
            </p>
          )
          : dayEvents.slice(0, 4).map((event, i) => {
            const { bar, Icon } = KIND_STYLE[event.kind];
            return (
              <Link key={event.id} to={event.to} className="glass-inset flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-white/80">
                <span className="min-w-[3.5rem] shrink-0 whitespace-nowrap text-[13px] font-semibold text-ink-2">{t('dashboard.today.allDay')}</span>
                <span className={['h-9 w-1 shrink-0 rounded-full', bar].join(' ')} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-ink">{t(`dashboard.today.kind.${event.kind}`, { ref: event.title })}</span>
                  {event.meta ? <span className="flex items-center gap-1 truncate text-[13px] text-ink-2"><Icon size={13} aria-hidden="true" />{event.meta}</span> : null}
                </span>
                {i === 0 && selected >= todayKey ? <Chip tone="accent">{t('dashboard.today.next')}</Chip> : null}
              </Link>
            );
          })}
        {dayEvents.length > 4 ? <p className="px-1 text-[13px] text-ink-2">{t('dashboard.today.more', { count: dayEvents.length - 4 })}</p> : null}
      </div>
    </GlassCard>
  );
}

/* -------------------------------------------------------------------------- */

function KpiCard({ icon, label, value, sub, trend, spark, sparkLabel, accent = false, to, delay = 0 }) {
  const Card = accent ? AccentCard : GlassCard;
  const body = (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-2">
        <IconTile icon={icon} tone="white" size={52} round />
        {trend !== null && trend !== undefined ? <TrendChip pct={trend} onAccent={accent} /> : null}
      </div>
      <p className={['display-num mt-5 text-[48px] leading-none', accent ? 'text-white' : 'text-ink'].join(' ')}>{value}</p>
      <p className={['mt-3 text-[16px] font-bold', accent ? 'text-white' : 'text-ink'].join(' ')}>{label}</p>
      {sub ? <p className={['mt-1 text-[14px] leading-snug', accent ? 'text-white/90' : 'text-ink-2'].join(' ')}>{sub}</p> : null}
      {spark ? <div className="mt-auto flex justify-end pt-3"><Sparkline values={spark} width={120} height={36} color={accent ? '#ffffff' : 'rgb(var(--accent-700))'} label={sparkLabel} /></div> : null}
    </div>
  );
  return (
    <Card delay={delay} interactive={Boolean(to)} className="p-5 sm:p-6">
      {to ? <Link to={to} className="block h-full rounded-[24px] outline-offset-4">{body}</Link> : body}
    </Card>
  );
}

function KpiRow({ s, value30, partial, wages, canBatches, statusCount, laneCount, batches, today }) {
  const { t } = useTranslation();
  const cards = [];
  if (s.batches) {
    const qc = canBatches ? statusCount('PENDING_QC') : null;
    const queued = canBatches ? laneCount(['PLANNED', 'MATERIAL_ISSUED']) : null;
    cards.push({
      key: 'batches', icon: Factory, label: t('m7.dashboard.activeBatches'), value: <CountUp value={s.batches.active} />,
      sub: qc !== null && queued !== null ? t('dashboard.kpi.batchesSub2', { qc, queued }) : t('m7.dashboard.completionPct', { pct: s.productionCompletionPct ?? 0 }),
      spark: batches ? batchesStartedPerWeek(batches, today) : null, sparkLabel: t('dashboard.kpi.batchesSpark'), to: '/batches',
    });
  }
  if (typeof s.lowStockCount === 'number') {
    cards.push({ key: 'lowStock', icon: Boxes, label: t('dashboard.kpi.inventoryAlerts'), value: <CountUp value={s.lowStockCount} />, sub: t('dashboard.kpi.lowStockSub2', { count: s.lowStockCount }), to: '/inventory' });
  }
  if (value30) {
    cards.push({
      key: 'revenue', accent: true, icon: IndianRupee, label: t('dashboard.kpi.revenue'), value: formatPaiseCompact(value30.current),
      sub: value30.previous !== null ? t('dashboard.kpi.revenueSub', { prev: formatPaiseCompact(value30.previous) }) : partial ? t('dashboard.kpi.partial') : t('dashboard.kpi.noHistory'),
      trend: value30.pct,
      // 3-day buckets of real daily totals keep the sparkline legible.
      spark: value30.daily.some((v) => v > 0) ? Array.from({ length: 10 }, (_, i) => value30.daily.slice(i * 3, i * 3 + 3).reduce((a, b) => a + b, 0)) : null,
      sparkLabel: t('dashboard.kpi.sparkLabel'), to: '/orders',
    });
  }
  if (wages) {
    cards.push({
      key: 'wages', icon: Wallet, label: t('dashboard.kpi.wages'), value: formatPaiseCompact(wages.total),
      sub: t('dashboard.kpi.wagesSub', { count: wages.artisans }), trend: wages.pct,
      spark: wages.daily.some((v) => v > 0) ? wages.daily : null, sparkLabel: t('dashboard.kpi.wagesSpark'), to: '/wages',
    });
  } else if (s.attendanceToday) {
    const pct = s.attendanceToday.total > 0 ? Math.min(100, Math.round((s.attendanceToday.present / s.attendanceToday.total) * 100)) : 0;
    cards.push({ key: 'attendance', icon: Users, label: t('m7.dashboard.attendanceToday'), value: `${s.attendanceToday.present} / ${s.attendanceToday.total}`, sub: t('dashboard.kpi.attendanceSub', { pct }) });
  }
  if (cards.length === 0) return null;
  return (
    <div className={['grid gap-6 sm:grid-cols-2', cards.length >= 4 ? 'xl:grid-cols-4' : cards.length === 3 ? 'xl:grid-cols-3' : ''].join(' ')}>
      {cards.map(({ key, ...card }, i) => <KpiCard key={key} delay={0.05 * i} {...card} />)}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function CardHead({ label, title, to }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        {label ? <SectionLabel>{label}</SectionLabel> : null}
        <h2 className="mt-1 text-[20px] font-bold tracking-tight text-ink">{title}</h2>
      </div>
      {to ? <Link to={to} className="btn-pill btn-glass btn-sm">{t('dashboard.viewAll')} <ArrowUpRight size={16} aria-hidden="true" /></Link> : null}
    </div>
  );
}

function PipelineCard({ lanes }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...lanes.map((l) => l.count ?? 0));
  return (
    <GlassCard className="p-6">
      <CardHead label={t('dashboard.pipeline.label')} title={t('dashboard.pipeline.title')} to="/batches" />
      <ol className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label={t('dashboard.pipeline.title')}>
        {lanes.map((lane, i) => (
          <li key={lane.key} className="glass-inset relative flex flex-col justify-between p-3.5">
            <span className="flex items-center justify-between gap-1 text-[14px] font-semibold leading-tight text-ink">
              {t(`dashboard.pipeline.lanes.${lane.key}`)}
              {i < lanes.length - 1 ? <ArrowRight size={14} aria-hidden="true" className="hidden shrink-0 text-ink-2 sm:block" /> : null}
            </span>
            <span className="display-num mt-3 text-[32px] leading-none text-ink">{lane.count ?? '·'}</span>
            <span className="mt-3 h-1.5 overflow-hidden rounded-full bg-black/[.08]" aria-hidden="true">
              <span className="block h-full rounded-full bg-accent-700" style={{ width: `${((lane.count ?? 0) / max) * 100}%` }} />
            </span>
          </li>
        ))}
      </ol>
    </GlassCard>
  );
}

function ReorderCard({ query }) {
  const { t } = useTranslation();
  const items = query.data?.items ?? [];
  return (
    <GlassCard className="p-6">
      <CardHead label={t('nav.inventory')} title={t('dashboard.reorder.title')} to="/inventory" />
      <div className="mt-4">
        {query.isLoading ? <div className="ab-skeleton h-24 rounded-[18px]" />
          : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} />
          : items.length === 0 ? <p className="py-6 text-center text-[14px] text-ink-2">{t('dashboard.reorder.empty')}</p>
          : (
            <ul className="space-y-2">
              {items.slice(0, 5).map((m) => {
                const pct = m.reorderLevel > 0 ? Math.max(0, Math.min(100, Math.round((m.available / m.reorderLevel) * 100))) : 0;
                return (
                  <li key={m.id} className="glass-inset px-3.5 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate text-[14px] font-semibold text-ink">{m.name} <span className="font-normal text-ink-2">· {m.code}</span></span>
                      <span className="shrink-0 text-[13px] text-ink-2">{formatQty(m.available)} / {formatQty(m.reorderLevel)} {m.unit}</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/[.08]" aria-hidden="true"><div className="h-full rounded-full bg-[#C9822A]" style={{ width: `${pct}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          )}
      </div>
    </GlassCard>
  );
}

function RecentOrdersCard({ query, orders }) {
  const { t, i18n } = useTranslation();
  return (
    <GlassCard className="p-6">
      <CardHead label={t('nav.orders')} title={t('dashboard.recentOrders')} to="/orders" />
      <div className="mt-4">
        {query.isLoading ? <div className="ab-skeleton h-24 rounded-[18px]" />
          : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} />
          : orders.length === 0 ? <p className="py-6 text-center text-[14px] text-ink-2">{t('dashboard.noOrders')}</p>
          : (
            <ul className="divide-y divide-black/[.06]">
              {orders.slice(0, 5).map((o) => (
                <li key={o.id}>
                  <Link to={`/orders/${o.id}`} className="flex items-center gap-3 rounded-[16px] px-1 py-2.5 hover:bg-white/50">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-ink">{o.orderNo}</span>
                      <span className="block truncate text-[13px] text-ink-2">{o.customerName} · {formatDateIN(o.orderDate, i18n.language)}</span>
                    </span>
                    <span className="text-right">
                      <span className="block text-[15px] font-semibold tabular-nums text-ink">{formatPaise(o.totalPaise)}</span>
                      <StatusBadge status={o.status} label={t(`dashboard.orderStatus.${o.status}`, { defaultValue: o.status })} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
      </div>
    </GlassCard>
  );
}

function ActivityCard({ query }) {
  const { t, i18n } = useTranslation();
  const items = query.data ?? [];
  return (
    <GlassCard className="p-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <IconTile icon={Activity} tone="white" size={40} round />
          <h2 className="text-[20px] font-bold tracking-tight text-ink">{t('m7.dashboard.activityTitle')}</h2>
        </div>
        <Link to="/activity" className="btn-pill btn-glass btn-sm">{t('dashboard.viewAll')}</Link>
      </div>
      <div className="mt-4">
        {query.isLoading ? <LoadingState /> : items.length === 0 ? <EmptyState title={t('m7.dashboard.activityEmpty')} /> : (
          <ul className="divide-y divide-black/[.06] text-[14px]">
            {items.slice(0, 6).map((a) => {
              const style = ACTIVITY_STYLE[activityType(a.action)];
              return (
                <li key={a.id} className="flex items-center gap-3 py-2.5">
                  <IconTile icon={style.icon} tone={style.tone} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold text-ink">{actorLabel(t, a.actorRole)}</span> <span className="text-ink-2">{actionLabel(t, a.action).toLowerCase()}</span>
                    {a.summary ? <span className="block truncate text-ink-2">{a.summary}</span> : null}
                  </span>
                  <time dateTime={a.at} className="shrink-0 text-[13px] text-ink-2">{formatRelative(a.at, i18n.language)}</time>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </GlassCard>
  );
}

export default DashboardPage;
