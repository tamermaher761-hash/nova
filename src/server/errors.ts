/**
 * Domain errors thrown by services. Route handlers / actions map them to
 * HTTP status or user messages. Never leak whether another user's id exists:
 * "not yours" and "doesn't exist" are both NotFound.
 */
export class NotFoundError extends Error {
  constructor(entity: string) {
    super(`${entity} not found`);
    this.name = "NotFoundError";
  }
}

export class ValidationError extends Error {
  constructor(
    message: string,
    public readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ValidationError";
  }
}
