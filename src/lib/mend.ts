/** The weights that mend phone voices: one file of this app's own, fetched once, when somebody makes a piece. */
import url from '../engine/mend.bin?url'

let coming: Promise<ArrayBuffer | null> | null = null

/** Null when it cannot be fetched. The piece is then made from what the phone let through. */
export function mendWeights(): Promise<ArrayBuffer | null> {
  coming ??= fetch(url)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .catch(() => {
      coming = null
      return null
    })
  return coming
}
