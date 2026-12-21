import type { IpcMain } from "electron";
import type { ElevationService } from "./service";

type Wrap = (fn: (...args: unknown[]) => unknown) => (_event: unknown, ...args: unknown[]) => Promise<unknown>;

export function registerElevationIpc(ipcMain: IpcMain, wrap: Wrap, service: ElevationService): void {
  ipcMain.handle("elevation:auth-status", wrap(() => service.authStatus()));
  ipcMain.handle("elevation:sign-in", wrap((email, password) => service.signIn(String(email ?? ""), String(password ?? ""))));
  ipcMain.handle("elevation:sign-in-mfa", wrap((code, factorId) => service.verifyMfa(String(code ?? ""), factorId ? String(factorId) : undefined)));
  ipcMain.handle("elevation:sign-out", wrap(() => service.signOut()));
  ipcMain.handle("elevation:command-center", wrap(() => service.commandCenter()));
  ipcMain.handle("elevation:engagements", wrap((search) => service.listEngagements(String(search ?? ""))));
  ipcMain.handle("elevation:engagement", wrap((id) => service.getEngagement(String(id ?? ""))));
  ipcMain.handle("elevation:engagement-create", wrap((name) => service.createEngagement(String(name ?? ""))));
  ipcMain.handle("elevation:engagement-stage", wrap((id, stage) => service.setEngagementStage(String(id ?? ""), String(stage ?? ""))));
  ipcMain.handle("elevation:clients", wrap(() => service.listClients()));
  ipcMain.handle("elevation:pipeline", wrap(() => service.pipeline()));
  ipcMain.handle("elevation:inbox", wrap(() => service.inbox()));
  ipcMain.handle("elevation:approvals", wrap(() => service.approvals()));
  ipcMain.handle("elevation:uploads", wrap(() => service.recentUploads()));
  ipcMain.handle("elevation:open-folder", wrap((folder) => service.openLocalFolder(String(folder ?? ""))));
  ipcMain.handle("elevation:open-portal", wrap(() => service.openPortal()));
}