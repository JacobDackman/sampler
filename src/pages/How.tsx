import { useEffect, useMemo, useRef, useState } from 'react'
import format from '../../docs/FORMAT.md?raw'
import { sample } from '../lib/samples.ts'
import { gridOf } from '../lib/store.ts'
import { useSpeaker } from '../lib/voice.ts'
import { Cloth, moveHead } from '../ui/Cloth.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Link, toAnchor } from '../ui/route.tsx'
import { useTheme } from '../ui/theme.ts'

type Which = 'cloth' | 'plain' | 'voice'

export function How() {
  const s = sample('mother')
  useTheme(s.set)
  const grid = useMemo(() => gridOf(s), [s])
  const head = useRef<HTMLDivElement>(null)
  useEffect(toAnchor, [])
  const speaker = useSpeaker()
  const [which, setWhich] = useState<Which>('cloth')
  const say = (w: Which) => {
    if (speaker.playing && w === which) return speaker.hush()
    setWhich(w)
    const what = w === 'voice' ? `/voices/${s.id}.mp3` : grid
    void speaker.say(what, (c) => moveHead(head.current, c, grid.cols), w === 'plain')
  }
  const on = (w: Which) => speaker.playing && which === w
  return (
    <>
      <Cloth grid={grid} set={s.set} headRef={head} maxHeight="min(44vh, 24rem)" label={`Cross-stitch of “${s.text}”`} />
      <div className="page how">
        <h1>How cloth remembers a voice</h1>
        <div className="row">
          <button type="button" className="big" aria-pressed={on('cloth')} onClick={() => say('cloth')}>
            <Icon name={on('cloth') ? 'stop' : 'play'} /> The stitches
          </button>
          <button type="button" className="big ghost" aria-pressed={on('plain')} onClick={() => say('plain')}>
            <Icon name={on('plain') ? 'stop' : 'play'} /> The stitches, played plainly
          </button>
          <button type="button" className="big ghost" aria-pressed={on('voice')} onClick={() => say('voice')}>
            <Icon name={on('voice') ? 'stop' : 'play'} /> The recording they came from
          </button>
        </div>
        <p className="lead">“{s.text}.” Play all three and judge the loss for yourself.</p>

        <h2>What the stitches say</h2>
        <p>
          The large panel is 32 rows tall. Each row is one band of pitch, from 80 to 7,000 hertz, spaced the way hearing
          is. Each column is 25 milliseconds. Bare cloth is quiet and the four shades step up in loudness, about eleven
          decibels at a time.
        </p>
        <p>
          The band beneath holds the melody: one stitch a column, higher when the voice is higher, missing when you breathe
          or whisper an “s”. A voice is a buzz shaped by a mouth. The line gives the buzz and the panel gives the mouth.
        </p>
        <p>
          The border is a ruler. Its teeth let a phone count the columns even when the cloth is bent, the dashed line keeps
          the middle straight, and the color blocks at each side show what every thread looks like in that light.
        </p>

        <h2>What it does not do</h2>
        <p>
          It does not look anything up, and it is never told the words or who is speaking. If you sew the wrong stitch, you
          hear the wrong stitch.
        </p>

        <h2>Where the smoothness comes from</h2>
        <p>
          A chart has room for the outline of a voice and not for its grain. Played plainly, by the rules at the foot of
          this page, it is understandable but buzzes like an old robot. So the app finishes it with two small neural
          networks that run in your browser. They were trained on other people reading aloud. They get the stitches and
          nothing else, and fill in the fine detail a voice with that outline would have.
        </p>
        <p>
          So the timing, the tune and the shape of every sound are yours, and the grain is a good guess. The second button
          plays the same stitches without the guess.
        </p>

        <h2>If the voice came through a phone</h2>
        <p>
          A phone line carries sound up to about 3,400 hertz, and an “s” lives above that. A voicemail turned straight into
          stitches would have nine empty rows at the top and lose one word in five. So before drawing the chart, the app
          looks at the rows that survived and works out what the others most likely held, using a third small network
          trained on readers heard with and without a phone line. Those rows are a guess too. They are stitched like the
          rest, so the cloth still holds everything you hear.
        </p>

        <h2>How well it works</h2>
        <p>
          We took 213 short clips by 17 readers, none of them used to train it, played them to a speech recognizer
          (Whisper base.en) and counted the words it got wrong. We did use them to choose between versions. The four samples on the first page are among the clearest
          we found, so expect a little less from yours.
        </p>
        <table className="results">
          <tbody>
            <tr>
              <th scope="row">The original recordings</th>
              <td>6% wrong</td>
            </tr>
            <tr>
              <th scope="row">Straight from the chart</th>
              <td>10% wrong</td>
            </tr>
            <tr>
              <th scope="row">From a photo, with one square in fifty sewn wrong</th>
              <td>12% wrong</td>
            </tr>
            <tr>
              <th scope="row">From the chart, after an ordinary phone line</th>
              <td>14% wrong</td>
            </tr>
            <tr>
              <th scope="row">From the chart, after a mobile phone line</th>
              <td>19% wrong</td>
            </tr>
          </tbody>
        </table>
        <p>
          Is it still the same person? We held a line-up. A speaker recognition program got to know 14 of the readers from
          other sentences, heard 210 of the clips and had to say who was speaking. From the original recordings it was right
          every time. From the chart it was right 95 times in 100, and 89 after a phone line. Guessing gets 7.
        </p>
        <p>
          The two phone lines were made in software, with 161 of the clips. A chart from a voicemail loses more words than one
          from a fresh recording, so listen before you print. The photos were computer-made:
          drawn cloth, bent, tilted, badly lit, blurred and compressed.
        </p>
        <p>
          Then came <Link to="/hear#print">a real one</Link>: a page from a printer at home, in black ink, under a lamp, taken with a phone.
          Every word came back, but the “s” in “Paris” had a lisp. The ink had thrown the lamp’s light back at the camera, and more
          than a quarter of the squares were read in the wrong shade. Now the app works out that shine and takes it off first, which leaves
          a tenth. The sentence is one of our four samples, which are among the clearest we found. Nobody has
          photographed a sewn piece yet, and real cloth will bring surprises.
        </p>

        <h2>Sealed gifts</h2>
        <p>
          Your browser cuts the chart into strips and locks each one with a key it makes up on the spot. The database gets
          the locked strips and hands them out in order. The key is in the part of the link after the #, which browsers do
          not send to servers. So the database has the strips and no key, and the link has the key and no strips.
        </p>
        <p>
          The honesty is the stitcher’s. Nothing stops someone from ticking off a strip they have not sewn, except wanting to
          do it properly. Opened strips are also kept in the stitcher’s own browser. The locked copies are cleared away once
          a gift has gone two years without a strip being opened.
        </p>

        <h2 id="back">If this site is gone</h2>
        <p>
          The page does not need it. Every finished page has a back, with room for a name and a date as on an old
          photograph, and the rules for hearing the front.
        </p>
        <figure className="both">
          <a href="/stranger/front.jpg">
            <img src="/stranger/front.jpg" alt="The front: a stitched voice in blue, titled “Who is this?”" loading="lazy" width="1200" height="900" />
          </a>
          <a href="/stranger/back.jpg">
            <img src="/stranger/back.jpg" alt="The back: the same picture with its five parts numbered, the rules in three short columns, and lines to write on" loading="lazy" width="1200" height="900" />
          </a>
          <figcaption>The two computer-made photos a stranger got.</figcaption>
        </figure>
        <p>
          We tested that. An AI agent that had never seen this app got those two pictures and nothing else: no code, no
          website, no hint of the words. In two minutes it wrote its own player. This is what came out, with no neural
          network to smooth it:
        </p>
        <audio controls preload="none" src="/stranger/heard.mp3" aria-label="The page as the stranger heard it" />
        <p>
          The reader said “Some time you’ll tell me, please, won’t you?” A speech recognizer heard every word. It was
          the second try. The first agent, with another page, got every word but one and told us what was unclear, so we
          reworded the back.
        </p>
        <details>
          <summary>The whole format</summary>
          <pre tabIndex={0}>{format}</pre>
        </details>

        <h2>Who did it first</h2>
        <p>
          Around 1950 Franklin Cooper’s Pattern Playback, at Haskins Laboratories, spoke from pictures of speech painted on
          a moving belt. In 2009 Magdalena Kohler and Hanna Wiesener’s Trikoton knitted the frequencies of spoken messages
          into clothes. In 2026 a thesis at Drexel University played embroidered patterns as music through a webcam. We have
          not found anyone who put a spoken sentence into hand-sewable stitches and read it back from a photo.
        </p>

        <h2 id="credits">Credits</h2>
        <p>
          The sample voices are from <a href="https://www.openslr.org/12/">LibriSpeech</a> (CC BY 4.0), which comes from
          LibriVox readings of public-domain books. Two of the networks are ours, trained on{' '}
          <a href="https://www.openslr.org/141/">LibriTTS-R</a> (CC BY 4.0). The last step of the sound is{' '}
          <a href="https://huggingface.co/BSC-LT/vocos-mel-22khz">Vocos-mel-22khz</a> by the Language Technologies Unit of
          the Barcelona Supercomputing Center (Apache License 2.0), which we trained further.{' '}
          <a href="https://github.com/microsoft/onnxruntime">ONNX Runtime Web</a> by Microsoft (MIT) runs them. The
          typeface is Familjen Grotesk (SIL Open Font License). <a href="/player/README.md">More on the networks</a>.{' '}
          <a href="https://github.com/JacobDackman/sampler">The code of the whole app</a> is open too (MIT).
        </p>
      </div>
    </>
  )
}
