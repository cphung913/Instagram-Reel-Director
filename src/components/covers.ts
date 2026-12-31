/** How many cover colours `globals.css` has. */
export const COVERS = 6;

/**
 * A cover colour for each ID in a list. It follows the ID, so something keeps its colour when the
 * list around it changes, except where that would put the same colour twice in a row.
 */
export function covers(ids: string[]): string[] {
  let last = -1;
  return ids.map((id) => {
    const sum = [...id].reduce((total, letter) => total + letter.charCodeAt(0), 0);
    last = sum % COVERS === last ? (last + 1) % COVERS : sum % COVERS;
    return `cover cover-${last}`;
  });
}
