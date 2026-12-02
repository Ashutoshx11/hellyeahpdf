/** Errors whose message is written for the person using the tool, shown as it is. */
export class MediaJobError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "MediaJobError"
  }
}

/** A file neither engine can read: damaged, cut short, or not a video at all. */
export class MediaReadError extends MediaJobError {
  constructor(message = "This file couldn’t be read. It may be damaged, cut short, or not a video or audio file.") {
    super(message)
    this.name = "MediaReadError"
  }
}

/** The job was stopped: cancelled, or the page was left. */
export class MediaCancelledError extends Error {
  constructor() {
    super("Cancelled")
    this.name = "MediaCancelledError"
  }
}

export const isUserFacing = (error: unknown): error is Error => error instanceof Error && (error.name === "MediaJobError" || error.name === "MediaReadError")
