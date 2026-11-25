#!/bin/bash
# Linux entrypoint for Your Imagination. The app and ComfyUI are bind mounts.
# SageAttention and Triton are optional: a failed import drops that flag.
set -u

HUB="${YI_HUB:-/hub}"
APP="${YI_APP_DIR:-/opt/your-imagination}"
COMFY="${YI_COMFY_DIR:-/opt/comfy}"
DATA="${YI_DATA:-/var/lib/mybot}"
APP_PORT="${YI_APP_PORT:-7860}"
COMFY_PORT="${YI_COMFY_PORT:-8188}"

mkdir -p "$HUB/input" "$HUB/output" "$DATA/tmp"

if [ ! -f "$DATA/.deps-ready" ]; then
  if [ -f "$COMFY/ComfyUI/requirements.txt" ]; then
    pip install -r "$COMFY/ComfyUI/requirements.txt" || echo "ComfyUI requirements could not be installed."
  fi
  if [ -f "$APP/requirements.txt" ]; then
    pip install -r "$APP/requirements.txt" || echo "App requirements could not be installed."
  fi
  pip install --no-cache-dir torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128 || echo "CUDA torch could not be restored."
  touch "$DATA/.deps-ready" || true
fi

SAGE_ARGS=()
if python -c "import sageattention" >/dev/null 2>&1; then
  SAGE_ARGS=(--use-sage-attention)
else
  echo "SageAttention is not installed. ComfyUI will start without it."
fi

FAST_ARGS=()
if python -c "import triton" >/dev/null 2>&1; then
  FAST_ARGS=(--fast fp16_accumulation)
else
  echo "Triton is not installed. ComfyUI will start without the fast flag."
fi

cd "$COMFY"
python ComfyUI/main.py \
  --listen 0.0.0.0 \
  --port "$COMFY_PORT" \
  --lowvram \
  --preview-method auto \
  --disable-auto-launch \
  --input-directory "$HUB/input" \
  --output-directory "$HUB/output" \
  --temp-directory "$DATA/tmp" \
  "${FAST_ARGS[@]}" \
  "${SAGE_ARGS[@]}" &
COMFY_PID=$!

cd "$APP"
export HOST=0.0.0.0
export FLASK_RUN_HOST=0.0.0.0
export YI_HOST=0.0.0.0
export YI_CAST="${YI_CAST_DIR:-/cast}"
python backend/server.py --host 0.0.0.0 --port "$APP_PORT" &
APP_PID=$!

term() {
  kill "$APP_PID" "$COMFY_PID" 2>/dev/null || true
  wait "$APP_PID" "$COMFY_PID" 2>/dev/null || true
  exit 0
}
trap term TERM INT
wait -n "$APP_PID" "$COMFY_PID"
term
