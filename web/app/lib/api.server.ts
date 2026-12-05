export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function apiOrigin(value = process.env.API_PUBLIC_URL) {
  const origin = value?.trim().replace(/\/+$/, "");
  if (!origin) throw new ApiError(503, "API_PUBLIC_URL не задан.");
  return origin;
}

export async function serverApi<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiOrigin()}/api${path}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    throw new ApiError(
      503,
      "Не удалось связаться с API. Проверьте, что он запущен.",
    );
  }
  if (!response.ok) {
    const problem = (await response.json().catch(() => ({}))) as {
      detail?: string;
      title?: string;
    };
    throw new ApiError(
      response.status,
      problem.detail || problem.title || "Не удалось загрузить данные.",
    );
  }
  return response.json() as Promise<T>;
}
