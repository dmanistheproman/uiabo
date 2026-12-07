# syntax=docker/dockerfile:1
FROM python:3.14-slim-bookworm@sha256:3fe1a0b6c2d6b2ebb572906cdabeca75aeb558c0c17db5ffefbcf8094871c32b

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8080 \
    HF_HOME=/tmp/huggingface \
    TORCH_HOME=/tmp/torch \
    OMP_NUM_THREADS=2 \
    MKL_NUM_THREADS=2

WORKDIR /srv/uiabo/backend
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 uiabo \
    && useradd --uid 10001 --gid uiabo --create-home uiabo

# Use CPU wheels explicitly; ordinary PyPI torch can pull large CUDA libraries.
RUN pip install --index-url https://download.pytorch.org/whl/cpu \
    torch==2.15.0+cpu torchvision==0.29.2+cpu
COPY requirements-container.txt ./requirements-container.txt
RUN pip install -r requirements-container.txt && pip check

# Bake the exact detector checkpoint into the image, before copying changing app code.
COPY app/deepfakeAI_analysis/model_assets.py /tmp/model_assets.py
RUN python /tmp/model_assets.py /srv/uiabo/backend/app/deepfakeAI_analysis/models/convnext-ai-images-detector \
    && rm /tmp/model_assets.py
COPY app/ ./app/
COPY docker/ ./docker/

USER uiabo
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=180s --retries=3 \
    CMD ["python", "docker/healthcheck.py"]
ENTRYPOINT ["python", "docker/start.py"]
