"""Converts browser recordings (webm/ogg/mp4) to the Ogg/Opus mono 48 kHz format WhatsApp plays as a voice note."""
import io
import logging

import av
import numpy as np

log = logging.getLogger("zapflow.voice")
MAX_VOICE_BYTES = 50 * 1024 * 1024
SILENCE_PEAK = 0.003  # below this the microphone delivered no real sound
TARGET_PEAK = 0.89
MAX_GAIN = 30.0


class VoiceError(ValueError):
    pass


def _frames(data: bytes):
    """Yields float32 arrays shaped (channels, samples) at 48 kHz, keeping every input channel."""
    try:
        src = av.open(io.BytesIO(data))
    except av.FFmpegError:
        raise VoiceError("Não foi possível ler o áudio gravado")
    with src:
        if not src.streams.audio:
            raise VoiceError("O arquivo não contém áudio")
        layout = src.streams.audio[0].layout.name if src.streams.audio[0].layout else "mono"
        resampler = av.AudioResampler(format="fltp", layout=layout, rate=48000)
        try:
            for frame in src.decode(audio=0):
                for f in resampler.resample(frame):
                    yield f.to_ndarray()
            for f in resampler.resample(None):
                yield f.to_ndarray()
        except (av.FFmpegError, IndexError):
            raise VoiceError("Não foi possível ler o áudio gravado")


def _analyse(data: bytes):
    """Picks how to fold channels into mono (some laptop mic arrays cancel out when averaged) and the gain."""
    ch_sq = ch_peak = None
    mix_sq = mix_peak = 0.0
    samples = 0
    for arr in _frames(data):
        if not arr.size:
            continue
        if ch_sq is None:
            ch_sq, ch_peak = np.zeros(arr.shape[0]), np.zeros(arr.shape[0])
        ch_sq += np.square(arr, dtype=np.float64).sum(axis=1)
        ch_peak = np.maximum(ch_peak, np.abs(arr).max(axis=1))
        mix = arr.mean(axis=0)
        mix_sq += float(np.square(mix, dtype=np.float64).sum())
        mix_peak = max(mix_peak, float(np.abs(mix).max()))
        samples += arr.shape[1]
    if not samples:
        raise VoiceError("O áudio gravado está vazio")
    best = int(np.argmax(ch_sq))
    use_channel = len(ch_sq) > 1 and mix_sq < 0.25 * ch_sq[best]
    peak = float(ch_peak[best]) if use_channel else mix_peak
    if peak < SILENCE_PEAK:
        log.info("voice note rejected as silent: peak %.4f", peak)
        raise VoiceError("O áudio gravado está sem som. Verifique se o microfone certo está selecionado e liberado no navegador.")
    gain = min(MAX_GAIN, TARGET_PEAK / peak) if peak < 0.5 else 1.0
    log.info("voice note: %d ch, %.1fs, peak %.4f, gain %.1f, channel %s", len(ch_sq), samples / 48000, peak, gain, best if use_channel else "mix")
    return (best if use_channel else None), gain, samples


def to_voice_note(data: bytes) -> tuple[bytes, int]:
    """Returns (ogg_opus_bytes, seconds). Raises VoiceError for unreadable or silent audio."""
    channel, gain, samples = _analyse(data)
    out_buf = io.BytesIO()
    pts = 0
    with av.open(out_buf, mode="w", format="ogg") as dst:
        stream = dst.add_stream("libopus", rate=48000, layout="mono")
        stream.bit_rate = 32000
        for arr in _frames(data):
            if not arr.size:
                continue
            mono = arr[channel] if channel is not None else arr.mean(axis=0)
            pcm = (np.clip(mono * gain, -1.0, 1.0) * 32767).astype(np.int16).reshape(1, -1)
            frame = av.AudioFrame.from_ndarray(pcm, format="s16", layout="mono")
            frame.rate, frame.pts = 48000, pts
            pts += pcm.shape[1]
            for packet in stream.encode(frame):
                dst.mux(packet)
        for packet in stream.encode(None):
            dst.mux(packet)
    return out_buf.getvalue(), max(1, round(samples / 48000))
