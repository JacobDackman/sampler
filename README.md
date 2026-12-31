# Sampler

Stitch a voice, then hear it again.

**[Try it](https://sampler.amplify.app)**

Press *Hear these stitches*, or open *Hear* and try a test photo.

Open a voicemail you can't delete, or say something new, and Sampler turns it into cross-stitch. Print the page and frame it tonight, or sew it by hand. Photograph it and it speaks, from the stitches alone. (Tested on computer-made photos and one real printed page so far, not yet on thread; see [How well it works](#how-well-it-works).) There is no recording behind it, no code to scan and no lookup: every stitch is a small piece of the sound.

![A photo of a printed page on a wooden table: a voice in black and gray cross-stitch inside a border, the title "For Anna", and the shadow of a head and a phone](public/photos/print.jpg)

*A real page, printed at home in black ink and photographed with a phone. It says "Do you remember that first walk we took together in Paris?"*

## What you can do with it

- **Make a piece.** Open a saved voicemail or any sound file, or record something new. Choose up to four seconds of it, and the threads.
- **Print it to frame.** The picture and a title. The words stay a secret until someone photographs it. The back has lines for a name and a date, and the rules for hearing the front if this app is gone.
- **Sew it.** A PDF chart with thread numbers, symbols, sizes and an honest guess at the hours.
- **Hear it grow.** Tick stitches off as you sew and play the piece at any point. It says only what is stitched.
- **Hear it from a photo.** The reader finds the border, counts its teeth, follows bent cloth or paper, divides out the light and names every stitch.
- **Send it sealed.** The chart opens one strip at a time, each after they mark the last one sewn. The person sewing finds out what you said by making it.

## How a voice fits in cloth

Each column is 25 ms. In the large panel, 32 rows are 32 bands of pitch and the four shades are loudness. The line below is the melody of the speech. Playing it back means making a buzz at that melody and shaping it the way the panel says a mouth did.

The whole format is one page: [docs/FORMAT.md](docs/FORMAT.md). It is meant to outlive this app, so every finished page the app prints carries a short version of it on the back. To check that this is enough, we gave AI agents photos of a front and a back and nothing else. Both wrote a player that works, in about two minutes: [docs/stranger](docs/stranger). An earlier agent, given only the format page, wrote [docs/reader.py](docs/reader.py). It plays the chart plainly: understandable, and as buzzy as an old robot.

The app's own player starts from the same plain sound and finishes it with two small neural networks that run in the browser. They get the chart and nothing else: no words, no recording, no speaker. They fill in the fine grain that a chart has no room for, so the timing, tune and shape of each sound come from the stitches and the grain is a good guess. "How it works" in the app plays both, so you can hear the difference. What they are and where they come from: [public/player](public/player/README.md).

## How well it works

213 clips of two to four seconds, by 17 readers in LibriSpeech test-clean. None of these clips was used to build the codec or the photo reader, or to train the networks, though the same readers appear in clips we did use for the codec and the photo reader. We did use them to choose between versions of the networks and to set one number in the player, so the two rows with networks may flatter them a little. A speech recognizer (faster-whisper, `base.en`, its standard settings) transcribed each version, and [UTMOS](https://github.com/sarulab-speech/UTMOS22), a program trained on listeners' ratings, scored how natural it sounds from 1 to 5.

| Version | Words wrong | Naturalness |
|---|---|---|
| Original recordings | 5.6% | 4.05 |
| Played from the chart | 10.0% | 3.58 |
| Read from a photo, with sewing mistakes | 11.9% | 3.34 |
| Played from the chart plainly, without the networks | 9.9% | 1.95 |
| Played from the chart by `docs/reader.py` | 11.6% | |

So the words come from the stitches, and the networks make them sound like a person.

**Is it still the same person?** A line-up: [WeSpeaker's ResNet34](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM), trained on VoxCeleb, learned each reader from their other sentences and had to say who speaks in this one. That takes at least two clips a reader, so it leaves 210 clips by 14 readers; guessing gets 7%.

| Heard | Right reader picked |
|---|---|
| Original recordings | 100% |
| Played from the chart | 95.2% |
| Played plainly, without the networks | 87.6% |
| Played from the chart, after an ordinary phone line (159 of the clips) | 89.3% |

Each reader was recorded with one microphone in one room, which helps the program a little.

**Voicemails.** A phone line cuts off everything above about 3,400 Hz, so a voicemail's chart would have its top rows bare. [`src/engine/mend.ts`](src/engine/mend.ts) notices that and works out the missing rows before the chart is drawn, with a network of 744,000 weights trained on LibriTTS-R readers heard with and without a phone line. The rows the phone did carry stay as they were heard. We sent 161 of the clips above, by 16 readers it never heard, through two kinds of phone line in software:

| Words wrong | Ordinary line (G.711) | Mobile line (GSM) |
|---|---|---|
| The phone recordings themselves | 7.5% | 7.4% |
| Played from the chart, missing rows left bare | 18.3% | 23.7% |
| Played from the chart, missing rows worked out | **13.7%** | **19.3%** |
| For comparison: the chart of the clean recordings | 9.8% | 9.8% |

So it wins back about half of what an ordinary line costs and a third of what a mobile line costs. The rest is the codec: a mobile line also roughs up the rows it carries. A smaller first network scored 16.4% and 21.7% on the same clips, so we trained a bigger one. These are phone lines in software; real voicemails may do better or worse.

The sewing mistakes: one square in 50 of the voice panel is wrong (a stitch a shade off or missing, or a stray one on bare cloth), and one melody stitch in 50 is moved a row or missing. The four samples in the app are among the clearest we found, so expect other voices to do a little worse.

A clean picture of a page, such as a screenshot, should be the easy case, and it wasn't: the reader refused 7 of 144 (two pages, 24 sizes, three qualities). It had settled for a border with one corner in the wrong place. Now it reads all 144, with 0.3% of the squares wrong on average and 4.8% at worst.

Some sets of clips are simply harder, so compare each number with the originals above it. Two earlier sets, heard through an earlier player and with the recognizer’s second tries turned off, gave 6.4%, 13.9% and 17.1% (129 clips) and 8.5%, 18.0% and 21.3% (154 clips) for the originals, the chart and the photos. The first showed that the photo reader sometimes slipped a tooth on bent cloth, which we fixed. The player changed after the first real phone photo, of a page on a computer screen: every word came back, but the voice sounded metallic and scratchy. The networks came out of that.

The reader got the width of all 213 pieces right. The photos came from a separate camera simulator that bends, tilts, shades, blurs and compresses a drawing of the cloth. **It has not yet been tested on a piece sewn by hand.**

### The first real page

That is the photo at the top of this file. The app was written by Claude, an AI. The person who entered it in the competition printed a page at home, in black ink, and photographed it with a phone under a lamp. They had no idea what it was going to say. The app found the border at the first try, and they heard "Do you remember that first walk we took together in Paris?", every word. But the "s" at the end of "Paris" had a lisp.

The ink had thrown the lamp's light back at the camera, more on one side than on the other. So the thread key and the stitches no longer matched, and more than a quarter of the squares in the voice panel were read in the wrong shade, nearly all of them by one. None of our computer-made photos had shown that. The reader now works out that shine from the two thread keys and the stitches and takes it off before it names a shade ([`src/engine/photo.ts`](src/engine/photo.ts)). In the same photo a tenth are wrong now, and the same person says the voice sounds good.

| Squares in the wrong shade | Before | Now |
|---|---|---|
| The photo as it came from the phone, 4000 by 3000 | 27.1% | 10.0% |
| [`print.jpg`](public/photos/print.jpg), the same photo at 2000 by 1500 | 28.5% | 10.0% |

It is one page, one printer and one phone, and the sentence is one of the app's own samples, which are among the clearest we found. You can [try the photo yourself](https://sampler.amplify.app/hear#print). We made it smaller and took out the camera's own data (time and model); nothing else in it was changed.

The photo row in the first table was measured before this change. On the same 213 pictures the new reader names 3 squares in 10,000 differently, so we let the row stand.

## What came before

Around 1950 Franklin Cooper's Pattern Playback, at Haskins Laboratories, spoke from pictures of speech painted on a moving belt. Sampler is a descendant of that machine, and of the vocoder.

[TRIKOTON](http://www.electricfoxy.com/electricfoxy/2009/03/voice-pattern-knitting) (Magdalena Kohler and Hanna Wiesener, 2009) knitted the frequency bands of a spoken message into garments. We found no mention of playing one back.

Waveform art with a "play" app is common; the ones we looked at recognize the picture and stream a stored recording. A [2026 Drexel thesis](https://researchdiscovery.drexel.edu/esploro/outputs/graduate/Algorithmic-garments-encoding-and-scanning-musical/991022193194004721) embroidered musical patterns and played them from a webcam, as notes. We have not found an earlier piece of hand-sewable cloth that holds a spoken sentence and gives it back.

## Built on AWS Amplify

- **Hosting:** a static Vite and React app. `amplify.jsonc` sets the build and `spa_fallback`, so a gift link works on a direct visit.
- **Database:** Amplify's managed Postgres, for sealed gifts only. [One migration](migrations) holds the whole schema.
- **Data API and client SDK:** the browser calls five database functions with the publishable key.

There is no server code and there are no accounts. A link is the only permission. So both tables have row level security on, no policies and no grants, and five `security definer` functions are the only door. Each one checks a 128-bit token (stored as a hash), returns only what that token may see, and has an empty `search_path`.

The strips are encrypted in the maker's browser with AES-GCM. The key is in the part of the link after `#`, which browsers do not send. The database has the strips but no key; the link has the key but no strips.

Recordings and photos never leave the browser. Charts and progress stay there too, unless you seal a gift: then the encrypted chart is uploaded, and the maker's link shows how many strips have been opened.

A new gift is refused when 400 were left in the last hour or 50,000 are stored, so nobody can fill the free database and pause it for everyone. Leaving a gift also sweeps out up to 50 that have gone two years without a strip being opened.

The app was built with the `aws-amplify` skill from the [Agent Toolkit for AWS](https://github.com/aws/agent-toolkit-for-aws), installed with `aws agent-toolkit add-skill --skill-name aws-amplify`. See [docs/amplify-skill.md](docs/amplify-skill.md).

## Run it

You need Node 22.12 or newer, the AWS CLI, and Docker for the local database.

```bash
npm install
aws amplifygen3 local run     # database and dev server together
npm test                      # everything that needs no database
AMPLIFY_BACKEND_URL=http://localhost:3001 AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local npm test
```

`npm run dev` alone runs everything except sealed gifts.

```bash
aws amplifygen3 deploy -e preview
```

## Where things are

| Path | What |
|---|---|
| `src/engine/voice.ts` | Speech to stitches and back |
| `src/engine/photo.ts` | Photo to stitches |
| `src/engine/layout.ts` | Where everything sits on the cloth |
| `src/lib/seal.ts`, `src/lib/gifts.ts` | Sealed gifts, browser side |
| `migrations/` | Sealed gifts, database side |

## Credits

Sample voices: [LibriSpeech](https://www.openslr.org/12/) (Panayotov, Chen, Povey, Khudanpur), CC BY 4.0, from LibriVox readings of public-domain books. Typeface: Familjen Grotesk, OFL. Thread numbers refer to DMC stranded cotton; this project is not connected with DMC. Code: [MIT](LICENSE).

The app was made with Claude Code for the AWS "Amplify Your Ideas" competition, December 2026.
