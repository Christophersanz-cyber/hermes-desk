# Your Imagination in the bot computer

Phase 1 runs Your Imagination and ComfyUI on the Windows host. 0.7.4 starts image and film work with POST /api/jobs and polls that job id. This note is the Phase 2 design. Do not build the container until that host path is verified.

## Goal

Run ComfyUI and the Your Imagination Flask app inside the per-bot Docker computer on Christopher's laptop. Nothing from that stack opens a window on the desktop. The media hub stays the files he already uses.

## Machine

- Docker Desktop on WSL2.
- NVIDIA GPU passthrough for the RTX 5050 (8GB). One container gets the GPU.
- About 16GB RAM. The container limit should leave room for Windows and My Bot.
- Media hub mount: `J:\My Drive\Comfyui Media Hub` to the same input and output folders ComfyUI uses today.
- Your Imagination listens on `127.0.0.1:7860` inside the container and is published only to the host loopback.
- ComfyUI listens on `127.0.0.1:8188` inside the container and is published only to the host loopback.

## One ComfyUI

The laptop has 8GB of VRAM. Two ComfyUI processes will not fit.

Before a start, My Bot checks both places:

- Host port `8188` is already accepting connections.
- A container started by My Bot is already running ComfyUI.

If either one is up, My Bot refuses to start the other and says which one is running. Stop does not kill a ComfyUI My Bot did not start, and it does not stop either one while `/api/queue` or `/api/progress` shows a running or pending job.

The host launcher from 0.7.3 and this container launcher share that check. Turning the container on while the portable ComfyUI is already listening is a refused start, not a second process.

## What stays outside the container

My Bot itself stays on the host. The side-rail web view still loads `http://127.0.0.1:7860`. The imagine tool still talks to that loopback address. Prompts, references, and image bytes stay on the computer. The model still receives job id, status, and file name only.

## What this phase does not include

No Dockerfile, compose file, or image build is part of 0.7.4. The computer settings already describe a Docker backend for a bot. This container is the next use of that backend, after the host integration is verified.
