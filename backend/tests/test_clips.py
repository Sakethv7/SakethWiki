"""The clip helper. Needs requirements-clips.txt, so it is skipped where those packages are missing."""
import base64

import pytest

av = pytest.importorskip("av")
np = pytest.importorskip("numpy")
pytest.importorskip("faster_whisper")

import clips


@pytest.fixture
def video(tmp_path):
    """9 seconds without sound: 3 s black, 3 s white, 3 s gray."""
    path = tmp_path / "v.mp4"
    with av.open(str(path), "w") as out:
        stream = out.add_stream("mpeg4", rate=5)
        stream.width, stream.height, stream.pix_fmt = 320, 180, "yuv420p"
        for shade in [0] * 15 + [255] * 15 + [128] * 15:
            for packet in stream.encode(av.VideoFrame.from_ndarray(np.full((180, 320, 3), shade, dtype=np.uint8), format="rgb24")):
                out.mux(packet)
        for packet in stream.encode():
            out.mux(packet)
    return str(path)


def test_each_scene_gives_one_frame(video):
    frames = clips.read_frames(video, 12)
    assert len(frames) == 3
    assert base64.b64decode(frames[0])[:2] == b"\xff\xd8"   # JPEG


def test_the_frame_limit_holds(video):
    assert len(clips.read_frames(video, 2)) == 2


def test_a_clip_with_no_sound_has_no_lines(video):
    assert clips.read_speech(None, video) == ("", [])


def test_a_file_that_is_no_video_prints_null(tmp_path, monkeypatch, capsys):
    bad = tmp_path / "bad.mp4"
    bad.write_bytes(b"not a video")
    monkeypatch.setattr(clips, "WhisperModel", lambda *a, **k: None)
    monkeypatch.setattr(clips.sys, "argv", ["clips.py", str(bad), "--frames", "12"])
    assert clips.main() == 0
    assert capsys.readouterr().out == "null\n"
