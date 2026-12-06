import {
  IconBoltFilled as Activity,
  IconCircleArrowUpRightFilled as ArrowUpRight,
  IconCircleCheckFilled as CircleCheck,
  IconKeyboardFilled as Command,
  IconFileTextFilled as FileText,
  IconLayoutDashboardFilled as LayoutDashboard,
  IconMoonFilled as Moon,
  IconLayoutSidebarLeftExpandFilled as PanelLeft,
  IconFidgetSpinnerFilled as RefreshCw,
  IconReceiptRefundFilled as RotateCcw,
  IconSettingsFilled as Settings2,
  IconShoppingCartFilled as ShoppingBag,
  IconSparklesFilled as Sparkles,
  IconSunFilled as Sun,
  IconCircleXFilled as X,
} from "@tabler/icons-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useRevalidator,
} from "react-router";
import { ChatPanel } from "./chat-panel";
import { FinanceDialog, type FinanceDialogState } from "./finance-dialog";
import { Modal } from "./finance-ui";
import { Button } from "./ui/button";
import type { DashboardContext } from "~/lib/dashboard-context";
import { sectionUrl } from "~/lib/dashboard-context";
import { financeRequest, localDate, money } from "~/lib/finance";
import type { FinanceAction, FinanceSnapshot } from "~/lib/finance.types";

const navigation = [
  { section: "", title: "Обзор", icon: LayoutDashboard },
  { section: "orders", title: "Заказы", icon: ShoppingBag },
  { section: "refunds", title: "Возвраты", icon: RotateCcw },
  { section: "invoices", title: "Счета", icon: FileText },
];

export function DashboardShell({
  initialSnapshot,
}: {
  initialSnapshot: FinanceSnapshot;
}) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [externalPrompt, setExternalPrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const [dialog, setDialog] = useState<FinanceDialogState | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [dark, setDark] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const revalidator = useRevalidator();
  const launcher = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => setSnapshot(initialSnapshot), [initialSnapshot]);
  useEffect(() => {
    const saved = localStorage.getItem("paypulse:theme");
    const isDark = saved
      ? saved === "dark"
      : window.matchMedia("(prefers-color-scheme: dark)").matches;
    setDark(isDark);
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(
      () => setNotice(null),
      notice.error ? 10_000 : 5000,
    );
    return () => clearTimeout(timer);
  }, [notice]);

  const ask = useCallback((text?: string) => {
    if (text)
      setExternalPrompt((previous) => ({ id: (previous?.id ?? 0) + 1, text }));
    setChatOpen(true);
  }, []);

  const act = useCallback(
    async (action: FinanceAction) => {
      setPending(true);
      try {
        const next = await financeRequest<FinanceSnapshot>("action", {
          ...action,
          profileId: snapshot.profile.id,
        });
        setSnapshot(next);
        const messages = {
          prepare_invoices: "Черновики готовы — проверьте и подтвердите счета",
          confirm_invoice: "Демонстрационный счёт создан",
          simulate_payment: "Демооплата учтена в возвращённой выручке",
          approve_refund: "Демонстрационный возврат проведён",
          update_rules: "Правила дожима сохранены",
        };
        setNotice({ message: messages[action.intent], error: false });
        return next;
      } catch (error) {
        setNotice({
          message:
            error instanceof Error
              ? error.message
              : "Не удалось выполнить операцию",
          error: true,
        });
        throw error;
      } finally {
        setPending(false);
      }
    },
    [snapshot.profile.id],
  );

  const context: DashboardContext = {
    snapshot,
    setSnapshot,
    ask,
    act,
    pending,
    showOrder: (id) => setDialog({ kind: "order", id }),
    prepareInvoices: (ids) => setDialog({ kind: "prepare", ids }),
    showInvoice: (id) => setDialog({ kind: "invoice", id }),
    showRefund: (id) => setDialog({ kind: "refund", id }),
  };

  function toggleTheme() {
    setDark(!dark);
    document.documentElement.dataset.theme = !dark ? "dark" : "light";
    localStorage.setItem("paypulse:theme", !dark ? "dark" : "light");
  }
  const currentSection = location.pathname.split("/")[2] || "";
  const currentTitle =
    navigation.find((item) => item.section === currentSection)?.title ||
    "Настройки магазина";
  const drafts = snapshot.invoices.filter(
    (invoice) => invoice.status === "draft",
  ).length;

  const menu = (
    <>
      <div className="p-4">
        <p className="mb-2 text-xs text-muted-foreground">Магазин</p>
        <div className="flex items-center gap-2 rounded-lg border border-border bg-background p-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold">
            {snapshot.profile.initials}
          </span>
          <select
            className="min-w-0 flex-1 bg-transparent py-1 text-sm font-medium outline-none"
            value={snapshot.profile.id}
            onChange={(event) => {
              setMenuOpen(false);
              navigate(sectionUrl(event.target.value, currentSection));
            }}
            aria-label="Выбрать профиль магазина"
          >
            {snapshot.profiles.map((profile) => (
              <option value={profile.id} key={profile.id}>
                {profile.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <nav aria-label="Основная навигация" className="space-y-1 px-3">
        {navigation.map(({ section, title, icon: Icon }) => (
          <Link
            key={section}
            to={sectionUrl(snapshot.profile.id, section)}
            onClick={() => setMenuOpen(false)}
            aria-current={currentSection === section ? "page" : undefined}
            className="sidebar-link"
          >
            <Icon className="size-4" />
            <span className="flex-1">{title}</span>
            {section === "invoices" && drafts > 0 && (
              <span className="rounded-md bg-background px-1.5 py-0.5 text-xs tabular-nums">
                {drafts}
              </span>
            )}
          </Link>
        ))}
        <div className="py-3">
          <div className="h-px bg-border/70" />
        </div>
        <Link
          to={sectionUrl(snapshot.profile.id, "settings")}
          onClick={() => setMenuOpen(false)}
          aria-current={currentSection === "settings" ? "page" : undefined}
          className="sidebar-link"
        >
          <Settings2 className="size-4" />
          Настройки магазина
        </Link>
        <button
          className="sidebar-link w-full"
          onClick={() => {
            setMenuOpen(false);
            ask();
          }}
        >
          <Sparkles className="size-4" />
          <span className="flex-1 text-left">Чат с ассистентом</span>
          <ArrowUpRight className="size-3.5" />
        </button>
      </nav>
    </>
  );

  return (
    <div className="min-h-dvh bg-background">
      <aside
        className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border/70 bg-sidebar md:flex"
        aria-label="Боковая панель"
      >
        <Link
          to={sectionUrl(snapshot.profile.id)}
          className="flex h-16 shrink-0 items-center gap-2.5 px-6"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Activity className="size-5" />
          </span>
          <span className="text-base font-semibold">
            PayPulse{" "}
            <span className="font-normal text-muted-foreground">MCP</span>
          </span>
        </Link>
        {menu}
        <div className="mt-auto p-4">
          <div className="mb-4 rounded-xl bg-sidebar-accent p-4">
            <Sparkles className="mb-3 size-4 text-muted-foreground" />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Есть выручка, которую можно вернуть
            </p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {money(snapshot.audit.lostKopecks)}
            </p>
            <button
              className="mt-3 inline-flex items-center gap-1 text-xs font-medium"
              onClick={() =>
                ask(
                  "Проанализируй потерянные оплаты и предложи, с каких заказов начать.",
                )
              }
            >
              Разобрать с ассистентом
              <ArrowUpRight className="size-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-2 px-1">
            <span className="flex size-8 items-center justify-center rounded-full bg-muted text-xs font-medium">
              ВЫ
            </span>
            <div>
              <p className="text-xs font-medium">Владелец магазина</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Открытый шоурум
              </p>
            </div>
          </div>
        </div>
      </aside>
      <div className="min-w-0 md:pl-60">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border/70 bg-background px-4 md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon-sm"
              className="md:hidden"
              onClick={() => setMenuOpen(true)}
              aria-label="Открыть меню"
            >
              <PanelLeft />
            </Button>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              Рабочее пространство
            </span>
            <span className="hidden text-muted-foreground/50 sm:inline">/</span>
            <span className="hidden truncate text-xs font-medium sm:inline">
              {currentTitle}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="mr-1 inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
              <span className="size-1.5 rounded-full bg-muted-foreground" />
              Деморежим
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => revalidator.revalidate()}
              loading={revalidator.state !== "idle"}
              aria-label="Обновить данные"
            >
              <RefreshCw />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={toggleTheme}
              aria-label={dark ? "Светлая тема" : "Тёмная тема"}
            >
              {dark ? <Sun /> : <Moon />}
            </Button>
            <span className="mx-1 hidden h-5 w-px bg-border sm:block" />
            <Button
              ref={launcher}
              size="sm"
              onClick={() => ask()}
              aria-expanded={chatOpen}
              aria-controls={chatOpen ? "finance-chat" : undefined}
            >
              <Sparkles className="size-3.5" />
              <span className="hidden sm:inline">Спросить ассистента</span>
              <span className="sm:hidden">Ассистент</span>
            </Button>
          </div>
        </header>
        <main
          id="main"
          className="mx-auto min-w-0 max-w-screen-2xl p-4 md:p-8 lg:p-10"
        >
          <Outlet context={context} />
        </main>
        <footer className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-2 px-4 pb-6 text-xs text-muted-foreground md:px-8 lg:px-10">
          <span>
            Обновлено {localDate(snapshot.updatedAt, true)} · Владивосток
          </span>
        </footer>
      </div>
      <Modal
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="PayPulse MCP"
        description="Выберите магазин и раздел"
      >
        {menu}
      </Modal>
      <AnimatePresence>
        {chatOpen && (
          <ChatPanel
            key={snapshot.profile.id}
            snapshot={snapshot}
            onSnapshot={setSnapshot}
            externalPrompt={externalPrompt}
            onCollapse={() => {
              setChatOpen(false);
              setExternalPrompt(null);
              requestAnimationFrame(() => launcher.current?.focus());
            }}
            onShowOrder={context.showOrder}
            onShowInvoice={context.showInvoice}
          />
        )}
      </AnimatePresence>
      <FinanceDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onChange={setDialog}
        context={context}
      />
      <AnimatePresence>
        {notice && (
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={`notice fixed bottom-5 left-4 z-60 flex max-w-md items-start gap-3 rounded-xl border border-border bg-popover p-4 text-sm shadow-lg md:left-64 ${notice.error ? "text-destructive" : "text-foreground"}`}
            role={notice.error ? "alert" : "status"}
          >
            {notice.error ? (
              <Command className="mt-0.5 size-4 shrink-0" />
            ) : (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" />
            )}
            <p className="flex-1">{notice.message}</p>
            <button
              onClick={() => setNotice(null)}
              aria-label="Закрыть уведомление"
            >
              <X className="size-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
