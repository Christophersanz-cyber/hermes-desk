export class WorkbookLockedError extends Error {
  constructor() {
    super("The web workbook is locked. Unlock it before desktop edits can sync.");
    this.name = "WorkbookLockedError";
  }
}

export class WorkbookInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkbookInputError";
  }
}
