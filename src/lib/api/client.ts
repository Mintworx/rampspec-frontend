import { ApiError, type Page, type ApiResponse, type ResponseHeaders } from "./types";

export type ApiClientOptions = {
  baseUrl: string;
  fetcher?: typeof fetch;
  getOrganizationId?: () => string | undefined;
  getToken?: () => string | undefined;
};

export type RequestOptions = {
  /** Abort signal for cancelling in-flight requests, e.g. on tenant switch. */
  signal?: AbortSignal;
};

export class ApiClient {
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: ApiClientOptions) {
    this.fetcher = options.fetcher ?? fetch;
  }

  async get<T>(
    path: string,
    params?: Record<string, string | undefined>,
    options?: RequestOptions,
  ): Promise<T> {
    const url = new URL(path, this.options.baseUrl);
    Object.entries(params ?? {}).forEach(
      ([key, value]) => value && url.searchParams.set(key, value),
    );
    return this.request<T>(url.toString(), { method: "GET" }, options);
  }

  async list<T>(
    path: string,
    params?: Record<string, string | undefined>,
    options?: RequestOptions,
  ): Promise<Page<T>> {
    return this.get<Page<T>>(path, params, options);
  }

  async post<T>(
    path: string,
    body: unknown,
    idempotencyKey: string,
    options?: RequestOptions,
  ): Promise<T> {
    return this.request<T>(new URL(path, this.options.baseUrl).toString(), {
      body: JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      method: "POST",
    }, options);
  }

  async postWithMetadata<T>(
    path: string,
    body: unknown,
    idempotencyKey: string,
    options?: RequestOptions,
  ): Promise<ApiResponse<T>> {
    return this.requestWithMetadata<T>(new URL(path, this.options.baseUrl).toString(), {
      body: JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      method: "POST",
    }, options);
  }

  private async request<T>(url: string, init: RequestInit, options?: RequestOptions): Promise<T> {
    const response = await this.requestWithMetadata<T>(url, init, options);
    return response.data;
  }

  private async requestWithMetadata<T>(url: string, init: RequestInit, options?: RequestOptions): Promise<ApiResponse<T>> {
    const token = this.options.getToken?.();
    const organizationId = this.options.getOrganizationId?.();
    const response = await this.fetcher(url, {
      ...init,
      ...(options?.signal ? { signal: options.signal } : {}),
      headers: {
        accept: "application/json",
        ...(organizationId
          ? { "X-RampSpec-Organization": organizationId }
          : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
    if (!response.ok) {
      let problem;
      try {
        problem = await response.json();
      } catch {
        problem = {
          status: response.status,
          title: response.statusText,
          type: "about:blank",
        };
      }
      throw new ApiError(problem);
    }
    const data = await response.json() as T;
    const headers: ResponseHeaders = {
      status: response.status,
      idempotencyReplayKey: response.headers.get("Idempotency-Replay-Key") ?? undefined,
    };
    return { data, headers };
  }
}
