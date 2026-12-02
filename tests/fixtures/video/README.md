`tiny.avi` (2 s, 320×240 MPEG-4 Part 2 video, 8-bit PCM audio) is the one committed video: AVI is a container
Mediabunny can't read and browsers can't make, so it's the only way to test the ffmpeg path end to end.
Made with:

    ffmpeg -f lavfi -i "testsrc2=size=320x240:rate=12:duration=2" -f lavfi -i "sine=frequency=440:duration=2:sample_rate=11025" \
      -c:v mpeg4 -q:v 12 -c:a pcm_u8 -ac 1 -shortest tiny.avi

Every other test video is made in the page by tests/browser/support/media.ts.
