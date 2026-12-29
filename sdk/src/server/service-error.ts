type Trouble = 'refused' | 'busy' | 'down';

export class ServiceError extends Error {
  readonly trouble: Trouble;
  readonly retryAfter: number;

  constructor(trouble: Trouble, message: string, retryAfter = 0) {
    super(message);
    this.trouble = trouble;
    this.retryAfter = retryAfter;
  }
}
