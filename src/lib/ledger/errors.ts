export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}
export class ValidationError extends LedgerError {}
export class NotFoundError extends LedgerError {}
export class NotAdminError extends LedgerError {
  constructor() {
    super("Administrator access required");
  }
}
export class InsufficientFundsError extends LedgerError {
  constructor(
    readonly symbol: string,
    readonly bucket: string,
    readonly requested: string,
  ) {
    super(`Insufficient ${bucket.toLowerCase()} ${symbol} balance`);
  }
}
