// HTTP error type shared by routes and libs. `code` follows CONTRACT.md.
export const CODES = {
  400: 'bad_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found',
  409: 'conflict', 413: 'too_large', 429: 'rate_limited', 500: 'internal',
};

export class HttpError extends Error {
  constructor(status, message, code = CODES[status] || 'internal') {
    super(message || code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (m = 'Invalid request') => new HttpError(400, m);
export const unauthorized = (m = 'Authentication required') => new HttpError(401, m);
export const forbidden = (m = 'Not allowed') => new HttpError(403, m);
export const notFound = (m = 'Not found') => new HttpError(404, m);
export const conflict = (m = 'Conflict') => new HttpError(409, m);
export const tooLarge = (m = 'Too large') => new HttpError(413, m);
