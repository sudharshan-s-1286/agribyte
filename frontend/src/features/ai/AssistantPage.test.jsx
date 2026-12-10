// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../i18n/index.js';
import { AssistantPage } from './AssistantPage.jsx';

const aiApi = vi.hoisted(() => ({ getAiTools: vi.fn(), askAi: vi.fn() }));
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
