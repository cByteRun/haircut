/** The cut coin, drawn on the screens and on the share card: the area of the slice is the share that does not come back. */

export const coinRadius = 100;
const R = coinRadius;

/** Distance from the centre to the cut that leaves `share` of the disc beyond it. */
function cutAt(share: number) {
  if (share <= 0) return R;
  if (share >= 1) return -R;
  let low = 0;
  let high = 2 * Math.PI;
  for (let step = 0; step < 40; step++) {
    const angle = (low + high) / 2;
    if ((angle - Math.sin(angle)) / (2 * Math.PI) < share) low = angle; else high = angle;
  }
  return R * Math.cos((low + high) / 4);
}

/** The two parts of the disc, with the cut facing right. Rotated by -45° they match the logo. */
export function coinParts(share: number) {
  const d = cutAt(share);
  const h = Math.sqrt(Math.max(0, R * R - d * d));
  const disc = `M${-R} 0A${R} ${R} 0 1 1 ${R} 0A${R} ${R} 0 1 1 ${-R} 0Z`;
  return {
    d, h,
    kept: share <= 0 ? disc : share >= 1 ? '' : `M${d} ${h}A${R} ${R} 0 ${share < 0.5 ? 1 : 0} 1 ${d} ${-h}Z`,
    cut: share >= 1 ? disc : share <= 0 ? '' : `M${d} ${-h}A${R} ${R} 0 ${share > 0.5 ? 1 : 0} 1 ${d} ${h}Z`,
  };
}
