# Can a stranger hear the page?

Every finished page Sampler prints has a back with the rules for hearing the front. This is the test of that back.

An AI agent (Claude Sonnet, started fresh) was given `front.jpg` and `back.jpg` and told to do what the back says. It was told not to open a website, look at other files or use speech recognition. Two minutes later it handed over [`hear.py`](hear.py) and `heard.wav`. Both are here as it left them.

A speech recognizer (faster-whisper, `base.en`) heard in `heard.wav`: "Sometime you'll tell me please, won't you?" The reader had said: "Some time you'll tell me, please, won't you?"

It was the second try of two. The first, by Claude Opus with another reader and an earlier wording of the back, also worked: "Cold is it, my darling? Bless your sweet face" was heard as "Cool, is it my darling? Bless your sweet face." Its report of what was unclear led to the wording here.

The photos are computer-made: the PDF from the app, bent, tilted, shaded and blurred, on a drawn table. The voice is from LibriSpeech (1995-1826-0025, CC BY 4.0).

    python3 hear.py   # needs numpy, scipy and OpenCV
