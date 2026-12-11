import { beforeEach, expect, test, vi } from 'vitest';

const clientMock = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}));

vi.mock('./client.js', () => ({
  apiClient: clientMock,
}));

import { askAi, askChatbot, inventoryRecommendation } from './ai.js';

beforeEach(() => {
  vi.clearAllMocks();
});

test('askChatbot uses 90000 ms timeout without altering global or other AI endpoints', async () => {
  clientMock.post.mockResolvedValue({ data: { data: { answer: 'ok' } } });

  await askChatbot('What is the workflow?');
  expect(clientMock.post).toHaveBeenCalledWith('/ai/chatbot', { question: 'What is the workflow?' }, { timeout: 90000 });

  await askAi('Status?');
  expect(clientMock.post).toHaveBeenCalledWith('/ai/ask', { question: 'Status?' });

  await inventoryRecommendation('507f1f77bcf86cd799439011');
  expect(clientMock.post).toHaveBeenCalledWith('/ai/inventory-recommendation', { orderId: '507f1f77bcf86cd799439011' });
});
