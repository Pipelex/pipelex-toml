// The presence marker a concept reference may carry after its name, as the MTHDS
// standard allows it (mthds-format.md, "Concept references in inputs and output"):
//
// - an output: `X?`, `X??`;
// - an input slot: `X?`, `X!`;
// - both: `X?[]`, a list whose items may be missing. A marker stands before no other
//   brackets and never after them, so `X?[3]`, `X![]`, `X??[]` and `X[]?` are invalid.
//
// `refines` and the other keys that name a concept carry no marker. A value that breaks
// these rules is matched by no concept rule, so it is coloured as a plain string.
//
// Each source is one marker with no capturing group, to stand between the concept name
// and the optional brackets. Both readers use it: the TextMate grammar (Oniguruma,
// entry.ts) and the semantic-token provider (JavaScript, semanticTokenProvider.ts). It
// is written in the syntax both engines share.

const GAPS_MARKER = `\\?(?=\\[\\])`;

export const OUTPUT_PRESENCE_MARKER = `(?:${GAPS_MARKER}|\\?{1,2}(?!\\[))`;
export const INPUT_PRESENCE_MARKER = `(?:${GAPS_MARKER}|[?!](?!\\[))`;
