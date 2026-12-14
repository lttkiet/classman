import { WorkspaceError } from "@/lib/workspace";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;
export const MAX_PAGE = 10_000;

export type Pagination = {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
};

export type PageInfo = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
};

function invalid(field: string, message: string) {
  return new WorkspaceError(message, 422, [{ field, message }]);
}

function paramsOf(input?: URLSearchParams | Request): URLSearchParams | null {
  if (!input) return null;
  return input instanceof Request ? new URL(input.url).searchParams : input;
}

function integerParam(params: URLSearchParams, name: string): number | undefined {
  const raw = params.get(name);
  if (raw === null || raw === "") return undefined;
  if (!/^\d+$/.test(raw)) {
    throw invalid(name, `${name} must be a positive integer.`);
  }
  return Number(raw);
}

export function parsePagination(
  input?: URLSearchParams | Request,
  options: { defaultPageSize?: number; maxPageSize?: number } = {},
): Pagination {
  const defaultPageSize = options.defaultPageSize ?? DEFAULT_PAGE_SIZE;
  const maxPageSize = options.maxPageSize ?? MAX_PAGE_SIZE;
  const params = paramsOf(input);
  const page = integerParam(params ?? new URLSearchParams(), "page") ?? 1;
  const requestedPageSize = integerParam(params ?? new URLSearchParams(), "pageSize") ?? defaultPageSize;
  if (page < 1) throw invalid("page", "page must be at least 1.");
  if (page > MAX_PAGE) throw invalid("page", `page must be ${MAX_PAGE} or less.`);
  if (requestedPageSize < 1) {
    throw invalid("pageSize", "pageSize must be at least 1.");
  }
  const pageSize = Math.min(requestedPageSize, maxPageSize);
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function pageInfo(total: number, pagination: Pagination): PageInfo {
  const totalPages = Math.ceil(total / pagination.pageSize);
  return {
    page: pagination.page,
    pageSize: pagination.pageSize,
    total,
    totalPages,
    hasNext: pagination.page < totalPages,
    hasPrevious: pagination.page > 1,
  };
}

export function paginated<T>(data: T[], total: number, pagination: Pagination) {
  return { data, pageInfo: pageInfo(total, pagination) };
}

export function readStringParam(
  input: URLSearchParams | Request | undefined,
  name: string,
  maxLength = 120,
): string | undefined {
  const params = paramsOf(input);
  const raw = params?.get(name)?.trim();
  if (!raw) return undefined;
  return raw.slice(0, maxLength);
}

export function readEnumParam<T extends string>(
  input: URLSearchParams | Request | undefined,
  name: string,
  allowed: readonly T[],
): T | undefined {
  const raw = readStringParam(input, name, 40);
  if (!raw) return undefined;
  if (!allowed.includes(raw as T)) {
    throw invalid(name, `Choose a valid ${name}.`);
  }
  return raw as T;
}

export function readDateParam(input: URLSearchParams | Request | undefined, name: string): Date | undefined {
  const raw = readStringParam(input, name, 40);
  if (!raw) return undefined;
  const date = new Date(raw);
  if (!Number.isFinite(date.getTime())) {
    throw invalid(name, `${name} must be a valid ISO date.`);
  }
  return date;
}
