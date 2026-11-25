FROM nvidia/cuda:12.8.1-runtime-ubuntu24.04

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      python3 \
      python3-pip \
      python3-venv \
      python3-dev \
      git \
      ca-certificates \
      build-essential \
    && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:${PATH}"

# CUDA 12.8 wheels for the RTX 5050. The Flask app and ComfyUI are mounted at runtime.
RUN pip install --no-cache-dir torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128 \
    && pip install --no-cache-dir gguf requests

COPY entrypoint.sh /entrypoint.sh
COPY sitecustomize.py /opt/mybot/sitecustomize.py
RUN sed -i 's/\r$//' /entrypoint.sh /opt/mybot/sitecustomize.py && chmod 755 /entrypoint.sh

EXPOSE 7860 8188
ENTRYPOINT ["/entrypoint.sh"]
