import { data } from "react-router";
import type { Route } from "./+types/finance-resource";
import { apiOrigin } from "~/lib/api.server";
export async function action({ request }: Route.ActionArgs) {
  try {
    const body = (await request.json()) as { kind?: string; payload?: unknown };
    if (
      body.kind !== "chat" &&
      body.kind !== "chat_stream" &&
      body.kind !== "action" &&
      body.kind !== "settings" &&
      body.kind !== "connection"
    )
      return data({ error: "Неизвестная операция" }, { status: 400 });
    const streaming = body.kind === "chat_stream";
    const path = streaming ? "chat/stream" : body.kind;
    const response = await fetch(`${apiOrigin()}/api/finance/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: streaming ? "application/x-ndjson" : "application/json",
      },
      body: JSON.stringify(body.payload),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(110_000)]),
    });
    if (streaming && response.ok && response.body) {
      return new Response(response.body, {
        status: response.status,
        headers: {
          "Content-Type":
            response.headers.get("Content-Type") ||
            "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-store, no-transform",
          "X-Accel-Buffering": "no",
        },
      });
    }
    return data(await response.json(), {
      status: response.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return data(
      {
        error:
          error instanceof Error && error.name === "TimeoutError"
            ? "Ассистент не успел ответить. Попробуйте ещё раз."
            : "Нет связи с сервисом. Попробуйте ещё раз.",
      },
      { status: 503 },
    );
  }
}
export async function loader({ request }: Route.LoaderArgs) {
  try {
    const profileId =
      new URL(request.url).searchParams.get("profile") || "dvizh";
    const resource =
      new URL(request.url).searchParams.get("resource") || "connection";
    if (resource !== "connection" && resource !== "settings")
      return data({ error: "Неизвестный ресурс" }, { status: 400 });
    const response = await fetch(
      `${apiOrigin()}/api/finance/${resource}?profileId=${encodeURIComponent(profileId)}`,
      { signal: AbortSignal.timeout(25_000), cache: "no-store" },
    );
    return data(await response.json(), {
      status: response.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return data(
      { error: "Не удалось загрузить настройки магазина." },
      { status: 503 },
    );
  }
}
