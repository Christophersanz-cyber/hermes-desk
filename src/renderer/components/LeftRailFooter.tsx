import { useEffect, useState } from "react";
import type { AccountProfile } from "../../shared/profile";
import { settingsConnectorsHash, settingsUpdatesHash } from "../../shared/settings-route";
import { canInstall, updateRailTitle, updateRailVisible, type UpdateView } from "../../shared/updates";
import { GridIcon, HaloUpdateIcon } from "../icons";
import { AvatarFace } from "./AvatarFace";

export function openConnectedAppsSettings(): void {
  window.location.hash = settingsConnectorsHash();
}

export function handleRailUpdateClick(view: UpdateView): void {
  if (view.phase === "ready" && canInstall(view)) {
    void window.hermesDesk.installUpdate();
    return;
  }
  window.location.hash = settingsUpdatesHash();
  if (view.phase === "available") void window.hermesDesk.checkUpdates();
}

export function useRailUpdateView(): UpdateView | null {
  const [live, setLive] = useState<UpdateView | null>(null);
  const [override, setOverride] = useState<UpdateView | null>(null);

  useEffect(() => {
    const api = window.hermesDesk;
    if (typeof api.updateState !== "function") return undefined;
    void api.updateState().then(setLive);
    if (typeof api.onUpdate !== "function") return undefined;
    return api.onUpdate(setLive);
  }, []);

  useEffect(() => {
    (window as Window & { __hermesUpdateRail?: (view: UpdateView | null) => void }).__hermesUpdateRail = (view) => {
      setOverride(view);
    };
    return () => {
      delete (window as Window & { __hermesUpdateRail?: (view: UpdateView | null) => void }).__hermesUpdateRail;
    };
  }, []);

  return override ?? live;
}

export function LeftRailFooter({
  account,
  accountName,
  accountOpen,
  onToggleAccount,
  onCloseAccount,
  onOpenShortcuts,
}: {
  account: AccountProfile;
  accountName: string;
  accountOpen: boolean;
  onToggleAccount: () => void;
  onCloseAccount: () => void;
  onOpenShortcuts: () => void;
}) {
  const update = useRailUpdateView();
  const showUpdate = update != null && updateRailVisible(update.phase);

  return (
    <div className="account-wrap">
      {accountOpen && (
        <>
          <button type="button" className="menu-dismiss" aria-label="Close account menu" onMouseDown={(event) => { event.preventDefault(); onCloseAccount(); }} />
          <div className="menu" role="menu">
            <button type="button" onClick={() => { onCloseAccount(); void window.hermesDesk.openSettings(); }}>Settings</button>
            <button type="button" onClick={() => { onCloseAccount(); onOpenShortcuts(); }}>Keyboard shortcuts</button>
          </div>
        </>
      )}
      <div className="account-bar">
        <button className="account" type="button" aria-label="Account" aria-expanded={accountOpen} onClick={onToggleAccount}>
          <AvatarFace value={account.avatar} name={account.displayName || accountName} />
          <span className="account-copy"><strong>{account.displayName || accountName}</strong></span>
        </button>
        {showUpdate && update && (
          <button
            className={`icon-btn rail-update-btn${update.phase === "ready" || update.phase === "downloading" ? " rail-update-btn--glow" : ""}`}
            type="button"
            aria-label={updateRailTitle(update)}
            title={updateRailTitle(update)}
            onClick={() => handleRailUpdateClick(update)}
          >
            <HaloUpdateIcon pulse={update.phase === "ready" || update.phase === "downloading"} />
            <span className="rail-update-badge" aria-hidden="true" />
          </button>
        )}
        <button
          className="icon-btn rail-connectors-btn"
          type="button"
          aria-label="Connected Apps"
          title="Connected Apps"
          onClick={() => openConnectedAppsSettings()}
        >
          <GridIcon />
        </button>
      </div>
    </div>
  );
}