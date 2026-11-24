import { useEffect, useState } from "react";
import type { ComputerConfig, ComputerStatus } from "../../shared/types";

export function ComputerPane({ slug, locked }: { slug: string; locked: boolean }) {
  const [config, setConfig] = useState<ComputerConfig | null>(null);
  const [status, setStatus] = useState<ComputerStatus | null>(null);
  const [mode, setMode] = useState<"laptop" | "container">("laptop");
  const [image, setImage] = useState("");
  const [cpus, setCpus] = useState("2");
  const [memory, setMemory] = useState("2048");
  const [shared, setShared] = useState("");
  const [confirm, setConfirm] = useState("");
  const [notice, setNotice] = useState("");

  async function reload() {
    const [next, live] = await Promise.all([
      window.hermesDesk.computer(slug),
      window.hermesDesk.computerStatus(slug),
    ]);
    setConfig(next);
    setStatus(live);
    setMode(next.mode);
    setImage(next.image);
    setCpus(String(next.cpus));
    setMemory(String(next.memoryMb));
    setShared(next.sharedFolder);
    return next;
  }

  useEffect(() => {
    let cancel = false;
    void (async () => {
      try {
        const [next, live] = await Promise.all([
          window.hermesDesk.computer(slug),
          window.hermesDesk.computerStatus(slug),
        ]);
        if (cancel) return;
        setConfig(next);
        setStatus(live);
        setMode(next.mode);
        setImage(next.image);
        setCpus(String(next.cpus));
        setMemory(String(next.memoryMb));
        setShared(next.sharedFolder);
      } catch (error) {
        if (!cancel) setNotice(error instanceof Error ? error.message : "My Bot could not read this computer.");
      }
    })();
    return () => { cancel = true; };
  }, [slug]);

  function fail(error: unknown) {
    setNotice(error instanceof Error ? error.message : "My Bot could not change this computer.");
  }

  return (
    <div>
      <h3>Computer</h3>
      {locked && <div className="lock">The mail profile stays on this laptop. My Bot will not move it into a container.</div>}
      {config && config.backend !== "local" && config.backend !== "docker" && (
        <p className="meta">Hermes is using {config.backend}. Saving here switches this bot to this laptop or its own container.</p>
      )}
      <label className="field">
        <span>Where this bot runs</span>
        <select aria-label="Where this bot runs" disabled={locked} value={mode} onChange={(event) => setMode(event.target.value === "container" ? "container" : "laptop")}>
          <option value="laptop">This laptop</option>
          <option value="container">Own container</option>
        </select>
      </label>
      {mode === "container" && (
        <>
          <label className="field"><span>Image</span><input aria-label="Container image" disabled={locked} value={image} onChange={(event) => setImage(event.target.value)} /></label>
          <label className="field"><span>CPU</span><input aria-label="CPU" disabled={locked} value={cpus} onChange={(event) => setCpus(event.target.value)} /></label>
          <label className="field"><span>Memory (MB)</span><input aria-label="Memory" disabled={locked} value={memory} onChange={(event) => setMemory(event.target.value)} /></label>
          <label className="field">
            <span>Shared folder</span>
            <input aria-label="Shared folder" disabled={locked} value={shared} placeholder="None" onChange={(event) => setShared(event.target.value)} />
          </label>
          <button className="text-btn" disabled={locked} onClick={() => void window.hermesDesk.pickFolder().then((folder) => { if (folder) setShared(folder); })}>Choose folder</button>
          <p className="meta">Nothing from this laptop is mounted until you set a shared folder. The default is none. No ports are published. Files stay in the volume {config?.volume}.</p>
        </>
      )}
      <button className="text-btn primary" disabled={locked} onClick={() => {
        void window.hermesDesk.saveComputer(slug, {
          mode,
          image: image.trim(),
          cpus: Number(cpus),
          memoryMb: Number(memory),
          sharedFolder: shared.trim(),
        }).then(() => { setNotice(mode === "laptop" ? "This bot stays on this laptop." : "Saved. Start the container when you want it running."); return reload(); }).catch(fail);
      }}>Save</button>
      {mode === "container" && (
        <section className="card">
          {!status && <p className="meta">Checking Docker…</p>}
          {status && !status.installed && (
            <>
              <p>Docker is not installed on this laptop.</p>
              <button className="text-btn" onClick={() => void window.hermesDesk.openExternal(status.installUrl || "https://www.docker.com/products/docker-desktop/")}>Install Docker Desktop</button>
            </>
          )}
          {status?.installed && <p>{status.detail}</p>}
          {status?.installed && <p className="meta">{status.disk ? `Disk used ${status.disk}` : "Disk use shows after a container exists."}</p>}
          <div className="row-actions">
            <button className="text-btn primary" disabled={locked || !status?.installed} onClick={() => void window.hermesDesk.startComputer(slug).then(setStatus).catch(fail)}>Start</button>
            <button className="text-btn" disabled={locked || status?.state !== "running"} onClick={() => void window.hermesDesk.stopComputer(slug).then(setStatus).catch(fail)}>Stop</button>
            <button className="text-btn" disabled={locked || status?.state !== "running"} onClick={() => void window.hermesDesk.openComputerTerminal(slug).catch(fail)}>Open terminal</button>
          </div>
          <label className="field">
            <span>Reset computer</span>
            <input aria-label="Reset confirmation" disabled={locked} value={confirm} placeholder={slug} onChange={(event) => setConfirm(event.target.value)} />
          </label>
          <p className="meta">Type {slug} to remove the container and its volume. This does not run by itself.</p>
          <button className="text-btn danger" disabled={locked || confirm !== slug} onClick={() => {
            void window.hermesDesk.resetComputer(slug, confirm).then((next) => { setConfirm(""); setNotice("The container and its volume were removed."); setStatus(next); }).catch(fail);
          }}>Reset computer</button>
        </section>
      )}
      {notice && <div className="banner">{notice}</div>}
    </div>
  );
}
