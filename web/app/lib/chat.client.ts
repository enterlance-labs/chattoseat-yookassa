import type {
  FinanceChatProgress,
  FinanceChatResponse,
  FinanceChatStreamEvent,
  FinanceToolTrace,
} from "./finance.types";
export interface StoredChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  stopped?: boolean;
  orderIds?: string[];
  invoiceIds?: string[];
  toolTrace?: FinanceToolTrace[];
  model?: string;
}
export interface ProfileChatState {
  sessionId: string;
  messages: StoredChatMessage[];
}
const storageKey = (profile: string) => `paypulse:chat:${profile}`;
const fresh = (): ProfileChatState => ({
  sessionId: `s_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`,
  messages: [],
});
export function loadProfileChat(profile: string): ProfileChatState {
  try {
    const raw = sessionStorage.getItem(storageKey(profile));
    if (raw) {
      const state = JSON.parse(raw) as ProfileChatState;
      if (typeof state.sessionId === "string" && Array.isArray(state.messages))
        return {
          ...state,
          messages: state.messages
            .filter(
              (message) =>
                (message.role === "user" || message.role === "assistant") &&
                typeof message.content === "string",
            )
            .slice(-50),
        };
    }
  } catch {
    /* Storage can be disabled in private browsing. */
  }
  return fresh();
}
export function saveProfileChat(profile: string, state: ProfileChatState) {
  try {
    sessionStorage.setItem(
      storageKey(profile),
      JSON.stringify({ ...state, messages: state.messages.slice(-50) }),
    );
  } catch {
    /* Keep the active conversation when storage is unavailable. */
  }
}
export function clearProfileChat(profile: string) {
  const state = fresh();
  saveProfileChat(profile, state);
  return state;
}
export async function sendChatRequest(
  payload: {
    profileId: string;
    sessionId: string;
    messages: { role: "user" | "assistant"; content: string }[];
  },
  signal: AbortSignal,
  onProgress?: (event: FinanceChatProgress) => void,
): Promise<FinanceChatResponse> {
  const response = await fetch("/resources/finance", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/x-ndjson",
    },
    body: JSON.stringify({ kind: "chat_stream", payload }),
    signal,
  });
  signal.throwIfAborted();
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new Error(
      problem.detail ||
        problem.error ||
        "Не удалось получить ответ от ассистента.",
    );
  }
  if (
    !response.body ||
    !response.headers.get("Content-Type")?.includes("application/x-ndjson")
  ) {
    throw new Error("Не удалось открыть поток ответа ассистента.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const disconnected = "Соединение с ассистентом прервалось. Повторите запрос.";
  const cancel = () => {
    void reader.cancel(signal.reason).catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });

  const readEvent = (line: string): FinanceChatResponse | undefined => {
    if (!line.trim()) return;
    let event: FinanceChatStreamEvent;
    try {
      event = JSON.parse(line) as FinanceChatStreamEvent;
    } catch {
      throw new Error(
        "Не удалось прочитать ответ ассистента. Повторите запрос.",
      );
    }
    if (event.type === "error") throw new Error(event.message);
    if (event.type === "result") return event.data;
    if (
      event.type === "status" ||
      event.type === "tool_start" ||
      event.type === "tool_end"
    )
      onProgress?.(event);
  };

  try {
    while (true) {
      signal.throwIfAborted();
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        signal.throwIfAborted();
        throw new Error(disconnected);
      }
      signal.throwIfAborted();
      buffer += chunk.done
        ? decoder.decode()
        : decoder.decode(chunk.value, { stream: true });
      let boundary: number;
      while ((boundary = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 1);
        const result = readEvent(line);
        if (result) return result;
      }
      if (chunk.done) {
        const result = readEvent(buffer);
        if (result) return result;
        throw new Error(disconnected);
      }
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
