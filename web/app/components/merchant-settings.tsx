import {
  IconCircleCheckFilled as CircleCheck,
  IconEyeFilled as Eye,
  IconLockFilled as EyeOff,
  IconKeyFilled as KeyRound,
  IconLinkFilled as Link2,
  IconDeviceFloppyFilled as Save,
  IconBasketFilled as Store,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { useDashboard } from "~/lib/dashboard-context";
import { financeRequest, localDate } from "~/lib/finance";
import type {
  MerchantConnectionResult,
  MerchantSettings as MerchantSettingsData,
  MerchantSettingsResponse,
} from "~/lib/finance.types";
import { SectionTitle } from "./finance-ui";
import { Button } from "./ui/button";

export function MerchantSettings() {
  const { snapshot, setSnapshot } = useDashboard();
  const [settings, setSettings] = useState<MerchantSettingsData | null>(null);
  const [name, setName] = useState(snapshot.profile.name);
  const [kind, setKind] = useState(snapshot.profile.kind);
  const [token, setToken] = useState("");
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  const [connection, setConnection] = useState<
    (MerchantConnectionResult & { draft: boolean }) | null
  >(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    void fetch(
      `/resources/finance?resource=settings&profile=${encodeURIComponent(snapshot.profile.id)}`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        const value = await response.json();
        if (!response.ok)
          throw new Error(
            value.detail || value.error || "Не удалось загрузить настройки",
          );
        return value as MerchantSettingsData;
      })
      .then((value) => {
        if (controller.signal.aborted) return;
        setSettings(value);
        setName(value.name);
        setKind(value.kind);
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setLoadError(
            failure instanceof Error
              ? failure.message
              : "Не удалось загрузить настройки",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [snapshot.profile.id, reload]);

  const dirty = Boolean(
    settings &&
    (name.trim() !== settings.name ||
      kind.trim() !== settings.kind ||
      token.trim()),
  );
  const busy = saving || checking;

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await financeRequest<MerchantSettingsResponse>(
        "settings",
        {
          profileId: snapshot.profile.id,
          name: name.trim(),
          kind: kind.trim(),
          ...(token.trim() ? { mcpToken: token.trim() } : {}),
        },
      );
      setSettings(response.settings);
      setName(response.settings.name);
      setKind(response.settings.kind);
      setToken("");
      setVisible(false);
      setConnection(null);
      setSaved(true);
      setSnapshot(response.snapshot);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Не удалось сохранить магазин",
      );
    } finally {
      setSaving(false);
    }
  }

  async function check() {
    setChecking(true);
    setError(null);
    setConnection(null);
    try {
      const response = await financeRequest<MerchantConnectionResult>(
        "connection",
        {
          profileId: snapshot.profile.id,
          ...(token.trim() ? { mcpToken: token.trim() } : {}),
        },
      );
      setConnection({
        ...response,
        draft: Boolean(token.trim()),
      });
    } catch (failure) {
      setConnection({
        connected: false,
        tools: [],
        draft: false,
        message:
          failure instanceof Error
            ? failure.message
            : "Не удалось проверить подключение",
      });
    } finally {
      setChecking(false);
    }
  }

  function edited() {
    setSaved(false);
    setError(null);
  }
  function connectionEdited() {
    edited();
    setConnection(null);
  }

  return (
    <section
      className="min-w-0 rounded-xl border border-border/70 p-5 md:p-6"
      aria-labelledby="merchant-settings-title"
    >
      <div className="mb-6 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
          <Store className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 id="merchant-settings-title" className="text-base font-semibold">
            Магазин и подключение
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Название бизнеса и доступ к его магазину ЮKassa. Настройки
            сохраняются отдельно для каждого профиля.
          </p>
        </div>
      </div>
      {loadError ? (
        <div role="alert" className="rounded-lg bg-destructive/5 p-4">
          <p className="text-sm text-destructive">{loadError}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => setReload((value) => value + 1)}
          >
            Попробовать снова
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <fieldset
            disabled={loading || busy}
            className="min-w-0 space-y-6 disabled:opacity-70"
          >
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <label htmlFor="merchant-name" className="block min-w-0">
                <span className="text-sm font-medium">Название магазина</span>
                <input
                  id="merchant-name"
                  name="merchantName"
                  className="finance-input mt-2 w-full"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    edited();
                  }}
                  required
                  maxLength={100}
                  autoComplete="organization"
                />
              </label>
              <label htmlFor="merchant-kind" className="block min-w-0">
                <span className="text-sm font-medium">Тип бизнеса</span>
                <input
                  id="merchant-kind"
                  name="merchantKind"
                  className="finance-input mt-2 w-full"
                  value={kind}
                  onChange={(event) => {
                    setKind(event.target.value);
                    edited();
                  }}
                  required
                  maxLength={120}
                  placeholder="Например, интернет-магазин"
                />
              </label>
            </div>
            <div className="border-t border-border/70 pt-6">
              <SectionTitle
                title="MCP ЮKassa"
                description="Токен связывает этот профиль с вашим магазином"
              />
              {settings && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 p-3">
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <KeyRound className="size-3.5" />
                    {settings.mcp.source === "profile"
                      ? "Токен магазина сохранён"
                      : settings.mcp.source === "environment"
                        ? "Используется токен, настроенный на сервере"
                        : "MCP-токен пока не указан"}
                  </p>
                  {settings.mcp.updatedAt && (
                    <span className="text-xs text-muted-foreground">
                      Сохранено {localDate(settings.mcp.updatedAt, true)}
                    </span>
                  )}
                </div>
              )}
              <label
                htmlFor="merchant-token"
                className="block text-sm font-medium"
              >
                MCP-токен
              </label>
              <div className="relative mt-2">
                <input
                  id="merchant-token"
                  name="mcpToken"
                  className="finance-input w-full pr-11 font-mono"
                  type={visible ? "text" : "password"}
                  value={token}
                  onChange={(event) => {
                    setToken(event.target.value);
                    connectionEdited();
                  }}
                  placeholder={
                    settings?.mcp.configured
                      ? "Введите новый токен для замены"
                      : "Введите MCP-токен магазина"
                  }
                  maxLength={8192}
                  autoComplete="new-password"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  aria-describedby="merchant-token-help"
                />
                <Button
                  type="button"
                  className="absolute top-1 right-1"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setVisible((value) => !value)}
                  aria-label={
                    visible
                      ? "Скрыть введённый токен"
                      : "Показать введённый токен"
                  }
                  disabled={!token}
                >
                  {visible ? (
                    <EyeOff className="size-3.5" />
                  ) : (
                    <Eye className="size-3.5" />
                  )}
                </Button>
              </div>
              <p
                id="merchant-token-help"
                className="mt-2 text-xs leading-relaxed text-muted-foreground"
              >
                Сохранённое значение скрыто. Новый токен заменит текущий; пустое
                поле сохранит его. Токен хранится только на сервере.
              </p>
            </div>
          </fieldset>
          {loading && (
            <p role="status" className="mt-4 text-xs text-muted-foreground">
              Загружаем настройки…
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="mt-4 rounded-lg bg-destructive/5 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          {connection && (
            <div role="status" className="mt-5 rounded-xl bg-muted/50 p-4">
              <p
                className={`flex items-center gap-2 text-sm font-medium ${connection.connected ? "text-success" : "text-destructive"}`}
              >
                <Link2 className="size-4 shrink-0" />
                {connection.connected
                  ? "Соединение с ЮKassa установлено"
                  : "Не удалось подключиться к ЮKassa"}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {connection.connected
                  ? connection.draft
                    ? "Введённые настройки работают. Сохраните их, чтобы использовать для магазина."
                    : `Проверено сохранённое подключение. Доступно инструментов: ${connection.tools.length}.`
                  : connection.message ||
                    "Проверьте MCP-токен, затем повторите попытку."}
              </p>
              {connection.connected && connection.tools.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {connection.tools.map((tool) => (
                    <code
                      key={tool}
                      className="rounded bg-background px-2 py-1 text-xs text-muted-foreground"
                    >
                      {tool}
                    </code>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-5">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {saved ? (
                <>
                  <CircleCheck className="size-3.5 text-success" />
                  Настройки магазина сохранены
                </>
              ) : dirty ? (
                "Есть несохранённые изменения"
              ) : (
                "История платежей в шоуруме — демонстрационная"
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={checking}
                disabled={
                  loading ||
                  saving ||
                  (!settings?.mcp.configured && !token.trim())
                }
                onClick={() => void check()}
              >
                <Link2 className="size-3.5" />
                Проверить подключение
              </Button>
              <Button
                type="submit"
                size="sm"
                loading={saving}
                disabled={loading || checking || !dirty}
              >
                <Save className="size-3.5" />
                Сохранить магазин
              </Button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
