// Локальная замена MCP ЮKassa с create_payment, get_payment и get_payments.
// Нужна, чтобы проверять сценарий без токена. Запуск: bun run mcp:fake
//   GET  /pay/:id            — «оплатить» платёж (succeeded), ?cancel=1 — отменить
//   POST /control/drop-next  — следующий create_payment создаст платёж, но оборвёт ответ
import { randomUUID } from 'node:crypto';
import { createServer, IncomingMessage } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

const port = Number(process.env.FAKE_MCP_PORT ?? 3999);
const origin = `http://localhost:${port}`;

interface Payment {
  id: string;
  status: 'pending' | 'succeeded' | 'canceled';
  amount: { value: string; currency: string };
  description?: string;
  confirmation_url?: string;
  created_at: string;
}

const payments = new Map<string, Payment>();
let dropNext = false;

const json = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
});

function createPayment(amount: Payment['amount'], description?: string): Payment {
  const id = randomUUID();
  const payment: Payment = {
    id,
    status: 'pending',
    amount,
    description,
    confirmation_url: `${origin}/pay/${id}`,
    created_at: new Date().toISOString(),
  };
  payments.set(id, payment);
  return payment;
}

function view(payment: Payment) {
  if (payment.status === 'pending') return payment;
  return { ...payment, confirmation_url: undefined };
}

function mcpServer() {
  const server = new McpServer({ name: 'fake-yookassa', version: '0.0.1' });
  server.registerTool(
    'create_payment',
    {
      description: 'Создание платежа (фейк)',
      inputSchema: {
        amount: z.object({ value: z.string(), currency: z.string() }),
        description: z.string().max(128).optional(),
        gateway_id: z.string().optional(),
      },
    },
    ({ amount, description }) => json(view(createPayment(amount, description))),
  );
  server.registerTool(
    'get_payment',
    { description: 'Получение платежа (фейк)', inputSchema: { id: z.string() } },
    ({ id }) => {
      const payment = payments.get(id);
      return payment
        ? json(view(payment))
        : { isError: true, content: [{ type: 'text' as const, text: 'Платёж не найден' }] };
    },
  );
  server.registerTool(
    'get_payments',
    {
      description: 'Список платежей (фейк)',
      inputSchema: {
        created_at_gte: z.string().optional(),
        created_at_lte: z.string().optional(),
        status: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
        next_cursor: z.string().optional(),
      },
    },
    ({ created_at_gte, created_at_lte, status, limit }) => {
      const from = created_at_gte ? Date.parse(created_at_gte) : -Infinity;
      const to = created_at_lte ? Date.parse(created_at_lte) : Infinity;
      const items = [...payments.values()]
        .filter((payment) => {
          const at = Date.parse(payment.created_at);
          return at >= from && at <= to && (!status || payment.status === status);
        })
        .slice(0, limit ?? 10)
        .map(view);
      return json({ items });
    },
  );
  return server;
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : undefined;
}

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', origin);
  const payMatch = /^\/pay\/([\w-]+)$/.exec(url.pathname);
  if (request.method === 'GET' && payMatch) {
    const payment = payments.get(payMatch[1]);
    if (!payment || payment.status !== 'pending') {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Платёж не ожидает оплаты');
      return;
    }
    payment.status = url.searchParams.has('cancel') ? 'canceled' : 'succeeded';
    response
      .writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      .end(`Фейковая оплата: ${payment.id} → ${payment.status}`);
    return;
  }
  if (request.method === 'POST' && url.pathname === '/control/drop-next') {
    dropNext = true;
    response.writeHead(204).end();
    return;
  }
  if (!request.headers.authorization?.startsWith('Bearer ')) {
    response.writeHead(401).end();
    return;
  }
  const body = await readBody(request);
  const call = body as { method?: string; params?: { name?: string; arguments?: Payment } };
  if (dropNext && call?.method === 'tools/call' && call.params?.name === 'create_payment') {
    dropNext = false;
    const args = call.params.arguments!;
    const payment = createPayment(args.amount, args.description);
    console.log(`drop-next: created ${payment.id}, dropping the response`);
    request.socket.destroy();
    return;
  }
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = mcpServer();
  response.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(request, response, body);
}).listen(port, () => console.log(`Fake YooKassa MCP: ${origin}`));
