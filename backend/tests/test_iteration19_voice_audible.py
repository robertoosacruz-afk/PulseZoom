# Iteration 19: voice notes are converted server-side to Ogg/Opus and must NOT be silent
import io
import os
import uuid
from datetime import datetime, timezone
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
FAKE_JID = "5500000000019@s.whatsapp.net"
CREATED_CONVS = []
TONE = Path("/app/memory/tone.webm").read_bytes()


def now():
    return datetime.now(timezone.utc).isoformat()


def decode(data):
    """returns (format_name, codec, seconds, peak, sample_rate, channels)"""
    c = av.open(io.BytesIO(data))
    st = c.streams.audio[0]
    peak, samples, rate = 0.0, 0, None
    for fr in c.decode(audio=0):
        a = fr.to_ndarray().astype(np.float64)
        if a.dtype.kind != "f" or fr.format.name.startswith(("s16", "s32")):
            pass
        arr = fr.to_ndarray()
        if arr.dtype.kind == "i":
            arr = arr / float(np.iinfo(arr.dtype).max)
        peak = max(peak, float(np.abs(arr).max()) if arr.size else 0)
        samples += fr.samples
        rate = fr.sample_rate
    ch = st.codec_context.channels
    return c.format.name, st.codec_context.name, samples / (rate or 48000), peak, rate, ch


def silent_webm(seconds=2):
    buf = io.BytesIO()
    with av.open(buf, "w", format="webm") as o:
        s = o.add_stream("libopus", rate=48000, layout="mono")
        for i in range(seconds * 50):
            fr = av.AudioFrame.from_ndarray(np.zeros((1, 960), dtype=np.int16), format="s16", layout="mono")
            fr.sample_rate = 48000
            fr.pts = i * 960
            for p in s.encode(fr):
                o.mux(p)
        for p in s.encode(None):
            o.mux(p)
    return buf.getvalue()


@pytest.fixture(scope="module")
def s():
    x = requests.Session()
    x.headers.update({"Authorization": f"Bearer {TOK['ADMIN_TOKEN']}"})
    yield x
    mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
    for cid in CREATED_CONVS:
        for m in mdb.messages.find({"conversation_id": cid}):
            if m.get("attachment"):
                mdb.files.delete_one({"_id": m["attachment"].get("file_id")})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})


def make_conv(jid=None):
    cid = "TEST_" + uuid.uuid4().hex[:10]
    doc = {"_id": cid, "customer_name": "TEST_Voice19", "customer_phone": "+55 00 00000-0019", "status": "open",
           "assigned_to": None, "assigned_to_name": None, "tags": [], "unread": 0, "last_message": "oi",
           "last_message_at": now(), "last_from": "customer", "created_at": now()}
    if jid:
        doc["customer_jid"] = jid
    mdb.conversations.insert_one(doc)
    CREATED_CONVS.append(cid)
    return cid


def post(s, cid, data, name="audio-1.webm", ctype="audio/webm", voice="true", seconds="7"):
    form = {"seconds": seconds}
    if voice is not None:
        form["voice"] = voice
    return s.post(f"{API}/conversations/{cid}/attachments", files={"file": (name, data, ctype)}, data=form)


class TestConversion:
    def test_source_tone_is_audible(self):
        fmt, codec, secs, peak, _, _ = decode(TONE)
        print("source", fmt, codec, secs, peak)
        assert peak > 0.1 and 1.5 < secs < 2.5

    def test_tone_converted_to_ogg_opus_audible(self, s):
        cid = make_conv()
        r = post(s, cid, TONE)
        assert r.status_code == 200, r.text
        att = r.json()["attachment"]
        assert att["content_type"] == "audio/ogg"
        assert att["filename"].endswith(".ogg")
        assert att["kind"] == "audio"
        g = s.get(f"{API}/media/{att['file_id']}")
        assert g.status_code == 200
        assert g.headers["content-type"].startswith("audio/ogg")
        assert g.content[:4] == b"OggS"
        fmt, codec, secs, peak, rate, ch = decode(g.content)
        print("converted", fmt, codec, secs, peak, rate, ch)
        assert fmt == "ogg" and codec == "opus"
        assert 1.5 < secs < 2.6
        assert peak > 0.1
        assert ch == 1

    def test_silent_webm_422(self, s):
        cid = make_conv()
        r = post(s, cid, silent_webm())
        assert r.status_code == 422, r.text
        assert "sem som" in r.json()["detail"]
        assert mdb.messages.count_documents({"conversation_id": cid}) == 0

    def test_garbage_422(self, s):
        cid = make_conv()
        r = post(s, cid, os.urandom(4000))
        assert r.status_code == 422, r.text
        assert r.json()["detail"] == "Não foi possível ler o áudio gravado"

    def test_empty_file_voice(self, s):
        cid = make_conv()
        r = post(s, cid, b"")
        print("empty", r.status_code, r.text)
        assert r.status_code == 422

    def test_non_voice_unchanged(self, s):
        cid = make_conv()
        r = post(s, cid, TONE, name="TEST_tone.webm", voice=None)
        assert r.status_code == 200, r.text
        att = r.json()["attachment"]
        assert att["filename"] == "TEST_tone.webm"
        g = s.get(f"{API}/media/{att['file_id']}")
        assert g.content == TONE


class TestOutbox:
    def test_paired_job_uses_server_seconds(self, s):
        cid = make_conv(FAKE_JID)
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
        try:
            r = post(s, cid, TONE, seconds="99")
            job = mdb.wa_outbox.find_one({"conversation_id": cid})
        finally:
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
            mdb.wa_outbox.delete_many({"conversation_id": cid})
        assert r.status_code == 200, r.text
        assert r.json()["delivery"] == "queued"
        assert job is not None
        assert job["voice"] is True
        assert job["seconds"] == 2
        assert job["attachment"]["content_type"] == "audio/ogg"


def tone_mp4(seconds=2):
    buf = io.BytesIO()
    with av.open(buf, "w", format="mp4") as o:
        s = o.add_stream("aac", rate=48000, layout="mono")
        t = np.arange(seconds * 48000) / 48000
        pcm = (np.sin(2 * np.pi * 440 * t) * 0.4).astype(np.float32).reshape(1, -1)
        fr = av.AudioFrame.from_ndarray(pcm, format="flt", layout="mono")
        fr.sample_rate = 48000
        for p in s.encode(fr):
            o.mux(p)
        for p in s.encode(None):
            o.mux(p)
    return buf.getvalue()


# Safari/iOS MediaRecorder produces audio/mp4 (AAC)
class TestSafariMp4:
    def test_mp4_aac_converted(self, s):
        cid = make_conv()
        r = post(s, cid, tone_mp4(), name="audio-1.m4a", ctype="audio/mp4")
        assert r.status_code == 200, r.text
        g = s.get(f"{API}/media/{r.json()['attachment']['file_id']}")
        fmt, codec, secs, peak, _, _ = decode(g.content)
        assert fmt == "ogg" and codec == "opus" and peak > 0.1 and 1.5 < secs < 2.6
