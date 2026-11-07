"""Converts browser recordings (webm/ogg/mp4) to the Ogg/Opus mono 48 kHz format WhatsApp plays as a voice note."""
import io

import av
import numpy as np

MAX_VOICE_BYTES = 50 * 1024 * 1024
SILENCE_PEAK = 0.003  # below this the microphone delivered no real sound


class VoiceError(ValueError):
    pass


def to_voice_note(data: bytes) -> tuple[bytes, int]:
    """Returns (ogg_opus_bytes, seconds). Raises VoiceError for unreadable or silent audio."""
    try:
        src = av.open(io.BytesIO(data))
    except av.FFmpegError:
        raise VoiceError("Não foi possível ler o áudio gravado")
    out_buf = io.BytesIO()
    peak = 0.0
    samples = 0
    with src, av.open(out_buf, mode="w", format="ogg") as dst:
        stream = dst.add_stream("libopus", rate=48000, layout="mono")
        stream.bit_rate = 32000
        resampler = av.AudioResampler(format="s16", layout="mono", rate=48000)
        try:
            for frame in src.decode(audio=0):
                for f in resampler.resample(frame):
                    arr = f.to_ndarray()
                    if arr.size:
                        peak = max(peak, float(np.abs(arr).max()) / 32768.0)
                    samples += f.samples
                    for packet in stream.encode(f):
                        dst.mux(packet)
            for f in resampler.resample(None):
                samples += f.samples
                for packet in stream.encode(f):
                    dst.mux(packet)
            for packet in stream.encode(None):
                dst.mux(packet)
        except (av.FFmpegError, IndexError):
            raise VoiceError("Não foi possível ler o áudio gravado")
    if samples == 0:
        raise VoiceError("O áudio gravado está vazio")
    if peak < SILENCE_PEAK:
        raise VoiceError("O áudio gravado está sem som. Verifique se o microfone certo está selecionado e liberado no navegador.")
    return out_buf.getvalue(), max(1, round(samples / 48000))
