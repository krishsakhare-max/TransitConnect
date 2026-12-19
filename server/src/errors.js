// @ts-check

export class AppError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {unknown} [details]
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Format an error response body.
 * @param {string} code
 * @param {string} message
 * @param {unknown} [details]
 */
export function formatError(code, message, details) {
  /** @type {{ error: { code: string, message: string, details?: unknown } }} */
  const payload = {
    error: {
      code,
      message,
    },
  };
  if (details !== undefined) {
    payload.error.details = details;
  }
  return payload;
}
