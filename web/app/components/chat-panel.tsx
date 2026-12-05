import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { PromptBox } from "./ui/prompt-box";
import { StreamingResponse } from "./ui/streaming-response";
import {
  clearProfileChat,
  loadProfileChat,
  saveProfileChat,
  sendChatRequest,
  type ProfileChatState,
  type StoredChatMessage,
} from "~/lib/chat.client";
import { bookingStatusLabels, money, seatsLabel } from "~/lib/format";
import type {
  BookingStatus,
  ChatBookingCard,
  PublicProfile,
} from "~/lib/types";

interface ChatPanelProps {
  profile: PublicProfile;
  publicApiUrl: string;
  externalPrompt: { id: number; text: string } | null;
  onBookingsChanged: () => void;
}

const QUICK_PROMPTS: Record<string, string[]> = {
  dvizh: [
    "Что есть на выходных на двоих до 1 500 ₽?",
    "Хочу 4 места на камерный квартирник",
    "Проверь статус моей оплаты",
  ],
  studio: [
    "Какие мастер-классы есть на выходных до 2 000 ₽?",
    "Хочу вдвоём на гончарный круг",
    "Проверь статус моей оплаты",
  ],
};

const PLACEHOLDERS = [
  "Нас двое, хотим в субботу до 1 500 ₽...",
  "Какие мероприятия ещё со свободными местами?",
  "Я оплатил, проверь статус моей брони",
  "Хочу отменить бронь, какие условия возврата?",
];

const statusVariant: Record<
  BookingStatus,
  "soft" | "default" | "destructive" | "outline"
> = {
  awaiting_payment: "soft",
  needs_check: "destructive",
  paid: "default",
  canceled: "outline",
  expired: "outline",
};

function formatTime(iso: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Vladivostok",
  }).format(new Date(iso));
}

function BookingCard({
  booking,
  disabled,
  awaitingCancelConfirm,
  onAction,
}: {
  booking: ChatBookingCard;
  disabled: boolean;
  awaitingCancelConfirm: boolean;
  onAction: (prompt: string) => void;
}) {
  const refundRequested = Boolean(booking.paymentStatus?.includes("заявка"));
  return (
    <div className="mt-3 rounded-2xl border border-border bg-background p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium leading-snug">{booking.eventTitle}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {seatsLabel(booking.seats)} · {money(booking.amountKopecks)}
          </p>
        </div>
        <Badge variant={statusVariant[booking.status]}>
          {bookingStatusLabels[booking.status]}
        </Badge>
      </div>

      {booking.status === "awaiting_payment" && booking.holdUntil && (
        <p className="mt-2 text-xs text-muted-foreground">
          Резерв держится до {formatTime(booking.holdUntil)} (Владивосток)
        </p>
      )}

      {booking.paymentStatus?.includes("заявка") && (
        <p className="mt-2 text-xs font-medium text-primary">
          {booking.paymentStatus}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {booking.status === "awaiting_payment" && booking.paymentUrl && (
          <a
            href={booking.paymentUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <CreditCard className="size-3.5" />
            Оплатить в ЮKassa
            <ExternalLink className="size-3" />
          </a>
        )}
        {(booking.status === "awaiting_payment" ||
          booking.status === "needs_check") && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() =>
              onAction(`Проверь статус оплаты по брони ${booking.id}`)
            }
          >
            <RefreshCw className="size-3.5" />
            Проверить оплату
          </Button>
        )}
        {(booking.status === "awaiting_payment" || booking.status === "paid") &&
          !refundRequested &&
          (awaitingCancelConfirm ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={disabled}
              onClick={() =>
                onAction(
                  booking.status === "paid"
                    ? `Да, подтверждаю отмену брони ${booking.id} и создание заявки на возврат.`
                    : `Да, подтверждаю отмену брони ${booking.id}.`,
                )
              }
            >
              <XCircle className="size-3.5" />
              Подтвердить отмену
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() =>
                onAction(`Хочу отменить бронь ${booking.id}, какие условия?`)
              }
            >
              <XCircle className="size-3.5" />
              Отменить
            </Button>
          ))}
        {booking.status === "paid" && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
            <CheckCircle2 className="size-3.5 text-primary" />
            Оплата подтверждена
          </span>
        )}
      </div>
    </div>
  );
}

export function ChatPanel({
  profile,
  publicApiUrl,
  externalPrompt,
  onBookingsChanged,
}: ChatPanelProps) {
  const [state, setState] = useState<ProfileChatState>(() =>
    loadProfileChat(profile.id),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastExternalId = useRef<number>(0);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setError(null);
    setState(loadProfileChat(profile.id));
  }, [profile.id]);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [state.messages, busy]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || busy) return;
      setError(null);

      const userMessage: StoredChatMessage = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: "user",
        content: text,
        status: "done",
      };
      const nextMessages = [...state.messages, userMessage];
      const optimistic: ProfileChatState = { ...state, messages: nextMessages };
      setState(optimistic);
      saveProfileChat(profile.id, optimistic);
      setBusy(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const response = await sendChatRequest(
          publicApiUrl,
          {
            profileId: profile.id,
            sessionId: state.sessionId,
            messages: nextMessages.slice(-24).map((m) => ({
              role: m.role,
              content: m.content,
            })),
            knownBookingIds: state.knownBookingIds,
          },
          controller.signal,
        );

        const newIds = response.bookings.map((b) => b.id);
        const mergedIds = Array.from(
          new Set([...state.knownBookingIds, ...newIds]),
        ).slice(-10);

        const assistantMessage: StoredChatMessage = {
          id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: "assistant",
          content: response.reply,
          status: "streaming",
          bookings: response.bookings,
          toolTrace: response.toolTrace,
          model: response.model,
        };

        const updated: ProfileChatState = {
          sessionId: state.sessionId,
          messages: [...nextMessages, assistantMessage],
          knownBookingIds: mergedIds,
        };
        setState(updated);
        saveProfileChat(profile.id, updated);

        if (response.bookings.length > 0) {
          onBookingsChanged();
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") {
          setError("Запрос остановлен.");
        } else {
          setError(
            err instanceof Error
              ? err.message
              : "Не удалось связаться с ассистентом.",
          );
        }
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [busy, onBookingsChanged, profile.id, publicApiUrl, state],
  );

  useEffect(() => {
    if (!externalPrompt || externalPrompt.id === lastExternalId.current) return;
    lastExternalId.current = externalPrompt.id;
    inputRef.current?.focus();
    void sendMessage(externalPrompt.text);
  }, [externalPrompt, sendMessage]);

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleReset = () => {
    abortRef.current?.abort();
    setBusy(false);
    setError(null);
    setState(clearProfileChat(profile.id));
  };

  const quickPrompts = useMemo(
    () =>
      QUICK_PROMPTS[profile.id] ?? [
        "Что есть в расписании на ближайшие выходные?",
        "Проверь статус моей оплаты",
      ],
    [profile.id],
  );

  return (
    <aside
      aria-label="ИИ-чат бронирования"
      className="flex flex-col rounded-3xl border border-border bg-card p-5 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7.5rem)]"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <h2 className="font-display text-lg leading-tight">
              Бронь в чате
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {profile.brand.name} · резерв {profile.policy.holdMinutes} мин ·
            MCP ЮKassa
          </p>
        </div>
        {state.messages.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleReset}
            title="Начать новый диалог"
          >
            <RotateCcw className="size-3.5" />
            Сброс
          </Button>
        )}
      </div>

      <div
        ref={listRef}
        className="my-4 flex min-h-[16rem] flex-1 flex-col gap-4 overflow-y-auto pr-1 [scrollbar-width:thin]"
      >
        {state.messages.length === 0 ? (
          <div className="my-auto flex flex-col gap-3 py-4">
            <p className="text-sm leading-relaxed text-muted-foreground">
              Напишите в свободной форме дату, сколько нужно мест и бюджет —
              подберу событие, забронирую и выдам ссылку на оплату.
            </p>
            <div className="flex flex-wrap gap-2">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={busy}
                  onClick={() => void sendMessage(prompt)}
                  className="rounded-2xl border border-border bg-background px-3 py-2 text-left text-xs text-foreground transition-colors hover:border-primary/50 hover:bg-background/80"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          state.messages.map((message, index) => {
            const isLast = index === state.messages.length - 1;
            if (message.role === "user") {
              return (
                <div key={message.id} className="flex justify-end">
                  <p className="max-w-[85%] rounded-2xl bg-primary px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words text-primary-foreground">
                    {message.content}
                  </p>
                </div>
              );
            }
            return (
              <div key={message.id} className="flex flex-col">
                <div className="rounded-2xl bg-background/80 px-4 py-3">
                  <StreamingResponse
                    text={message.content}
                    status={message.status === "streaming" && isLast ? "streaming" : "done"}
                    ink={profile.brand.theme.primary}
                    actions={isLast}
                  />
                  {message.bookings?.map((booking) => (
                    <BookingCard
                      key={booking.id}
                      booking={booking}
                      disabled={busy}
                      awaitingCancelConfirm={
                        /подтвер\w*\s+отмен|отменить\s+брон|заявк\w*\s+на\s+возврат/i.test(
                          message.content,
                        )
                      }
                      onAction={(prompt) => void sendMessage(prompt)}
                    />
                  ))}
                </div>
              </div>
            );
          })
        )}

        {busy && (
          <div className="rounded-2xl bg-background/60 px-4 py-3">
            <StreamingResponse
              text=""
              status="streaming"
              ink={profile.brand.theme.primary}
              actions={false}
            />
          </div>
        )}
      </div>

      {error && (
        <Alert variant="destructive" className="mb-3">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <PromptBox
        inputRef={inputRef}
        placeholder={PLACEHOLDERS}
        status={busy ? "streaming" : "idle"}
        onSubmit={(prompt) => void sendMessage(prompt)}
        onStop={handleStop}
      />
    </aside>
  );
}
