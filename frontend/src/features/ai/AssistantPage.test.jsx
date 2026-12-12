// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { AssistantPage } from './AssistantPage.jsx';

const aiApi = vi.hoisted(() => ({ getAiTools: vi.fn(), askAi: vi.fn(), askChatbot: vi.fn() }));
vi.mock('../../api/ai.js', () => aiApi);

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  aiApi.getAiTools.mockResolvedValue({
    tools: [{ name: 'get_material_shortages', description: 'Shortages' }],
    suggestedQuestions: ['What is short for ORD-2026-0001?'],
  });
  aiApi.askAi.mockResolvedValue({
    answer: 'ORD-2026-0001 is short of 2 material(s).',
    toolsUsed: ['get_material_shortages'],
    source: 'node-template',
    isGenerative: false,
  });
});

test('AssistantPage renders Rule-based badge, suggested chips, and live tool answer', async () => {
  renderPage();
  expect(screen.getByText('Rule-based, data-grounded')).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('button', { name: 'What is short for ORD-2026-0001?' })).toBeTruthy());

  fireEvent.click(screen.getByRole('button', { name: 'What is short for ORD-2026-0001?' }));
  await waitFor(() => expect(screen.getByText('ORD-2026-0001 is short of 2 material(s).')).toBeTruthy());
  expect(screen.getByText(/get_material_shortages/)).toBeTruthy();
});

test('Agri Chatbot tab sends message, handles error/retry, and clears conversation', async () => {
  aiApi.askChatbot
    .mockRejectedValueOnce(new Error('AI service unavailable'))
    .mockResolvedValueOnce({
      answer: 'Weaving is followed by dyeing and finishing.',
      sources: [{ document_id: 'doc-1', source: 'sop.pdf' }],
      route_type: 'document_rag',
      warnings: [],
    });

  renderPage();
  fireEvent.click(screen.getByRole('tab', { name: 'Agri Chatbot' }));
  expect(screen.getByText('Document RAG & Live ERP Chatbot')).toBeTruthy();

  const input = screen.getByPlaceholderText('Ask about crops, prices or your records');
  fireEvent.change(input, { target: { value: 'What is the workflow?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));

  await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  expect(aiApi.askChatbot).toHaveBeenCalledWith('What is the workflow?');

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.getByText('Weaving is followed by dyeing and finishing.')).toBeTruthy());
  expect(screen.getByText('1 source(s)')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Clear conversation' }));
  expect(screen.queryByText('Weaving is followed by dyeing and finishing.')).toBeNull();
  expect(screen.getByText("Hi, I'm Agri Chatbot. Ask me about crops, prices or your farm records.")).toBeTruthy();
  expect(document.title).toBe('Agri Chatbot · AgriByte');
  expect(document.body.textContent).not.toMatch(/vishwa/i);
});
