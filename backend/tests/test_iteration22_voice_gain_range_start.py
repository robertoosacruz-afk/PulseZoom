# Iteration 22: voice gain/phase fix, audio Range support, /conversations/start, contact-card chat
import io
import os
from pathlib import Path

import av
import numpy as np
import pytest
import requests
from dotenv import load_dotenv, dotenv_values
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TOK = dotenv_values("/tmp/qa_tokens.env")
CREATED = []


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


def make_webm(left, right=None, rate=48000):
    """left/right float arrays in [-1,1]; stereo if right given"""
    layout = "stereo" if right is not None else "mono"
    data = np.stack([left, right]) if right is not None else left.reshape(1, -1)
    buf = io.BytesIO()
    with av.open(buf, "w", format="webm") as o:
        s = o.add_stream("libopus", rate=rate, layout=layout)
        n = 960
        for i in range(0, data.shape[1], n):
            chunk = data[:, i:i + n]
            if chunk.shape[1] < n:
                chunk = np.pad(chunk, ((0, 0), (0, n - chunk.shape[1])))
            pcm = (chunk * 32767).astype(np.int16)
            pcm = pcm.T.reshape(1, -1) if right is not None else pcm
            fr = av.AudioFrame.from_ndarray(pcm, format="s16", layout=layout)
            fr.sample_rate = rate
            fr.pts = i
            for p in s.encode(fr):
                o.mux(p)
        for p in s.encode(None):
            o.mux(p)
    return buf.getvalue()


def tone(seconds, amp, freq=440):
    t = np.arange(int(48000 * seconds)) / 48000
    return (amp * np.sin(2 * np.pi * freq * t)).astype(np.float64)


def decode(data):
    c = av.open(io.BytesIO(data))
    st = c.streams.audio[0]
    peak, samples, rate = 0.0, 0, None
    for fr in c.decode(audio=0):
        arr = fr.to_ndarray()
        if arr.dtype.kind == "i":
            arr = arr / float(np.iinfo(arr.dtype).max)
        peak = max(peak, float(np.abs(arr).max()) if arr.size else 0)
        samples += fr.samples
        rate = fr.sample_rate
    return c.format.name, st.codec_context.name, samples / (rate or 48000), peak, rate, st.codec_context.channels


@pytest.fixture(scope="module")
def conv_id():
    r = requests.post(f"{API}/conversations/simulate", headers=h(),
                      json={"customer_name": "TEST_Voz22", "text": "Oi, manda um audio"})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CREATED.append(cid)
    yield cid
    for c in CREATED:
        for m in mdb.messages.find({"conversation_id": c, "attachment.file_id": {"$exists": True}}):
            mdb.files.delete_one({"_id": m["attachment"]["file_id"]})
        mdb.wa_outbox.delete_many({"conversation_id": c})
        mdb.messages.delete_many({"conversation_id": c})
        mdb.conversations.delete_one({"_id": c})


def post_voice(cid, data, seconds=3, role="ADMIN"):
    return requests.post(f"{API}/conversations/{cid}/attachments", headers=h(role),
                         files={"file": ("rec.webm", data, "audio/webm;codecs=opus")},
                         data={"voice": "true", "seconds": str(seconds), "caption": ""})


def fetch(att, headers=None):
    return requests.get(f"{API}/media/{att['file_id']}", headers={**h(), **(headers or {})})


# Voice: quiet input (~0.01 peak) amplified
def test_quiet_voice_amplified(conv_id):
    r = post_voice(conv_id, make_webm(tone(3, 0.01)), seconds=99)
    assert r.status_code == 200, r.text
    att = r.json()["attachment"]
    assert att["kind"] == "audio" and att["seconds"] == 3
    m = fetch(att)
    assert m.status_code == 200
    fmt, codec, dur, peak, rate, ch = decode(m.content)
    assert fmt == "ogg" and codec == "opus" and rate == 48000 and ch == 1
    assert abs(dur - 3) < 0.2
    assert peak > 0.2, f"quiet input not amplified: peak={peak}"


# Voice: phase-inverted stereo (L=-R) uses strongest channel instead of cancelled mix
def test_phase_inverted_stereo(conv_id):
    left = tone(2, 0.3)
    r = post_voice(conv_id, make_webm(left, -left), seconds=2)
    assert r.status_code == 200, r.text
    att = r.json()["attachment"]
    assert att["seconds"] == 2
    fmt, codec, dur, peak, rate, ch = decode(fetch(att).content)
    assert ch == 1 and peak > 0.3, f"phase-cancelled output: peak={peak}"


# Voice: truly silent (<0.003) -> 422 Portuguese
def test_silent_rejected(conv_id):
    r = post_voice(conv_id, make_webm(tone(2, 0.001)))
    assert r.status_code == 422, r.text
    assert "sem som" in r.json()["detail"]


# Voice: normal loud input not clipped/over-amplified
def test_loud_voice_gain_1(conv_id):
    r = post_voice(conv_id, make_webm(tone(2, 0.7)), seconds=2)
    assert r.status_code == 200
    _, _, _, peak, _, _ = decode(fetch(r.json()["attachment"]).content)
    assert 0.5 < peak <= 1.0


# Media Range: 206 / 200 / 416
def test_media_range(conv_id):
    r = post_voice(conv_id, make_webm(tone(2, 0.3)), seconds=2)
    att = r.json()["attachment"]
    full = fetch(att)
    assert full.status_code == 200 and full.headers.get("accept-ranges") == "bytes"
    total = len(full.content)
    part = fetch(att, {"Range": "bytes=0-99"})
    assert part.status_code == 206
    assert part.headers["content-range"] == f"bytes 0-99/{total}"
    assert len(part.content) == 100 and part.content == full.content[:100]
    openend = fetch(att, {"Range": "bytes=100-"})
    assert openend.status_code == 206 and openend.content == full.content[100:]
    suffix = fetch(att, {"Range": "bytes=-50"})
    assert suffix.status_code == 206 and suffix.content == full.content[-50:]
    bad = fetch(att, {"Range": f"bytes={total + 10}-"})
    assert bad.status_code == 416
    assert bad.headers.get("content-range") == f"bytes */{total}"


def test_media_requires_auth(conv_id):
    r = post_voice(conv_id, make_webm(tone(1, 0.3)), seconds=1)
    fid = r.json()["attachment"]["file_id"]
    assert requests.get(f"{API}/media/{fid}").status_code == 401


# /conversations/start
def test_start_conversation_create_then_reuse():
    phone = "(11) 90000-2222"
    r = requests.post(f"{API}/conversations/start", headers=h("MEMBER"), json={"name": "TEST_Start22", "phone": phone})
    assert r.status_code == 200, r.text
    d = r.json()
    CREATED.append(d["id"])
    assert d["created"] is True
    conv = mdb.conversations.find_one({"_id": d["id"]})
    assert conv["customer_jid"] == "5511900002222@s.whatsapp.net"
    assert conv["status"] == "in_progress" and conv["is_group"] is False
    member_id = str(mdb.users.find_one({"email": "qa-member+clerk_test@example.com"})["_id"])
    assert conv["assigned_to"] == member_id
    r2 = requests.post(f"{API}/conversations/start", headers=h(), json={"name": "Other", "phone": "+55 11 90000-2222"})
    assert r2.status_code == 200 and r2.json() == {"id": d["id"], "created": False}
    g = requests.get(f"{API}/conversations/{d['id']}", headers=h())
    assert g.status_code == 200


def test_start_conversation_existing_by_phone(conv_id):
    conv = mdb.conversations.find_one({"_id": conv_id})
    if not conv.get("customer_phone"):
        pytest.skip("simulated conv has no phone")
    r = requests.post(f"{API}/conversations/start", headers=h(), json={"name": "X", "phone": conv["customer_phone"]})
    assert r.status_code == 200
    assert r.json()["id"] == conv_id and r.json()["created"] is False


def test_start_conversation_invalid_phone():
    r = requests.post(f"{API}/conversations/start", headers=h(), json={"name": "TEST_x", "phone": "abc-12-xx"})
    assert r.status_code == 400
    assert requests.post(f"{API}/conversations/start", json={"name": "a", "phone": "11987654321"}).status_code == 401
