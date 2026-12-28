// The key path of a `[<owner>.hints]` table header, between its brackets: the hints of
// a pipe (`[pipe.x.hints]`), of a concept (`[concept.X.hints]`), of a structure field
// (`[concept.X.structure.field.hints]`) or of an input slot
// (`[pipe.x.inputs.notes.hints]`), written as TOML allows it: whitespace around the
// brackets and the dots, and each segment bare or quoted. The last segment is `hints`
// and at least one segment precedes it. The segment just before it is never
// `structure` or `inputs`: `[concept.X.structure.hints]` is a structure field called
// `hints`, and `[pipe.x.inputs.hints]` an input slot called `hints`, whose tables hold
// a concept like any other field or slot. `[pipe.hints]` has the shape of the path but
// declares a pipe called `hints`, so both readers put NOT_A_PIPE_CALLED_HINTS in front.
//
// Both readers of that header use this one source: the TextMate grammar's
// `hintsSection` (Oniguruma, entry.ts) and the semantic-token provider's
// HINTS_TABLE_HEADER (JavaScript, semanticTokenProvider.ts). It is written in the
// syntax both engines share: plain and non-capturing groups and negative lookaheads,
// no lookbehind.

const ANY_SEGMENT = `(?:[A-Za-z0-9_+-]+|"[^"]*"|'[^']*')`;

const NOT_A_HINTS_OWNER = `(?!(?:structure|"structure"|'structure'|inputs|"inputs"|'inputs')\\s*\\.)`;

/** Refuses the header `[pipe.hints]`; it goes right after the opening bracket. */
export const NOT_A_PIPE_CALLED_HINTS = `(?!\\s*pipe\\s*\\.\\s*(?:hints|"hints"|'hints')\\s*\\])`;

export const HINTS_KEY_PATH =
  `(?:\\s*${ANY_SEGMENT}\\s*\\.)*`
  + `\\s*${NOT_A_HINTS_OWNER}${ANY_SEGMENT}\\s*\\.`
  + `\\s*(?:hints|"hints"|'hints')\\s*`;
