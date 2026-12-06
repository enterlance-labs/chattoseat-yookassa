import { GeminiLlmService } from './gemini-llm.service';
import type { ToolDeclaration } from './llm.types';

const sampleTools: ToolDeclaration[] = [
  {
    name: 'list_events',
    description: 'Список мероприятий',
    parameters: {
      type: 'OBJECT',
      properties: { minSeats: { type: 'INTEGER' } },
    },
  },
];

describe('GeminiLlmService', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('falls back to next Gemini model on HTTP 429 and executes tool call', async () => {
    process.env.LLM_API_KEY = 'test-key';
    process.env.LLM_MODEL = 'gemini-3.5-flash';
    delete process.env.LLM_BASE_URL;

    const fetchMock = jest
      .fn()
      // 1st attempt on gemini-3.5-flash -> 429
      .mockResolvedValueOnce(new Response('rate limit', { status: 429 }))
      // 2nd attempt on gemini-3.5-flash-lite -> tool call
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ functionCall: { name: 'list_events', args: { minSeats: 2 } } }],
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      // 3rd call after tool response -> final reply
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'Есть 2 места на закат.' }] } }],
          }),
          { status: 200 },
        ),
      );
    global.fetch = fetchMock as unknown as typeof fetch;

    const executeTool = jest.fn().mockResolvedValue({ ok: true, events: [] });
    const service = new GeminiLlmService();
    const res = await service.runAgentTurn({
      systemInstruction: 'sys',
      messages: [{ role: 'user', content: 'Что есть на двоих?' }],
      tools: sampleTools,
      executeTool,
    });

    expect(res.model).toBe('gemini-3.5-flash-lite');
    expect(res.reply).toBe('Есть 2 места на закат.');
    expect(executeTool).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'list_events', args: { minSeats: 2 } }),
    );
  });

  it('supports local OpenAI-compatible endpoint (Ollama/LM Studio) without API key', async () => {
    process.env.LLM_BASE_URL = 'http://localhost:11434/v1';
    process.env.LLM_MODEL = 'qwen2.5:7b';
    delete process.env.LLM_API_KEY;
    delete process.env.GEMINI_API_KEY;

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: 'qwen2.5:7b',
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'tc_1',
                      type: 'function',
                      function: { name: 'list_events', arguments: '{"minSeats":4}' },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: 'qwen2.5:7b',
            choices: [
              {
                message: { role: 'assistant', content: 'Подобрал варианты на 4 человека.' },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    global.fetch = fetchMock as unknown as typeof fetch;

    const executeTool = jest.fn().mockResolvedValue({ ok: true, events: [] });
    const service = new GeminiLlmService();
    const res = await service.runAgentTurn({
      systemInstruction: 'sys',
      messages: [{ role: 'user', content: 'Нас четверо' }],
      tools: sampleTools,
      executeTool,
    });

    expect(res.model).toBe('qwen2.5:7b');
    expect(res.reply).toBe('Подобрал варианты на 4 человека.');
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:11434/v1/chat/completions');
    expect(executeTool).toHaveBeenCalledWith({
      id: 'tc_1',
      name: 'list_events',
      args: { minSeats: 4 },
    });
  });

  it('rejects empty finance replies and serializes array tool parameters for the real model', async () => {
    process.env.LLM_BASE_URL = 'http://localhost:11434/v1';
    const fetchMock = jest.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '' } }] }), { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(new GeminiLlmService().runAgentTurn({
      systemInstruction: 'Finance', messages: [{ role: 'user', content: 'Аудит' }], requireSubstantiveReply: true,
      tools: [{ name: 'prepare_invoices', description: 'Drafts only', parameters: { type: 'OBJECT', properties: { orderIds: { type: 'ARRAY', items: { type: 'STRING' } } } } }],
      executeTool: async () => ({ ok: true }),
    })).rejects.toThrow('Языковая модель вернула пустой ответ');
    const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(body.tools[0].function.parameters.properties.orderIds).toEqual({ type: 'array', items: { type: 'string' } });
  });
});
