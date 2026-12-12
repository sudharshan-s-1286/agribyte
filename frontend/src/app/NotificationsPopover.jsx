/** Notifications popover — latest real audit events (ADMIN/MANAGER). */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { Popover } from './Popover.jsx';
import { useShell } from './ShellContext.js';
import { ACTIVITY_STYLE, activityType, actionLabel, actorLabel } from './activityMeta.js';
import { IconTile } from '../components/glass/Glass.jsx';
import { formatRelative } from '../lib/format.js';

export function NotificationsPopover({ open, onClose, anchorRef }) {
  const { t, i18n } = useTranslation();
  const { notifications } = useShell();
  const { items, unreadCount, isUnread, markAllRead, query } = notifications;

  return (
    <Popover open={open} onClose={onClose} anchorRef={anchorRef} label={t('shell.notifications')}>
      <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
        <h2 className="text-lg font-bold tracking-tight text-ink">{t('shell.notifications')}</h2>
        <button type="button" onClick={markAllRead} disabled={unreadCount === 0} className="rounded-full px-2 py-1 text-sm font-semibold text-accent-900 hover:underline disabled:text-ink-muted disabled:no-underline">
          {t('shell.markAllRead')}
        </button>
      </div>
      <div className="scroll-soft max-h-[46vh] overflow-y-auto px-2">
        {query?.isLoading ? <p className="px-4 py-6 text-sm text-ink-muted" role="status">{t('common.loading')}</p> : null}
        {!query?.isLoading && items.length === 0 ? <p className="px-4 py-6 text-sm text-ink-muted">{t('m7.dashboard.activityEmpty')}</p> : null}
        <ul>
          {items.slice(0, 8).map((item) => {
            const style = ACTIVITY_STYLE[activityType(item.action)];
            const unread = isUnread(item);
            return (
              <li key={item.id} className={['flex items-start gap-3 rounded-[20px] px-3 py-3', unread ? 'bg-white/75' : ''].join(' ')}>
                <IconTile icon={style.icon} tone={style.tone} size={36} round />
                <div className="min-w-0 flex-1 text-sm leading-snug">
                  <p className="text-ink"><span className="font-semibold">{actorLabel(t, item.actorRole)}</span> <span className="text-ink-2">{actionLabel(t, item.action).toLowerCase()}</span></p>
                  {item.summary ? <p className="truncate text-ink-2">{item.summary}</p> : null}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <time dateTime={item.at} className="text-xs text-ink-muted">{formatRelative(item.at, i18n.language)}</time>
                  {unread ? <span className="h-2 w-2 rounded-full bg-[#E5484D]" aria-label={t('shell.unread')} /> : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="p-3">
        <Link to="/activity" onClick={onClose} className="btn-pill btn-glass w-full">
          {t('shell.viewAllActivity')} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </Popover>
  );
}

export default NotificationsPopover;
