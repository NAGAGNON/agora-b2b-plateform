# ULTIMATE QUANT AI - one image, two roles (bot / supervision API). No secret is ever baked into the image.
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN useradd --create-home --uid 10001 uqai && mkdir /data && chown uqai /data

WORKDIR /build
COPY pyproject.toml ./
COPY src ./src
RUN pip install . && rm -rf /build

USER uqai
WORKDIR /data
# relative paths in the configuration (data_dir = "var", calendar = "config/events.json") resolve inside the /data volume
ENV UQAI_CONFIG=/data/config/uqai.toml
VOLUME /data
ENTRYPOINT ["uqai"]
CMD ["--help"]
