# The cloth format, version 1

Enough to write a reader without this repository.

## Layout

A piece is 55 stitches tall and `10 × strips + 12` wide, with 2 to 16 strips. Rows and columns count from 0, from the top left.

| Rows | What |
|---|---|
| 0 and 54 | Solid border, darkest shade |
| 1 and 53 | Teeth, darkest shade |
| 2 and 52 | Bare |
| 3 to 34 | Voiceprint, highest band at the top |
| 35 and 37 | Bare |
| 36 | Horizon: over the voice columns only, a stitch wherever the top border has a tooth, darkest shade |
| 38 to 51 | Melody, highest pitch at the top |

Columns 0 and 1, and the last two, are border and teeth like the rows. Columns 3 and 4 hold the thread key, repeated at the far side: five blocks, 2 wide and 5 tall, starting at row 5 and every 9 rows after it, holding shade 1, 2, 3, 4 and then the melody thread. The voice starts at column 6 and ends 6 columns before the right edge.

A side of `n` stitches has a tooth at position `i` when `min(i, n − 1 − i)` is even, for `2 ≤ i ≤ n − 3`. Counting from both ends leaves the two middle positions alike on the top and bottom, which have an even length: both teeth or both gaps. That marks the exact middle. The 55-stitch sides are odd and have no such mark.

The key runs light to dark downwards on both sides, which also tells a reader which way up the cloth is.

## Time

One column is 25 ms. One strip is 10 columns, a quarter of a second.

## Voiceprint

32 triangular bands. Their centres are evenly spaced on the mel scale, `mel(f) = 1127 ln(1 + f/700)`, between 80 Hz and 7,000 Hz: band `b` (0 lowest) is centered `(b + 1)/33` of the way from `mel(80)` to `mel(7000)`.

The color is loudness, after adding `12 × b/31` dB to band `b` so consonants survive. Shade 4 is 0 dB, shade 3 is −11.25 dB, shade 2 is −22.5, shade 1 is −33.75. Bare cloth is anything quieter; when playing it back, −59 dB works well.

The spectrum is averaged over one spacing of the voice's harmonics before it is measured, so the voiceprint holds the shape of the mouth and leaves the buzz to the melody.

## Melody

At most one stitch in a column. Row `r` (0 lowest, 13 highest) is `75 × (400/75)^(r/13)` Hz. A column with none has no pitch: a breath, a hiss, or silence.

## Sounding it

For each moment, make a buzz (a sum of harmonics at the melody's pitch) where there is melody and noise where there is not, then filter it so its loudness in each band matches the cloth. `src/engine/voice.ts` is one way; there are better ones.

A small addition of older ideas: the voice as buzz and mouth is the vocoder of the 1930s, and sound from a painted picture of speech is the Pattern Playback that Franklin Cooper built at Haskins Laboratories around 1950.
