import { useEffect, useState } from "react";

type RelationshipGroup = {
  dealId: string;
  businessName: string;
  people: { id: string; name: string; role: string; kind: string; email: string }[];
};

export function ElevationRelationships({ onOpenDeal }: { onOpenDeal: (id: string) => void }) {
  const [groups, setGroups] = useState<RelationshipGroup[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = window.hermesDesk.elevation?.relationships;
    if (!load) { setError("Relationships could not be loaded."); return; }
    void load().then((result) => {
      if (!result?.ok) { setError(result?.message ?? "Relationships could not be loaded."); return; }
      setGroups(result.data);
    });
  }, []);
  return (
    <section className="elevation-panel">
      <h2>Relationships</h2>
      <p>Each company links to the people already on that engagement. Open a company to edit ownership and guarantors. People who are not on the file are not drawn.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      {groups.map((group) => (
        <section key={group.dealId}>
          <h3>
            <button type="button" className="text-btn" onClick={() => onOpenDeal(group.dealId)}>{group.businessName}</button>
          </h3>
          {group.people.length === 0 ? <p>No people are on this file yet.</p> : (
            <ul>
              {group.people.map((person) => (
                <li key={person.id}>{person.name} · {person.kind || "person"} · {person.role}{person.email ? ` · ${person.email}` : ""}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </section>
  );
}
