import { useEffect, useState } from "react";
import type { TaskView } from "../../shared/api";

export function TasksPane() {
  const [tasks, setTasks] = useState<TaskView[]>([]);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancel = false;
    const load = () => {
      void window.hermesDesk.tasks().then((next) => {
        if (cancel) return;
        setTasks(next);
        const finished = next.find((task) => task.status === "done");
        if (finished) setNotice(`${finished.tool} finished.`);
      }).catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 2000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className="info-section">
      <h3 className="pane-label">Tasks</h3>
      {notice && <div className="banner">{notice}</div>}
      {!tasks.length && <p className="meta">No tasks yet. A long job shows up here while it runs.</p>}
      {tasks.map((task) => (
        <section key={task.id} className="task-card">
          <strong>{task.tool}</strong>
          <p>{task.title}</p>
          <p className="meta">{task.status}</p>
          {task.logs.map((line, index) => <p key={`${task.id}-${index}`}>{line}</p>)}
          {task.status === "running" && (
            <button className="text-btn danger" onClick={() => void window.hermesDesk.cancelTask(task.id).then(setTasks)}>Cancel</button>
          )}
        </section>
      ))}
    </div>
  );
}
