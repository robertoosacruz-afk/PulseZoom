FROM python:3.11-slim-bookworm

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl libmagic1 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app/backend
COPY backend/requirements.txt .
RUN pip install --no-cache-dir --prefer-binary --retries 5 --timeout 60 -r requirements.txt
# neonize saves its WhatsApp library and then crashes when Python exits (exit 139, harmless):
# ignore that exit code and check the library file really is there instead
RUN (python -c "from neonize.download import download; download()" || true) \
 && ls "$(python -c 'import site; print(site.getsitepackages()[0])')"/neonize/neonize-linux-*.so

COPY backend/ .
ENV PYTHONUNBUFFERED=1
EXPOSE 8001
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8001", "--proxy-headers", "--forwarded-allow-ips", "*"]
