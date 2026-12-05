import type { ChatApiResponse, ChatBookingCard, ChatToolTrace } from "./types";

export interface StoredChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: "streaming" | "done" | "stopped";
  bookings?: ChatBookingCard[];
  toolTrace?: ChatToolTrace[];
  model?: string;
}

export interface ProfileChatState {
  sessionId: string;
  messages: StoredChatMessage[];
  knownBookingIds: string[];
}

function storageKey(profileId: string) {
  return `chattoseat:chat:${profileId}`;
}

export function createSessionId(): string {
  const raw =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replaceAll("-", "")
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `s_${raw.slice(0, 24)}`;
}

export function loadProfileChat(profileId: string): ProfileChatState {
  const fallback: ProfileChatState = {
    sessionId: createSessionId(),
    messages: [],
    knownBookingIds: [],
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.sessionStorage.getItem(storageKey(profileId));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ProfileChatState>;
    if (!parsed.sessionId || !Array.isArray(parsed.messages)) return fallback;
    return {
      sessionId: parsed.sessionId,
      messages: parsed.messages.map((item) => ({
        ...item,
        status: "done",
      })),
      knownBookingIds: Array.isArray(parsed.knownBookingIds)
        ? parsed.knownBookingIds
        : [],
    };
  } catch {
    return fallback;
  }
}

export function saveProfileChat(profileId: string, state: ProfileChatState): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(storageKey(profileId), JSON.stringify(state));
  } catch {
    // Игнорируем переполнение или запрет sessionStorage в приватном режиме.
  }
}

export function clearProfileChat(profileId: string): ProfileChatState {
  const next: ProfileChatState = {
    sessionId: createSessionId(),
    messages: [],
    knownBookingIds: [],
  };
  saveProfileChat(profileId, next);
  return next;
}

export async function sendChatRequest(
  apiOrigin: string,
  payload: {
    profileId: string;
    sessionId: string;
    messages: { role: "user" | "assistant"; content: string }[];
    knownBookingIds: string[];
  },
  signal?: AbortSignal,
): Promise<ChatApiResponse> {
  const base = apiOrigin.replace(/\/+$/, "");
  const response = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const problem = (await response.json().catch(() => ({}))) as {
      detail?: string;
      title?: string;
    };
    throw new Error(
      problem.detail || problem.title || "Не удалось получить ответ от ассистента.",
    );
  }

  return (await response.json()) as ChatApiResponse;
}
