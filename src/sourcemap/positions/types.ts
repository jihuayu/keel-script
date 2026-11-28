/**
 * Zero-based line and column coordinates.
 *
 * Columns count UTF-16 code units, matching JavaScript string indexing and
 * Source Map v3 generated/original column fields.
 */
export interface Position {
  line: number;
  column: number;
}

/**
 * A zero-based position plus its absolute UTF-16 code-unit offset.
 */
export interface OffsetPosition extends Position {
  offset: number;
}

/**
 * One-based line and column coordinates for editor/CLI presentation.
 *
 * This type is structurally identical to Position; the name and conversion
 * helpers make the coordinate convention explicit at API boundaries.
 */
export interface DisplayPosition extends Position {
  offset?: number;
}

/** Selects the first or last mapping when several candidates share a position. */
export type PositionBias = "first" | "last";
