/** `refused`: this code is no good. `busy`: we ask too often. `down`: nobody can sign in right now. */
type Trouble = 'refused' | 'busy' | 'down';

export class ServiceError extends Error {
  readonly trouble: Trouble;
  /** In seconds, if the service named a time. */
  readonly retryAfter: number;

  constructor(trouble: Trouble, message: string, retryAfter = 0) {
    super(message);
    this.trouble = trouble;
    this.retryAfter = retryAfter;
  }
}
