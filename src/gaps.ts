/**
 * The gaps, such as "[number]", that a script leaves where only the creator knows what belongs
 * there. Gemini is told to write them instead of making something up.
 */
export const findGaps = (texts: string[]): string[] => [
  ...new Set(texts.flatMap((text) => text.match(/\[[^[\]]*[^[\]\s][^[\]]*\]/g) ?? [])),
];
