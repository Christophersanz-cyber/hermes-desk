# Your Imagination in the Docker computer

0.7.6 runs Your Imagination and ComfyUI in one Docker container so neither opens a console on the desktop. My Bot stays on the host. The side-rail page still loads `http://127.0.0.1:7860`.

## Where it runs

Settings, Imagination, "Run Your Imagination in" is `Docker computer` or `Windows`. Docker is the default. Start and Stop in Docker mode run `docker compose up -d` and `docker compose down` for `docker/imagination/docker-compose.yml`. The Windows choice still runs `start-windows.bat`.

The container is `mybot-imagination`. Only one ComfyUI runs. If port 8188 is already taken by something that is not that container, Start refuses.

Stop does nothing while the queue has a running or pending item. Force stop asks first, then uses the same shutdown.

## What is mounted

The image does not contain the app or ComfyUI.

- `C:\Project\your imagination` is read-only at `/opt/your-imagination`.
- `C:\Project\ComfyUI_windows_portable` is read-only at `/opt/comfy`. The models stay there.
- `C:\ProgramData\MyBot\imagination-staging` is read-write at `/hub`. ComfyUI writes input and output there.
- `C:\Project\Your Imagination Cast` is read-only at `/cast`.
- A Docker volume at `/var/lib/mybot` holds the installed Python packages and temp files.

J: is not visible inside Docker or WSL. The container never mounts it. My Bot copies finished files from the staging folder to `J:\My Drive\Comfyui Media Hub`, keeping the same subfolders. It checks the size and the SHA-256, and only then deletes the staged copy. If J: is offline, the files stay in staging and the next pass tries again. A failed check does not delete the staged file. The mover only deletes files inside the staging folder. Needed files from the hub's `input` folder are copied into `staging\input` when a job names them. That copy does not delete the hub original.

Ports are published only on the host loopback: `127.0.0.1:7860` and `127.0.0.1:8188`. Inside the container, ComfyUI and the Flask app listen on `0.0.0.0` so the published ports can reach them. The memory limit is 8 GB, leaving the rest of the 15.3 GB for Windows and My Bot. The compose file requests `gpus: all`.

SageAttention and Triton are optional. If either import fails, the entrypoint starts ComfyUI without that flag.

## Build the image on the laptop

Docker Desktop 29 with the NVIDIA runtime is already installed. From the My Bot repo:

```
cd docker\imagination
docker build -t mybot-imagination:local .
```

The first build downloads the CUDA image and the PyTorch CUDA 12.8 wheels. Then open My Bot, Settings, Imagination, choose Docker computer, and press Save. Start on the Your Imagination panel runs compose. The first start installs the mounted `requirements.txt` files into the data volume, so that start needs a network and can take a while. Later starts reuse that volume.

My Bot passes these compose variables. They are Docker Desktop paths, not Windows paths:

- `YI_APP` = `/c/Project/your imagination`
- `YI_COMFY` = `/c/Project/ComfyUI_windows_portable`
- `YI_STAGING` = `/c/ProgramData/MyBot/imagination-staging`
- `YI_CAST` = `/c/Project/Your Imagination Cast`
- `YI_APP_PORT` = `7860`
- `YI_COMFY_PORT` = `8188`

The Flask app is started as `python backend/server.py --host 0.0.0.0 --port 7860`. The cast folder is `YI_CAST` (`/cast` inside the container).
