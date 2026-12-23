"""
Read one video clip: its speech as text, and the frames that differ most.

  python backend/clips.py <video file> --frames 12

saved_posts.py starts this in its own process with no keys, because the file comes from a stranger.
It prints JSON, or null if the file cannot be read. See docs/saved-posts-pipeline/ (ADR 16, 17).
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import sys

import av
import numpy as np
from faster_whisper import WhisperModel

MODEL = "Systran/faster-whisper-base"
REVISION = "ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66"
MAX_SIDE = 1280
MIN_DIFFERENCE = 4   # mean gray level difference, 0 to 255. Below it, two frames show the same thing.


def pick_different(thumbs: list[np.ndarray], limit: int) -> list[int]:
    """Indexes of the frames that differ most from each other, in time order."""
    keep = [len(thumbs) - 1]   # the last frame often shows the finished picture
    distance = [np.abs(t - thumbs[-1]).mean() for t in thumbs]
    while len(keep) < limit:
        i = int(np.argmax(distance))
        if distance[i] < MIN_DIFFERENCE:
            break
        keep.append(i)
        distance = [min(d, np.abs(t - thumbs[i]).mean()) for d, t in zip(distance, thumbs)]
    return sorted(keep)


def read_frames(path: str, limit: int) -> list[str]:
    """Look at one frame for each second. Returns up to `limit` of them as base64 JPEG."""
    thumbs, pictures, next_time = [], [], 0.0
    with av.open(path) as video:
        for frame in video.decode(video=0):
            if frame.time is None or frame.time < next_time:
                continue
            next_time = frame.time + 1
            thumbs.append(frame.reformat(width=64, height=36, format="gray").to_ndarray().astype(float))
            image, jpeg = frame.to_image(), io.BytesIO()
            image.thumbnail((MAX_SIDE, MAX_SIDE))
            image.save(jpeg, "JPEG", quality=80)
            pictures.append(jpeg.getvalue())
    if not pictures:
        raise ValueError("no frames")
    return [base64.b64encode(pictures[i]).decode() for i in pick_different(thumbs, limit)]


def read_speech(model: WhisperModel, path: str) -> tuple[str, list[dict]]:
    """(language, lines). A clip with no sound has no lines."""
    with av.open(path) as video:
        if not video.streams.audio:
            return "", []
    segments, info = model.transcribe(path, vad_filter=True, beam_size=1, condition_on_previous_text=False)
    lines = [{"at": round(s.start), "text": s.text.strip()} for s in segments]
    return info.language if lines else "", lines


def main() -> int:
    ap = argparse.ArgumentParser(description="Read one video clip.")
    ap.add_argument("file")
    ap.add_argument("--frames", type=int, required=True)
    args = ap.parse_args()
    model = WhisperModel(MODEL, device="cpu", compute_type="int8", revision=REVISION)   # outside the try: no model is not the fault of the file
    try:
        frames = read_frames(args.file, args.frames)
        language, transcript = read_speech(model, args.file)
    except Exception as e:
        print(f"{type(e).__name__}: {e}", file=sys.stderr)
        print("null")
        return 0
    print(json.dumps({"language": language, "transcript": transcript, "frames": frames}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
