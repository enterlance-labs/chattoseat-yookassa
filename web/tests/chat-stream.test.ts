import { afterEach, describe, expect, it, vi } from "vitest";
import { sendChatRequest } from "~/lib/chat.client";
import { action } from "~/routes/finance-resource";
import { snapshot } from "./finance-fixtures";

const payload = {
  profileId: "dvizh",
  sessionId: "test_session_123",
  messages: [{ role: "user" as const, content: "Проверь отмены" }],
};
const result = {
  reply: "Аудит завершён.",
  model: "test",
  toolTrace: [{ tool: "audit_finance", label: "Аудит", ok: true }],
  orderIds: [],
  invoiceIds: [],
  snapshot,
};
const encoder = new TextEncoder();
const line = (event: unknown) => encoder.encode(`${JSON.stringify(event)}\n`);

function connection() {
  let writer!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      writer = controller;
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(body, {
        headers: { "Content-Type": "application/x-ndjson" },
      }),
    ),
  );
  return {
    get writer() {
      return writer;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("live chat progress", () => {
  it("proxies the first progress chunk without buffering the complete response", async () => {
    vi.stubEnv("API_PUBLIC_URL", "http://api.example.test");
    const stream = connection();
    const pending = action({
      request: new Request("http://web.example.test/resources/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "chat_stream", payload }),
      }),
    } as never);
    stream.writer.enqueue(line({ type: "status", label: "Изучаю запрос" }));
    const response = await pending;
    expect(response).toBeInstanceOf(Response);
    if (!(response instanceof Response))
      throw new Error("Expected a streaming response");
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain("Изучаю запрос");
    stream.writer.enqueue(line({ type: "result", data: result }));
    stream.writer.close();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain(
      "Аудит завершён.",
    );
  });

  it("delivers progress before the final reply and decodes split Cyrillic bytes", async () => {
    const stream = connection();
    const progress: unknown[] = [];
    let completed = false;
    const pending = sendChatRequest(
      payload,
      new AbortController().signal,
      (event: unknown) => progress.push(event),
    ).then((value: unknown) => {
      completed = true;
      return value;
    });
    const start = {
      type: "tool_start",
      callId: 1,
      tool: "audit_finance",
      label: "Проверяю возвраты",
    };
    const bytes = line(start);
    const split = bytes.findIndex((byte) => byte > 127) + 1;
    stream.writer.enqueue(bytes.slice(0, split));
    stream.writer.enqueue(bytes.slice(split));
    await vi.waitFor(() => expect(progress).toEqual([start]));
    expect(completed).toBe(false);
    stream.writer.enqueue(
      line({
        type: "tool_end",
        callId: 1,
        tool: "audit_finance",
        label: "Аудит",
        ok: true,
      }),
    );
    stream.writer.enqueue(line({ type: "result", data: result }));
    stream.writer.close();
    await expect(pending).resolves.toEqual(result);
    expect(progress).toHaveLength(2);
  });

  it("shows a stream error instead of treating partial progress as a reply", async () => {
    const stream = connection();
    const pending = sendChatRequest(payload, new AbortController().signal);
    stream.writer.enqueue(line({ type: "status", label: "Изучаю запрос" }));
    stream.writer.enqueue(
      line({ type: "error", message: "Языковая модель временно недоступна" }),
    );
    stream.writer.close();
    await expect(pending).rejects.toThrow(
      "Языковая модель временно недоступна",
    );
  });

  it("rejects a disconnected stream that has no final response", async () => {
    const stream = connection();
    const pending = sendChatRequest(payload, new AbortController().signal);
    stream.writer.enqueue(line({ type: "status", label: "Изучаю запрос" }));
    stream.writer.close();
    await expect(pending).rejects.toThrow(
      "Соединение с ассистентом прервалось",
    );
  });

  it("stops a pending read when canceled, without waiting for another chunk", async () => {
    const stream = connection();
    const abort = new AbortController();
    const progress: unknown[] = [];
    const pending = sendChatRequest(payload, abort.signal, (event) =>
      progress.push(event),
    );
    stream.writer.enqueue(line({ type: "status", label: "Изучаю запрос" }));
    await vi.waitFor(() => expect(progress).toHaveLength(1));
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
