"""Decoder choice (media/decode.py) and FrameStream's software fallback."""

from dataclasses import replace

import numpy as np
import pytest

from chiaro.media import decode
from chiaro.media.frames import FrameStream, SamplingPlan
from chiaro.media.probe import MediaInfo, probe

INFO = MediaInfo(
    duration=60, width=1920, height=1080, sar=1.0, fps=24.0, codec="hevc", pix_fmt="yuv420p10le",
    color_space="bt709", color_transfer="bt709", color_primaries="bt709", color_range="tv",
    rotation=0, bit_depth=10,
)  # fmt: skip


@pytest.fixture
def mac_with_vt(monkeypatch):
    monkeypatch.setattr(decode.sys, "platform", "darwin")
    monkeypatch.setattr(decode, "available_hwaccels", lambda: frozenset({"videotoolbox"}))


def test_auto_uses_hardware_only_for_slow_codecs(mac_with_vt):
    assert decode.choose_hwaccel(INFO, "auto") == "videotoolbox"
    assert decode.choose_hwaccel(replace(INFO, codec="h264"), "auto") is None


def test_override_off_and_forced(mac_with_vt):
    assert decode.choose_hwaccel(INFO, "off") is None
    assert decode.choose_hwaccel(replace(INFO, codec="h264"), "videotoolbox") == "videotoolbox"
    assert decode.choose_hwaccel(INFO, "cuda") is None  # not available: software


def test_no_platform_default(monkeypatch):
    monkeypatch.setattr(decode.sys, "platform", "linux")
    monkeypatch.setattr(decode, "available_hwaccels", lambda: frozenset({"vaapi"}))
    assert decode.choose_hwaccel(INFO, "auto") is None
    assert decode.choose_hwaccel(INFO, "vaapi") == "vaapi"


@pytest.mark.slow
def test_failed_hardware_falls_back_to_software(known_film):
    path, _ = known_film
    info = probe(path)
    plan = SamplingPlan(mode="fps", width=64, fps=2.0, reference_only=True, hwaccel="no-such-hwaccel")
    stream = FrameStream(str(path), info, plan)
    frames = np.concatenate(list(stream))
    assert stream.decoder == "software"
    assert len(frames) >= info.duration * 2 - 2
