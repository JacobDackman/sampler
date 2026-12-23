/** Small helpers for moving bytes through text. */
export function toBase64(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192))
  return btoa(s)
}
export function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const t = atob(s)
  const b = new Uint8Array(t.length)
  for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i)
  return b
}
export const toUrl64 = (b: Uint8Array) => toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const fromUrl64 = (s: string) => fromBase64(s.replace(/-/g, '+').replace(/_/g, '/'))

/** 128 random bits, as 22 characters that are safe in a link. */
export const token = () => toUrl64(crypto.getRandomValues(new Uint8Array(16)))

/** Flags, eight to a byte. */
export function packBits(f: Uint8Array): Uint8Array {
  const b = new Uint8Array(Math.ceil(f.length / 8))
  for (let i = 0; i < f.length; i++) if (f[i]) b[i >> 3] |= 1 << (i & 7)
  return b
}
export function unpackBits(b: Uint8Array, n: number): Uint8Array<ArrayBuffer> {
  const f = new Uint8Array(n)
  for (let i = 0; i < n; i++) f[i] = (b[i >> 3] >> (i & 7)) & 1
  return f
}
