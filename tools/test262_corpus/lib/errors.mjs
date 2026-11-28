export class Test262CorpusError extends Error {
  constructor(message, {
    code = "ERR_TEST262_CORPUS",
    source = null,
    line = null,
    column = null,
  } = {}) {
    super(message);
    this.name = "Test262CorpusError";
    this.code = code;
    this.source = source;
    this.line = line;
    this.column = column;
  }

  format() {
    const location = [this.source, this.line, this.column]
      .filter((part) => part !== null && part !== undefined)
      .join(":");
    return location ? `${location}: ${this.message}` : this.message;
  }
}

export function corpusError(message, options) {
  return new Test262CorpusError(message, options);
}
