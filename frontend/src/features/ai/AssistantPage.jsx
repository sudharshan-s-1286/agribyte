/** Manufacturing Insights Assistant & Vishwa Chatbot (/ai). */
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAiTools, askAi, askChatbot } from '../../api/ai.js';
import { apiErrorMessage } from '../../api/client.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { ErrorState, LoadingState } from '../../components/States.jsx';

export function AssistantPage() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState('insights');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [chatError, setChatError] = useState('');
  const [lastFailedQuestion, setLastFailedQuestion] = useState('');

  const toolsQuery = useQuery({ queryKey: ['ai', 'tools'], queryFn: getAiTools });
  const askMutation = useMutation({
    mutationFn: (q) => askAi(q),
    onSuccess: (data) => {
      setResult(data);
      setError('');
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const chatbotMutation = useMutation({
    mutationFn: (q) => askChatbot(q),
    onSuccess: (data) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}-${prev.length}`,
          role: 'assistant',
          text: data.answer,
          routeType: data.route_type,
          sourcesCount: Array.isArray(data.sources) ? data.sources.length : 0,
          warnings: Array.isArray(data.warnings) ? data.warnings : [],
        },
      ]);
      setChatError('');
      setLastFailedQuestion('');
    },
    onError: (err, submittedQuestion) => {
      setChatError(apiErrorMessage(err));
      setLastFailedQuestion(submittedQuestion);
    },
  });

  function submit(e) {
    e.preventDefault();
    if (!question.trim()) return;
    askMutation.mutate(question.trim());
  }

  function submitChat(e) {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || chatbotMutation.isPending) return;
    setMessages((prev) => [...prev, { id: `user-${Date.now()}-${prev.length}`, role: 'user', text: trimmed }]);
    setChatInput('');
    setChatError('');
    setLastFailedQuestion('');
    chatbotMutation.mutate(trimmed);
  }

  function retryLastChat() {
    if (!lastFailedQuestion || chatbotMutation.isPending) return;
    setChatError('');
    chatbotMutation.mutate(lastFailedQuestion);
  }

  function clearChat() {
    setMessages([]);
    setChatError('');
    setLastFailedQuestion('');
  }

  const suggested = toolsQuery.data?.suggestedQuestions ?? [];

  return (
    <section className="mx-auto max-w-4xl space-y-5">
      <PageHeader title={t('m7.ai.title')} subtitle={t('m7.ai.subtitle')} />

      <div role="tablist" aria-label={t('m7.ai.title')} className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'insights'}
          onClick={() => setActiveTab('insights')}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === 'insights'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          {t('m7.ai.tabs.insights')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'chatbot'}
          onClick={() => setActiveTab('chatbot')}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
            activeTab === 'chatbot'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          {t('m7.ai.tabs.chatbot')}
        </button>
      </div>

      {activeTab === 'insights' ? (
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
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <span className="inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                {t('m7.ai.chatbot.badge')}
              </span>
              <p className="text-xs text-slate-500">{t('m7.ai.chatbot.subtitle')}</p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={clearChat}
              disabled={messages.length === 0 && !chatError}
            >
              {t('m7.ai.chatbot.clear')}
            </Button>
          </div>

          <div className="min-h-[260px] max-h-[420px] overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3">
            {messages.length === 0 && !chatbotMutation.isPending ? (
              <p className="py-12 text-center text-sm text-slate-500">{t('m7.ai.chatbot.empty')}</p>
            ) : null}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm space-y-1 ${
                    msg.role === 'user'
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-900'
                  }`}
                >
                  <p className={`text-[11px] font-semibold ${msg.role === 'user' ? 'text-slate-300' : 'text-slate-500'}`}>
                    {msg.role === 'user' ? t('m7.ai.chatbot.you') : t('m7.ai.chatbot.assistant')}
                  </p>
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                  {msg.role === 'assistant' && msg.sourcesCount > 0 ? (
                    <p className="text-[11px] text-slate-500">
                      {t('m7.ai.chatbot.sourcesCount', { count: msg.sourcesCount })}
                    </p>
                  ) : null}
                  {msg.role === 'assistant' && msg.warnings?.length > 0 ? (
                    <p className="text-[11px] text-amber-700">{msg.warnings.join(' ')}</p>
                  ) : null}
                </div>
              </div>
            ))}

            {chatbotMutation.isPending ? (
              <div className="flex justify-start">
                <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-500">
                  {t('m7.ai.chatbot.thinking')}
                </div>
              </div>
            ) : null}
          </div>

          {chatError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              <span>{chatError}</span>
              {lastFailedQuestion ? (
                <Button type="button" variant="secondary" onClick={retryLastChat} disabled={chatbotMutation.isPending}>
                  {t('m7.ai.chatbot.retry')}
                </Button>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={submitChat} className="flex gap-2">
            <input
              aria-label={t('m7.ai.chatbot.placeholder')}
              className="min-h-tap flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder={t('m7.ai.chatbot.placeholder')}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <Button type="submit" disabled={chatbotMutation.isPending || !chatInput.trim()}>
              {chatbotMutation.isPending ? t('common.working') : t('m7.ai.chatbot.send')}
            </Button>
          </form>
        </div>
      )}
    </section>
  );
}
export default AssistantPage;
