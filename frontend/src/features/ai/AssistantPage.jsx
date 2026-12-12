/**
 * Manufacturing Insights Assistant & Agri Chatbot (/ai, `?tab=chatbot`).
 * Insights: existing rule-based `/ai/ask` (non-generative, tool-grounded).
 * Chatbot: existing authenticated Node proxy `POST /api/ai/chatbot` (never
 * FastAPI directly); timeout/response contracts unchanged. Sources, route
 * type and warnings render only when the backend returns them.
 */
import { useContext, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { RotateCcw, Send, Sparkles, Trash2, Wrench } from 'lucide-react';
import { getAiTools, askAi, askChatbot } from '../../api/ai.js';
import { apiErrorMessage } from '../../api/client.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { ErrorState, LoadingState } from '../../components/States.jsx';
import { AiOrb, Avatar, Chip, GlassCard, IconTile } from '../../components/glass/Glass.jsx';
import { AuthContext } from '../../auth/AuthProvider.jsx';
import { formatTimeIN } from '../../lib/format.js';

export function AssistantPage() {
  const { t, i18n } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') === 'chatbot' ? 'chatbot' : 'insights';
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [chatError, setChatError] = useState('');
  const [lastFailedQuestion, setLastFailedQuestion] = useState('');

  function setActiveTab(tab) {
    const next = new URLSearchParams(searchParams);
    if (tab === 'chatbot') next.set('tab', 'chatbot');
    else next.delete('tab');
    setSearchParams(next, { replace: true });
  }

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
          at: Date.now(),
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
    setMessages((prev) => [...prev, { id: `user-${Date.now()}-${prev.length}`, role: 'user', text: trimmed, at: Date.now() }]);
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

  // Tab title follows the active tab (restored to the app name on leave).
  useEffect(() => {
    const name = activeTab === 'chatbot' ? t('chat.name') : t('m7.ai.tabs.insights');
    document.title = `${name} · AgriByte`;
    return () => { document.title = 'AgriByte'; };
  }, [activeTab, t]);

  const tabClass = (active) => [
    'relative min-h-[40px] rounded-full px-4 text-sm font-semibold transition-colors',
    active ? 'text-white' : 'text-ink-2 hover:text-ink',
  ].join(' ');

  return (
    <section className="max-w-[1100px]">
      <PageHeader title={t('m7.ai.title')} subtitle={t('m7.ai.subtitle')} />

      <div role="tablist" aria-label={t('m7.ai.title')} className="glass-inset mb-5 inline-flex gap-1 p-1">
        {[
          ['insights', t('m7.ai.tabs.insights'), Sparkles],
          ['chatbot', t('chat.name'), null],
        ].map(([key, label, Icon]) => (
          <button key={key} type="button" role="tab" id={`ai-tab-${key}`} aria-controls={`ai-panel-${key}`} aria-selected={activeTab === key} onClick={() => setActiveTab(key)} className={tabClass(activeTab === key)}>
            {activeTab === key ? <motion.span layoutId="ai-tab" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 420, damping: 34 }} /> : null}
            <span className="relative inline-flex items-center gap-2">
              {Icon ? <Icon size={15} aria-hidden="true" /> : <AiOrb size={16} />}
              {label}
            </span>
          </button>
        ))}
      </div>

      {activeTab === 'insights' ? (
        <GlassCard role="tabpanel" id="ai-panel-insights" aria-labelledby="ai-tab-insights" className="space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-3">
            <IconTile icon={Sparkles} tone="lavender" size={40} round />
            <Chip tone="neutral">{t('m7.ai.badge')}</Chip>
          </div>

          {toolsQuery.isLoading ? <LoadingState /> : toolsQuery.isError ? <ErrorState message={apiErrorMessage(toolsQuery.error)} onRetry={() => toolsQuery.refetch()} /> : (
            <div className="flex flex-wrap gap-2">
              {suggested.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="min-h-[36px] rounded-full border border-white/80 bg-white/60 px-3.5 py-1.5 text-left text-[13px] font-medium text-ink-2 shadow-knob transition-colors hover:bg-white hover:text-ink"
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

          <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
            <input
              aria-label={t('m7.ai.inputLabel')}
              className="glass-input flex-1"
              placeholder={t('m7.ai.placeholder')}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <Button type="submit" disabled={askMutation.isPending || !question.trim()}>
              {askMutation.isPending ? t('common.working') : t('m7.ai.ask')}
            </Button>
          </form>

          {error ? <ErrorState message={error} /> : null}

          {result ? (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="glass-inset space-y-3 p-5">
              <div className="flex items-start gap-3">
                <AiOrb size={28} className="mt-0.5" />
                <p className="text-[15px] leading-relaxed text-ink">{result.answer}</p>
              </div>
              <p className="flex flex-wrap items-center gap-1.5 pl-10 text-xs text-ink-muted">
                <Wrench size={13} aria-hidden="true" />
                {t('m7.ai.toolsUsed')}: {(result.toolsUsed ?? []).length > 0 ? result.toolsUsed.join(', ') : t('m5.myWork.none')}
              </p>
            </motion.div>
          ) : null}
        </GlassCard>
      ) : (
        <GlassCard role="tabpanel" id="ai-panel-chatbot" aria-labelledby="ai-tab-chatbot" className="flex flex-col p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <AiOrb size={44} label={t('chat.name')} />
              <div className="min-w-0">
                <h2 className="card-title">{t('chat.name')}</h2>
                <p className="text-[14px] text-ink-2">{t('chat.subtitle')}</p>
              </div>
              <Chip tone="lavender" className="hidden sm:inline-flex">{t('m7.ai.chatbot.badge')}</Chip>
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={clearChat} disabled={messages.length === 0 && !chatError}>
              <Trash2 size={14} aria-hidden="true" />{t('m7.ai.chatbot.clear')}
            </Button>
          </div>

          <ChatLog messages={messages} pending={chatbotMutation.isPending} language={i18n.language} />

          {chatError ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[18px] border border-[#B4443F]/20 bg-[#FDE8E6]/75 px-4 py-2.5 text-sm text-[#8C2F2B]" role="alert">
              <span>{chatError}</span>
              {lastFailedQuestion ? (
                <Button type="button" variant="secondary" size="sm" onClick={retryLastChat} disabled={chatbotMutation.isPending}>
                  <RotateCcw size={14} aria-hidden="true" />{t('m7.ai.chatbot.retry')}
                </Button>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={submitChat} className="mt-3 flex items-center gap-2 rounded-full border border-white/85 bg-white/70 p-1.5 pl-4 shadow-knob focus-within:ring-2 focus-within:ring-accent-700/30">
            <input
              aria-label={t('chat.placeholder')}
              className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-muted"
              placeholder={t('chat.placeholder')}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <Button type="submit" disabled={chatbotMutation.isPending || !chatInput.trim()}>
              <Send size={15} aria-hidden="true" />
              {chatbotMutation.isPending ? t('common.working') : t('m7.ai.chatbot.send')}
            </Button>
          </form>
        </GlassCard>
      )}
    </section>
  );
}

function ChatLog({ messages, pending, language }) {
  const { t } = useTranslation();
  const user = useContext(AuthContext)?.user; // optional: page also renders in isolation (tests)
  const endRef = useRef(null);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' }); }, [messages.length, pending]);

  return (
    <div className="scroll-soft mt-4 max-h-[min(56vh,560px)] min-h-[300px] space-y-4 overflow-y-auto rounded-[24px] bg-white/[.28] p-4" aria-live="polite">
      {messages.length === 0 && !pending ? (
        <div className="flex items-end gap-2.5">
          <AiOrb size={30} label={t('chat.name')} className="mb-1" />
          <div className="glass-inset max-w-[82%] space-y-1.5 !rounded-[22px] !rounded-bl-[8px] px-4 py-3 text-[15px] leading-relaxed text-ink">
            <p className="text-[12px] font-semibold text-ink-muted">{t('chat.name')}</p>
            <p>{t('chat.welcome')}</p>
          </div>
        </div>
      ) : null}

      {messages.map((msg) => {
        const mine = msg.role === 'user';
        return (
          <motion.div key={msg.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={`flex items-end gap-2.5 ${mine ? 'justify-end' : 'justify-start'}`}>
            {!mine ? <AiOrb size={30} label={t('chat.name')} className="mb-5" /> : null}
            <div className={`flex max-w-[82%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
              <div className={['space-y-1.5 px-4 py-3 text-[15px] leading-relaxed', mine ? 'rounded-[22px] rounded-br-[8px] bg-[#161212] text-white' : 'glass-inset !rounded-[22px] !rounded-bl-[8px] text-ink'].join(' ')}>
                <p className={`text-[12px] font-semibold ${mine ? 'text-white/75' : 'text-ink-muted'}`}>
                  {mine ? t('m7.ai.chatbot.you') : t('chat.name')}
                </p>
                <p className="whitespace-pre-wrap">{msg.text}</p>
                {!mine && (msg.sourcesCount > 0 || msg.routeType) ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {msg.sourcesCount > 0 ? <Chip tone="info">{t('m7.ai.chatbot.sourcesCount', { count: msg.sourcesCount })}</Chip> : null}
                    {msg.routeType ? <Chip tone="neutral">{t(`aiChat.route.${msg.routeType}`, { defaultValue: msg.routeType })}</Chip> : null}
                  </div>
                ) : null}
                {!mine && msg.warnings?.length > 0 ? <p className="text-[12px] text-[#7A4708]">{msg.warnings.join(' ')}</p> : null}
              </div>
              {msg.at ? <time className="mt-1 px-2 text-[11px] text-ink-muted" dateTime={new Date(msg.at).toISOString()}>{formatTimeIN(msg.at, language)}</time> : null}
            </div>
            {mine ? <Avatar name={user?.name} size={30} className="mb-5" /> : null}
          </motion.div>
        );
      })}

      {pending ? (
        <div className="flex items-end gap-2.5" role="status">
          <AiOrb size={30} label={t('chat.name')} />
          <div className="glass-inset flex items-center gap-1.5 !rounded-[22px] !rounded-bl-[8px] px-4 py-3.5">
            {[0, 1, 2].map((i) => (
              <motion.span key={i} className="h-2 w-2 rounded-full bg-ink/40" animate={{ y: [0, -4, 0], opacity: [0.4, 1, 0.4] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />
            ))}
            <span className="sr-only">{t('m7.ai.chatbot.thinking')}</span>
          </div>
        </div>
      ) : null}
      <div ref={endRef} />
    </div>
  );
}

export default AssistantPage;
