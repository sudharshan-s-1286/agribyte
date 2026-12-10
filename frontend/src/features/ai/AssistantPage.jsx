/** Manufacturing Insights Assistant (/ai) — fixed-tool, non-generative (M7). */
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAiTools, askAi } from '../../api/ai.js';
import { apiErrorMessage } from '../../api/client.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { ErrorState, LoadingState } from '../../components/States.jsx';

export function AssistantPage() {
  const { t } = useTranslation();
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const toolsQuery = useQuery({ queryKey: ['ai', 'tools'], queryFn: getAiTools });
  const askMutation = useMutation({
    mutationFn: (q) => askAi(q),
    onSuccess: (data) => {
      setResult(data);
      setError('');
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  function submit(e) {
    e.preventDefault();
    if (!question.trim()) return;
    askMutation.mutate(question.trim());
  }

  const suggested = toolsQuery.data?.suggestedQuestions ?? [];

  return (
    <section className="mx-auto max-w-4xl space-y-5">
      <PageHeader title={t('m7.ai.title')} subtitle={t('m7.ai.subtitle')} />

      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <span className="inline-block rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
          {t('m7.ai.badge')}
        </span>

        {toolsQuery.isLoading ? <LoadingState /> : toolsQuery.isError ? <ErrorState message={apiErrorMessage(toolsQuery.error)} onRetry={() => toolsQuery.refetch()} /> : (
          <div className="flex flex-wrap gap-2">
            {suggested.map((q) => (
              <button
                key={q}
                type="button"
                className="rounded-full border border-slate-300 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                onClick={() => {
                  setQuestion(q);
                  askMutation.mutate(q);
                }}
              >
                {q}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={submit} className="flex gap-2">
          <input
            aria-label={t('m7.ai.inputLabel')}
            className="min-h-tap flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder={t('m7.ai.placeholder')}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <Button type="submit" disabled={askMutation.isPending || !question.trim()}>
            {askMutation.isPending ? t('common.working') : t('m7.ai.ask')}
          </Button>
        </form>

        {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p> : null}

        {result ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
            <p className="text-sm text-slate-900">{result.answer}</p>
            <p className="text-xs text-slate-500">
              {t('m7.ai.toolsUsed')}: {(result.toolsUsed ?? []).length > 0 ? result.toolsUsed.join(', ') : t('m5.myWork.none')}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
export default AssistantPage;
