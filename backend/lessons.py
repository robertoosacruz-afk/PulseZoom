"""Training lessons: a video, a rich-text explanation and a PDF (uploaded file or link) per lesson."""
from urllib.parse import urlparse

import nh3
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

from core import db, new_id, now_iso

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

    @field_validator("pdf_file")
    @classmethod
    def only_pdf(cls, v: dict | None) -> dict | None:
        if v and not (v.get("file_id") and (v.get("content_type") or "").startswith("application/pdf")):
            raise ValueError("Envie um arquivo PDF")
        return v and {k: v[k] for k in ("file_id", "filename", "content_type", "size") if k in v}


def lesson_out(d: dict) -> dict:
    return {"id": d["_id"], **{k: d.get(k) for k in ("title", "video_url", "content", "pdf_url", "pdf_file",
                                                     "created_by_name", "updated_at", "created_at")}}


def _fields(body: LessonIn) -> dict:
    return {**body.model_dump(), "content": nh3.clean(body.content, tags=ALLOWED_TAGS,
                                                       url_schemes={"http", "https", "mailto"}), "updated_at": now_iso()}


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
    doc = {"_id": new_id(), **_fields(body), "created_by": str(user["_id"]),
           "created_by_name": user.get("name") or user.get("email"), "created_at": now_iso()}
    await db.lessons.insert_one(doc)
    return lesson_out(doc)


@router.put("/{lesson_id}")
async def update_lesson(lesson_id: str, body: LessonIn):
    r = await db.lessons.find_one_and_update({"_id": lesson_id}, {"$set": _fields(body)}, return_document=True)
    if not r:
        raise HTTPException(404, "Aula não encontrada")
    return lesson_out(r)


@router.delete("/{lesson_id}")
async def delete_lesson(lesson_id: str):
    if not (await db.lessons.delete_one({"_id": lesson_id})).deleted_count:
        raise HTTPException(404, "Aula não encontrada")
    return {"ok": True}
