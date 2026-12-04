export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export class ApiResponse<T = unknown> {
  static success<T>(message: string, data: T, meta?: PaginationMeta) {
    return {
      success: true,
      message,
      data,
      ...(meta ? { meta } : {}),
    };
  }

  static error(message: string, code = 'ERROR', details?: unknown, correlationId?: string) {
    return {
      success: false,
      message,
      code,
      ...(details !== undefined ? { details } : {}),
      ...(correlationId ? { correlationId } : {}),
    };
  }
}

