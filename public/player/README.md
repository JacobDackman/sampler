# The natural player's networks

They run in the browser. Nothing is sent anywhere.

- `shape.gz` (5 MB): from a chart to a fine picture of speech. Ours, MIT licence like the rest of Sampler. Trained on
  25,000 clips by 192 readers from [LibriTTS-R](https://www.openslr.org/141/) (Koizumi et al., CC BY 4.0). While it was
  trained, [Whisper tiny.en](https://huggingface.co/openai/whisper-tiny.en) (Apache 2.0) helped judge whether speech
  stayed clear. We used [UTMOS](https://github.com/sarulab-speech/UTMOS22) to choose between versions. Neither is
  part of the player.
- `vocos.gz` (10 MB): from that picture to sound. This is
  [Vocos-mel-22khz](https://huggingface.co/BSC-LT/vocos-mel-22khz) by the Language Technologies Unit of the Barcelona
  Supercomputing Center, Apache License 2.0, after [Vocos](https://github.com/gemelo-ai/vocos) by Hubert Siuzdak (MIT).
  Changed by us: trained further, together with `shape`, on the same clips, then exported to ONNX, the weights of all layers but the last rounded to 64 levels, and packed with gzip.
- `runtime.gz` (4 MB, made by the build): [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) by Microsoft (MIT),
  which runs them.

One more network works before the chart is drawn, not while it is played: `src/engine/mend.bin` (744 KB) fills the rows a
phone line cuts off a voicemail. Ours, MIT licence, trained on the same LibriTTS-R clips sent through simulated phone lines.

The Apache License 2.0 is in [LICENSE-Apache-2.0.txt](LICENSE-Apache-2.0.txt).
