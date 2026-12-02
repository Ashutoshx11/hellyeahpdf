# Speech fixtures

`jfk.ogg` (Opus, 11 s) and `jfk.webm` (the same sound with a plain VP9 picture) are the opening of
John F. Kennedy's inaugural address, 20 January 1961: "And so, my fellow Americans, ask not what your
country can do for you; ask what you can do for your country."

The recording is a work of the United States federal government and is in the public domain. This copy
was made from `jfk.wav` in the transformers.js documentation dataset
(https://huggingface.co/datasets/Xenova/transformers.js-docs), re-encoded with ffmpeg:

```sh
ffmpeg -i jfk.wav -ac 1 -ar 48000 -c:a libopus -b:a 32k jfk.ogg
ffmpeg -f lavfi -i "color=c=0x223344:s=160x90:r=5" -i jfk.ogg -shortest -c:v libvpx-vp9 -b:v 20k -c:a copy jfk.webm
```
