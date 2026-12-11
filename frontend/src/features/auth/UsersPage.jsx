/** ADMIN-only Users & Pending Registration Approval page. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { listUsers, updateUser } from '../../api/users.js';
import { apiErrorMessage } from '../../api/client.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';

export function UsersPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [error, setError] = useState('');

  const query = useQuery({ queryKey: ['users'], queryFn: listUsers });
  const updateMutation = useMutation({
    mutationFn: ({ id, patch }) => updateUser(id, patch),
    onSuccess: async () => {
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const users = query.data ?? [];

  return (
    <section className="mx-auto max-w-7xl space-y-5">
      <PageHeader title={t('auth.usersTitle')} subtitle={t('auth.usersSubtitle')} />
      {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p> : null}

      {query.isLoading ? <LoadingState /> : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} /> : users.length === 0 ? <EmptyState title={t('auth.usersEmpty')} /> : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">{t('m2.fields.name')}</th>
                <th className="px-4 py-3">{t('auth.identifier')}</th>
                <th className="px-4 py-3">{t('auth.role')}</th>
                <th className="px-4 py-3">{t('m2.fields.status')}</th>
                <th className="px-4 py-3">{t('m2.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-medium">{u.name}</td>
                  <td className="px-4 py-3">{u.email ?? u.phone}</td>
                  <td className="px-4 py-3">{u.role}</td>
                  <td className="px-4 py-3"><StatusBadge status={u.status} /></td>
                  <td className="px-4 py-3">
                    {u.status === 'PENDING' ? (
                      <Button size="sm" onClick={() => updateMutation.mutate({ id: u.id, patch: { status: 'ACTIVE' } })} disabled={updateMutation.isPending}>
                        {t('auth.approve')}
                      </Button>
                    ) : u.status === 'ACTIVE' ? (
                      <Button size="sm" variant="secondary" onClick={() => updateMutation.mutate({ id: u.id, patch: { status: 'INACTIVE' } })} disabled={updateMutation.isPending}>
                        {t('auth.deactivate')}
                      </Button>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => updateMutation.mutate({ id: u.id, patch: { status: 'ACTIVE' } })} disabled={updateMutation.isPending}>
                        {t('auth.activate')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
export default UsersPage;
