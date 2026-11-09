"""Training lessons: a video, a rich-text explanation and a PDF (uploaded file or link) per lesson."""
from urllib.parse import urlparse

import nh3
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

from core import db, new_id, now_iso
from storage import drop_file

router = APIRouter(prefix="/lessons")
ALLOWED_TAGS = {"p", "br", "strong", "b", "em", "i", "u", "s", "h2", "h3", "ul", "ol", "li", "blockquote", "a", "div", "span"}


def _url(v: str | None) -> str | None:
    v = (v or "").strip()
    if not v:
        return None
    if "://" not in v:
        v = "https://" + v
    p = urlparse(v)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise ValueError("Link inválido")
    return v


class LessonIn(BaseModel):
    title: str = Field(min_length=1, max_length=150)
    video_url: str | None = Field(default=None, max_length=1000)
    content: str = Field(default="", max_length=100_000)
    pdf_url: str | None = Field(default=None, max_length=1000)
    pdf_file: dict | None = None  # attachment returned by /lessons/pdf

    @field_validator("video_url", "pdf_url")
    @classmethod
    def links(cls, v: str | None) -> str | None:
        return _url(v)

    @field_validator("title")
    @classmethod
    def strip_title(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Informe o título da aula")
        return v.strip()

    @field_validator("pdf_file")
    @classmethod
    def only_pdf(cls, v: dict | None) -> dict | None:
        if v and not v.get("file_id"):
            raise ValueError("Envie um arquivo PDF")
        return v


def lesson_out(d: dict) -> dict:
    return {"id": d["_id"], **{k: d.get(k) for k in ("title", "video_url", "content", "pdf_url", "pdf_file",
                                                     "created_by_name", "updated_at", "created_at")}}


async def _pdf_record(pdf: dict | None) -> dict | None:
    """The stored PDF a lesson points at, taken from our own file records (never trusted from the client)."""
    if not pdf:
        return None
    f = await db.files.find_one({"_id": pdf["file_id"], "is_deleted": False, "content_type": "application/pdf"})
    if not f:
        raise HTTPException(400, "Envie um arquivo PDF")
    return {"file_id": f["_id"], "filename": f["filename"], "content_type": f["content_type"], "size": f.get("size")}


async def _fields(body: LessonIn) -> dict:
    content = nh3.clean(body.content, tags=ALLOWED_TAGS, url_schemes={"http", "https", "mailto"},
                        set_tag_attribute_values={"a": {"target": "_blank"}})
    return {**body.model_dump(), "content": content, "pdf_file": await _pdf_record(body.pdf_file), "updated_at": now_iso()}


@router.get("")
async def list_lessons():
    return [lesson_out(d) for d in await db.lessons.find().sort("created_at", 1).to_list(500)]


@router.get("/{lesson_id}")
async def get_lesson(lesson_id: str):
    d = await db.lessons.find_one({"_id": lesson_id})
    if not d:
        raise HTTPException(404, "Aula não encontrada")
    return lesson_out(d)


async def create_lesson(body: LessonIn, user: dict) -> dict:
    doc = {"_id": new_id(), **(await _fields(body)), "created_by": str(user["_id"]),
           "created_by_name": user.get("name") or user.get("email"), "created_at": now_iso()}
    await db.lessons.insert_one(doc)
    return lesson_out(doc)


@router.put("/{lesson_id}")
async def update_lesson(lesson_id: str, body: LessonIn):
    fields = await _fields(body)
    old = await db.lessons.find_one_and_update({"_id": lesson_id}, {"$set": fields})
    if not old:
        raise HTTPException(404, "Aula não encontrada")
    old_pdf = (old.get("pdf_file") or {}).get("file_id")
    if old_pdf != (fields["pdf_file"] or {}).get("file_id"):
        await drop_file(old_pdf)
    return lesson_out({**old, **fields})


@router.delete("/{lesson_id}")
async def delete_lesson(lesson_id: str):
    old = await db.lessons.find_one_and_delete({"_id": lesson_id})
    if not old:
        raise HTTPException(404, "Aula não encontrada")
    await drop_file((old.get("pdf_file") or {}).get("file_id"))
    return {"ok": True}
