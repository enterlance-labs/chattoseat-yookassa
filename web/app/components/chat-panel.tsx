import {
  IconCircleArrowUpRightFilled as ArrowUpRight,
  IconPlayerStopFilled as CircleStop,
  IconSquareRoundedMinusFilled as Minus,
  IconSquareRoundedPlusFilled as RotateCcw,
  IconSparklesFilled as Sparkles,
} from "@tabler/icons-react";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearProfileChat,
  loadProfileChat,
  saveProfileChat,
  sendChatRequest,
  type ProfileChatState,
  type StoredChatMessage,
} from "~/lib/chat.client";
import { invoiceLabels, money } from "~/lib/finance";
import type { FinanceChatProgress, FinanceSnapshot } from "~/lib/finance.types";
import { Button } from "./ui/button";
import { PromptBox } from "./ui/prompt-box";
import { StreamingResponse } from "./ui/streaming-response";
import {
  AiStatus,
  AiStatusIcon,
  type AiStatusStateConfig,
} from "./ui/ai-status";

const REPLY_STATES: Record<string, AiStatusStateConfig> = {
  thinking: { label: "Думаю" },
  researching: { label: "Ищу заказы" },
  analyzing: { label: "Проверяю платежи" },
  writing: { label: "Пишу" },
  preparing: {
    label: "Готовлю черновики",
    icon: <AiStatusIcon state="writing" />,
  },
  done: { label: (time) => (time ? `Решено за ${time}` : "Готово") },
  stopped: {
    label: "Остановлено",
    icon: <CircleStop size={18} />,
    active: false,
  },
  error: { label: "Ошибка" },
};

const TOOL_COMPLETED: Record<string, string> = {
  audit_finance: "Платежи проверены",
  query_orders: "Поиск завершён",
  inspect_order: "Заказ проверен",
  prepare_invoices: "Черновики готовы",
};

function progressState(progress: FinanceChatProgress | null) {
  if (progress?.type !== "tool_start") return "thinking";
  if (progress.tool === "query_orders") return "researching";
  if (progress.tool === "prepare_invoices") return "preparing";
  return "analyzing";
}

interface ChatPanelProps {
  snapshot: FinanceSnapshot;
  onSnapshot: (snapshot: FinanceSnapshot) => void;
  onCollapse: () => void;
  externalPrompt: { id: number; text: string } | null;
  onShowOrder: (id: string) => void;
  onShowInvoice: (id: string) => void;
}

export function ChatPanel({
  snapshot,
  onSnapshot,
  onCollapse,
  externalPrompt,
  onShowOrder,
  onShowInvoice,
}: ChatPanelProps) {
  const [state, setState] = useState<ProfileChatState | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<FinanceChatProgress | null>(null);
  const [reveal, setReveal] = useState<{
    id: string;
    stopped: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastExternal = useRef(0);
  const reduced = useReducedMotion();
  const working = busy || reveal !== null;

  useEffect(() => {
    setState(loadProfileChat(snapshot.profile.id));
    return () => {
      controller.current?.abort();
      controller.current = null;
    };
  }, [snapshot.profile.id]);

  const sessionId = state?.sessionId;
  useEffect(() => {
    if (sessionId) inputRef.current?.focus({ preventScroll: true });
  }, [sessionId]);

  const send = useCallback(
    async (value: string) => {
      const text = value.trim();
      if (!text || !state || controller.current || reveal) return;
      const abort = new AbortController();
      const assistantId = crypto.randomUUID();
      controller.current = abort;
      const user: StoredChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: text,
      };
      const next = { ...state, messages: [...state.messages, user] };
      setState(next);
      saveProfileChat(snapshot.profile.id, next);
      setBusy(true);
      setReveal({ id: assistantId, stopped: false });
      setProgress(null);
      setError(null);
      try {
        const response = await sendChatRequest(
          {
            profileId: snapshot.profile.id,
            sessionId: state.sessionId,
            messages: next.messages.slice(-24).map((message) => ({
              role: message.role,
              content: message.content,
            })),
          },
          abort.signal,
          (event) => {
            if (controller.current === abort) setProgress(event);
          },
        );
        if (controller.current !== abort) return;
        const assistant: StoredChatMessage = {
          id: assistantId,
          role: "assistant",
          content: response.reply,
          orderIds: response.orderIds,
          invoiceIds: response.invoiceIds,
          toolTrace: response.toolTrace,
          model: response.model,
        };
        const updated = { ...next, messages: [...next.messages, assistant] };
        setState(updated);
        saveProfileChat(snapshot.profile.id, updated);
        onSnapshot(response.snapshot);
      } catch (failure) {
        if (controller.current === abort) {
          setReveal(null);
          setError(
            failure instanceof Error && failure.name === "AbortError"
              ? "Запрос остановлен. Можно отправить новый."
              : failure instanceof Error
                ? failure.message
                : "Не удалось получить ответ от ассистента.",
          );
        }
      } finally {
        if (controller.current === abort) {
          controller.current = null;
          setBusy(false);
        }
      }
    },
    [state, snapshot.profile.id, onSnapshot, reveal],
  );

  useEffect(() => {
    if (
      !state ||
      working ||
      !externalPrompt ||
      lastExternal.current === externalPrompt.id
    )
      return;
    lastExternal.current = externalPrompt.id;
    void send(externalPrompt.text);
  }, [state, working, externalPrompt, send]);

  function finishReveal(id: string, visibleText: string) {
    if (!state || reveal?.id !== id) return;
    if (reveal.stopped) {
      const updated = {
        ...state,
        messages: state.messages.map((message) =>
          message.id === id
            ? { ...message, content: visibleText, stopped: true }
            : message,
        ),
      };
      setState(updated);
      saveProfileChat(snapshot.profile.id, updated);
    }
    setReveal(null);
  }

  const messages: StoredChatMessage[] =
    busy && reveal && state
      ? [...state.messages, { id: reveal.id, role: "assistant", content: "" }]
      : (state?.messages ?? []);

  const prompts = [
    "Где мы теряем выручку?",
    "Ночные отмены дороже 3 000 ₽ за 2 дня",
    "Найди двойные списания",
  ];
  return (
    <motion.aside
      id="finance-chat"
      aria-label="Ассистент"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.99 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="finance-chat flex flex-col overflow-hidden rounded-2xl border border-border bg-popover shadow-xl"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          onCollapse();
        }
      }}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/70 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
            <Sparkles className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Ассистент</h2>
          </div>
        </div>
        <div className="flex gap-1">
          {Boolean(state?.messages.length) && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Новый диалог"
              title="Новый диалог"
              onClick={() => {
                controller.current?.abort();
                controller.current = null;
                setBusy(false);
                setProgress(null);
                setReveal(null);
                setError(null);
                lastExternal.current = externalPrompt?.id ?? 0;
                setState(clearProfileChat(snapshot.profile.id));
              }}
            >
              <RotateCcw className="size-3.5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Свернуть чат"
            onClick={onCollapse}
          >
            <Minus />
          </Button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [overflow-anchor:none]">
        <div className="flex min-h-full flex-col gap-5">
          {!state?.messages.length ? (
            <div className="my-auto py-6">
              <span className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-muted">
                <Sparkles className="size-5" />
              </span>
              <h3 className="text-xl font-semibold">
                Давайте найдём ваши деньги.
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                Разберу отмены, сверю повторы и возвраты. Подготовлю счета — вы
                решите, какие подтвердить.
              </p>
              <div className="mt-6 flex flex-col gap-2">
                {prompts.map((prompt) => (
                  <button
                    key={prompt}
                    disabled={!state || working}
                    className="group flex items-center justify-between gap-3 rounded-xl bg-muted/60 p-3 text-left text-xs hover:bg-muted"
                    onClick={() => void send(prompt)}
                  >
                    {prompt}
                    <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((message, index) =>
              message.role === "user" ? (
                <div key={message.id} className="flex justify-end">
                  <p className="max-w-80 rounded-2xl rounded-br-md bg-muted px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words">
                    {message.content}
                  </p>
                </div>
              ) : (
                <div key={message.id} className="min-w-0">
                  <AiStatus
                    state={
                      reveal?.id === message.id
                        ? reveal.stopped
                          ? "stopped"
                          : busy
                            ? progressState(progress)
                            : "writing"
                        : message.stopped
                          ? "stopped"
                          : "done"
                    }
                    states={REPLY_STATES}
                    detail={
                      reveal?.id === message.id &&
                      busy &&
                      progress?.type === "tool_end"
                        ? progress.ok
                          ? TOOL_COMPLETED[progress.tool] ||
                            "Проверка завершена"
                          : "Ошибка проверки"
                        : undefined
                    }
                    className="mb-3"
                  />
                  {message.content && (
                    <StreamingResponse
                      text={message.content}
                      status={
                        reveal?.id === message.id && reveal.stopped
                          ? "stopped"
                          : "done"
                      }
                      animateOnMount={reveal?.id === message.id}
                      onRevealComplete={
                        reveal?.id === message.id
                          ? (visibleText) =>
                              finishReveal(message.id, visibleText)
                          : undefined
                      }
                      actions={index === messages.length - 1}
                    />
                  )}
                  {reveal?.id !== message.id &&
                    message.orderIds?.slice(0, 4).map((id) => {
                      const order = snapshot.orders.find(
                        (row) => row.id === id,
                      );
                      return order ? (
                        <button
                          className="mt-2 flex w-full items-center justify-between gap-3 rounded-xl bg-muted/60 p-3 text-left text-xs"
                          key={id}
                          onClick={() => onShowOrder(id)}
                        >
                          <span>
                            <span className="font-medium">
                              {order.number} · {order.customer.name}
                            </span>
                            <span className="mt-1 block text-muted-foreground">
                              {money(order.amountKopecks)}
                            </span>
                          </span>
                          <ArrowUpRight className="size-3.5 shrink-0" />
                        </button>
                      ) : null;
                    })}
                  {reveal?.id !== message.id &&
                    message.invoiceIds?.map((id) => {
                      const invoice = snapshot.invoices.find(
                        (row) => row.id === id,
                      );
                      return invoice ? (
                        <button
                          className="mt-2 flex w-full items-center justify-between gap-3 rounded-xl border border-border p-3 text-left text-xs"
                          key={id}
                          onClick={() => onShowInvoice(id)}
                        >
                          <span>
                            <span className="font-medium">
                              {invoice.customerName} ·{" "}
                              {money(invoice.amountKopecks)}
                            </span>
                            <span className="mt-1 block text-muted-foreground">
                              {invoiceLabels[invoice.status]}
                              {invoice.status === "draft"
                                ? " · проверить и подтвердить"
                                : ""}
                            </span>
                          </span>
                          <ArrowUpRight className="size-3.5 shrink-0" />
                        </button>
                      ) : null;
                    })}
                </div>
              ),
            )
          )}
          {error && (
            <div role="alert" className="min-w-0">
              <AiStatus
                state="error"
                states={REPLY_STATES}
                timer={false}
                className="mb-2"
              />
              <p className="text-sm leading-relaxed text-destructive">
                {error}
              </p>
            </div>
          )}
        </div>
      </div>
      <div className="shrink-0 p-4 pt-2">
        <PromptBox
          inputRef={inputRef}
          inputProps={{ "aria-label": "Сообщение ассистенту", maxLength: 2000 }}
          placeholder={[
            "Найдите потери за последние два дня…",
            "Почему клиенты не завершают оплату?",
            "Подготовьте счета со скидкой 5%…",
          ]}
          status={working ? "streaming" : "idle"}
          disabled={!state}
          onSubmit={(prompt) => void send(prompt)}
          onStop={() => {
            if (controller.current) controller.current.abort();
            else
              setReveal((current) => current && { ...current, stopped: true });
          }}
        />
      </div>
    </motion.aside>
  );
}
