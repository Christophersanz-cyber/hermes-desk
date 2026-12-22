# Your Imagination in the Docker computer

0.7.6 runs Your Imagination and ComfyUI in one Docker container so neither opens a console on the desktop. Elevate OS stays on the host. The side-rail page still loads `http://127.0.0.1:7860`.

## Where it runs

Settings, Imagination, "Run Your Imagination in" is `Docker computer` or `Windows`. Docker is the default. Start and Stop in Docker mode run `docker compose up -d` and `docker compose down` for `docker/imagination/docker-compose.yml`. The Windows choice still runs `start-windows.bat`.

The container is `mybot-imagination`. Only one ComfyUI runs. If port 8188 is already taken by something that is not that container, Start refuses.

Stop does nothing while the queue has a running or pending item. Force stop asks first, then uses the same shutdown.

## What is mounted

The image does not contain the app or ComfyUI.

- `C:\Project\your imagination` is read-only at `/opt/your-imagination`.
- `C:\Project\ComfyUI_windows_portable` is read-only at `/opt/comfy`. The models stay on that read-only mount. `ComfyUI\custom_nodes` and `ComfyUI\user` are mounted again as read-write so custom nodes can write.
- `C:\ProgramData\MyBot\imagination-staging` is read-write at `/hub`. ComfyUI writes input and output there.
- `C:\Project\Your Imagination Cast` is read-only at `/cast`.
- A Docker volume at `/var/lib/mybot` holds the installed Python packages and temp files.

J: is not visible inside Docker or WSL. The container never mounts it. Elevate OS copies each finished file from `C:\ProgramData\MyBot\imagination-staging\output\<same subpath>` to `J:\My Drive\Comfyui Media Hub\output\<same subpath>`. It checks the size and the SHA-256, and only then deletes the staged copy. If J: is offline, the file stays in staging and the next pass tries again. A failed check does not delete the staged file. The mover only deletes files inside the staging output folder. It scans that folder when Elevate OS opens, watches it while Elevate OS is open, and checks again every few seconds, so a container started outside Elevate OS is still copied. Needed files from the hub's `input` folder are copied into `staging\input` when a job names them. That copy does not delete the hub original.

Ports are published only on the host loopback: `127.0.0.1:7860` and `127.0.0.1:8188`. Inside the container, ComfyUI and the Flask app listen on `0.0.0.0` so the published ports can reach them. Compose does not set a memory limit. Settings, Imagination, can set one, and it stays empty unless you type a value such as `16g`. The compose file requests `gpus: all`.

0.7.7 also checks `%UserProfile%\.wslconfig`. If memory plus swap is under about 24 GB, or either value is missing, Imagination settings shows a warning and a Fix button. Fix writes `memory=16GB` and `swap=16GB` in `[wsl2]`, keeps the other lines, and saves a backup beside the file. WSL restarts when it is idle. 16 GB of memory cannot usefully exceed the laptop's physical RAM; the swap covers the rest of the 32 GB total.

0.7.9 starts the staging mover after settings exist. If settings are not ready yet, the mover logs the error under `%APPDATA%\My Bot\logs` and tries again. A finished file is copied to the media hub, the SHA-256 is checked, and only then is the staged copy deleted.

A job that names `steps=8` and `512x512` sends those values to Your Imagination as `steps`, `width`, and `height`, and again inside `options`. The container then writes those values onto the MiniMax H3 graph. A still requested at 8 steps stays at 8 steps, and 512 by 512 stays 512 by 512. The mounted app otherwise raises a still under 12 steps to 20.

0.7.8 starts ComfyUI with `--listen 0.0.0.0 --port 8188` and `YI_COMFY_EXTRA_ARGS`. The default is `--lowvram --fast fp16_accumulation --preview-method auto --disable-auto-launch --disable-pinned-memory --disable-dynamic-vram`. Those last two flags keep the MiniMax H3 text encoder (about 14.6 GB) from running out of memory on a 15 GB host. The container does not pass `--windows-standalone-build` or `--use-sage-attention`.

## Build the image on the laptop

Docker Desktop 29 with the NVIDIA runtime is already installed. From the Elevate OS repo:

```
cd docker\imagination
docker build -t mybot-imagination:local .
```

The first build downloads the CUDA image and the PyTorch CUDA 12.8 wheels, plus `gguf` and `requests`. The image also strips a Windows line ending from `entrypoint.sh` before it runs. Then open Elevate OS, Settings, Imagination, choose Docker computer, and press Save. Start on the Your Imagination panel runs compose. Python packages for the mounted apps go into a virtual environment on the data volume. That install runs only when `requests` or `gguf` cannot be imported, so a new container does not skip the install just because an old marker file is still on the volume.

Elevate OS passes these compose variables. They are Docker Desktop paths, not Windows paths:

- `YI_APP` = `/c/Project/your imagination`
- `YI_COMFY` = `/c/Project/ComfyUI_windows_portable`
- `YI_COMFY_NODES` = `/c/Project/ComfyUI_windows_portable/ComfyUI/custom_nodes`
- `YI_COMFY_USER` = `/c/Project/ComfyUI_windows_portable/ComfyUI/user`
- `YI_STAGING` = `/c/ProgramData/MyBot/imagination-staging`
- `YI_CAST` = `/c/Project/Your Imagination Cast`
- `YI_APP_PORT` = `7860`
- `YI_COMFY_PORT` = `8188`
- `YI_COMFY_EXTRA_ARGS` = `--lowvram --fast fp16_accumulation --preview-method auto --disable-auto-launch --disable-pinned-memory --disable-dynamic-vram`

Inside the container the names are `YI_MEDIA_HUB=/hub`, `YI_DATA_DIR=/var/lib/mybot`, `COMFY_MODELS=/opt/comfy/ComfyUI/models`, and `YI_HOST=0.0.0.0`. The Flask app is started as `python backend/server.py --host 0.0.0.0 --port 7860`. The cast folder is `YI_CAST` (`/cast` inside the container).
