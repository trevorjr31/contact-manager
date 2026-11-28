/** Domain errors raised by the data layer. The HTTP layer maps them to status codes (step 3). */

export class DuplicateEmailError extends Error {
  readonly code = 'DUPLICATE_EMAIL';
  constructor(readonly email: string) {
    super(`A contact with email "${email}" already exists`);
    this.name = 'DuplicateEmailError';
  }
}

export class ContactNotFoundError extends Error {
  readonly code = 'NOT_FOUND';
  constructor(readonly id: string) {
    super(`Contact ${id} not found`);
    this.name = 'ContactNotFoundError';
  }
}

export class VersionConflictError extends Error {
  readonly code = 'VERSION_CONFLICT';
  constructor(
    readonly id: string,
    readonly expectedVersion: number,
    readonly currentVersion: number,
  ) {
    super(
      `Contact ${id} has been modified (expected version ${expectedVersion}, current ${currentVersion})`,
    );
    this.name = 'VersionConflictError';
  }
}
