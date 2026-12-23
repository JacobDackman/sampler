# The natural player's networks

They run in the browser. Nothing is sent anywhere.

- `shape.onnx` (7 MB): from a chart to a fine picture of speech. Ours, MIT licence like the rest of Sampler. Trained on
  25,000 clips by 192 readers from [LibriTTS-R](https://www.openslr.org/141/) (Koizumi et al., CC BY 4.0). While it was
  trained, [Whisper tiny.en](https://huggingface.co/openai/whisper-tiny.en) (Apache 2.0) helped judge whether speech
  stayed clear. Whisper is not part of the player.
- `vocos.onnx` (16 MB): from that picture to sound. This is
  [Vocos-mel-22khz](https://huggingface.co/BSC-LT/vocos-mel-22khz) by the Language Technologies Unit of the Barcelona
  Supercomputing Center, Apache License 2.0, after [Vocos](https://github.com/gemelo-ai/vocos) by Hubert Siuzdak (MIT).
  Changed by us: the weights of all layers but the last are stored in 8 bits.
- They run on [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) by Microsoft (MIT).

Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0
