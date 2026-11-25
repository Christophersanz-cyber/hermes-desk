#!/bin/bash
# Linux entrypoint for Your Imagination. The app and ComfyUI are bind mounts.
# ComfyUI uses the Windows launcher flags plus the two memory flags that keep
# the MiniMax H3 text encoder from running out of memory on a 15 GB host.
set -u

HUB="${YI_MEDIA_HUB:-${YI_HUB:-/hub}}"
APP="${YI_APP_DIR:-/opt/your-imagination}"
COMFY="${YI_COMFY_DIR:-/opt/comfy}"
DATA="${YI_DATA_DIR:-${YI_DATA:-/var/lib/mybot}}"
MODELS="${COMFY_MODELS:-$COMFY/ComfyUI/models}"
APP_PORT="${YI_APP_PORT:-7860}"
COMFY_PORT="${YI_COMFY_PORT:-8188}"
export YI_MEDIA_HUB="$HUB"
export YI_DATA_DIR="$DATA"
export COMFY_MODELS="$MODELS"
export YI_HOST="${YI_HOST:-0.0.0.0}"
export PYTHONPATH="/opt/mybot${PYTHONPATH:+:$PYTHONPATH}"

mkdir -p "$HUB/input" "$HUB/output" "$DATA/tmp"

VENV="$DATA/venv"
if [ ! -x "$VENV/bin/python" ]; then
  python3 -m venv --system-site-packages "$VENV" || echo "The data volume could not hold a Python environment."
fi
if [ -x "$VENV/bin/python" ]; then
  export PATH="$VENV/bin:$PATH"
fi

missing=0
python -c "import requests" >/dev/null 2>&1 || missing=1
python -c "import gguf" >/dev/null 2>&1 || missing=1
if [ "$missing" -eq 1 ]; then
  if [ -f "$COMFY/ComfyUI/requirements.txt" ]; then
    pip install -r "$COMFY/ComfyUI/requirements.txt" || echo "ComfyUI requirements could not be installed."
  fi
  if [ -f "$APP/requirements.txt" ]; then
    pip install -r "$APP/requirements.txt" || echo "App requirements could not be installed."
  fi
  pip install --no-cache-dir gguf || echo "gguf could not be installed."
  pip install --no-cache-dir torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128 || echo "CUDA torch could not be restored."
fi

DEFAULT_EXTRA="--lowvram --fast fp16_accumulation --preview-method auto --disable-auto-launch --disable-pinned-memory --disable-dynamic-vram"
read -r -a EXTRA <<< "${YI_COMFY_EXTRA_ARGS:-$DEFAULT_EXTRA}"
CLEAN=()
for arg in "${EXTRA[@]}"; do
  case "$arg" in
    --use-sage-attention|--windows-standalone-build) ;;
    *) CLEAN+=("$arg") ;;
  esac
done

cd "$COMFY"
python ComfyUI/main.py \
  --listen 0.0.0.0 \
  --port "$COMFY_PORT" \
  --input-directory "$HUB/input" \
  --output-directory "$HUB/output" \
  --temp-directory "$DATA/tmp" \
  "${CLEAN[@]}" &
COMFY_PID=$!

cd "$APP"
export HOST="$YI_HOST"
export FLASK_RUN_HOST="$YI_HOST"
python backend/server.py --host "$YI_HOST" --port "$APP_PORT" &
APP_PID=$!

term() {
  kill "$APP_PID" "$COMFY_PID" 2>/dev/null || true
  wait "$APP_PID" "$COMFY_PID" 2>/dev/null || true
  exit 0
}
trap term TERM INT
wait -n "$APP_PID" "$COMFY_PID"
term
