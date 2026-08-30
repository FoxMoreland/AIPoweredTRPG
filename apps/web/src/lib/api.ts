export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export async function requestJson<T>(
  url: string,
  schema: { parse: (value: unknown) => T },
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(url, init);
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new ApiRequestError(response.status, problemMessageFromBody(response.status, body));
  }
  return schema.parse(body);
}

export async function responseProblemMessage(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as unknown;
  return problemMessageFromBody(response.status, body);
}

export async function requestOk(url: string, init?: RequestInit): Promise<void> {
  const response = await fetch(url, init);
  if (!response.ok)
    throw new ApiRequestError(response.status, await responseProblemMessage(response));
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '请求本机服务失败。';
}

function problemMessageFromBody(status: number, body: unknown): string {
  const problem = body as { detail?: unknown } | null;
  return typeof problem?.detail === 'string' ? problem.detail : `请求失败（HTTP ${status}）`;
}
