/** Rx writing column width (percent of the editor grid) next to the live preview. */
export const RX_SPLIT_STORAGE_KEY = 'yc_rx_split'
export const RX_SPLIT_DEFAULT = 64
export const RX_SPLIT_MIN = 38
export const RX_SPLIT_MAX = 78

export function clampRxSplit(value: number): number {
  if (!Number.isFinite(value)) return RX_SPLIT_DEFAULT
  return Math.min(RX_SPLIT_MAX, Math.max(RX_SPLIT_MIN, value))
}
