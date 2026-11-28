/** Base class for malformed or unsupported source-map position data. */
export class SourceMapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SourceMapError";
  }
}

/** Thrown when a Source Map v3 or span-table payload is malformed. */
export class SourceMapFormatError extends SourceMapError {
  constructor(message: string) {
    super(message);
    this.name = "SourceMapFormatError";
  }
}
