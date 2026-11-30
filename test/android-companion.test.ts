import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("android companion policy", () => {
  it("does not allow cleartext to every host", () => {
    const manifest = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");
    const xml = readFileSync("android/app/src/main/res/xml/network_security_config.xml", "utf8");
    const policy = readFileSync("android/app/src/main/java/app/mybot/android/data/Cleartext.kt", "utf8");
    expect(manifest).toContain('android:networkSecurityConfig="@xml/network_security_config"');
    expect(manifest).not.toContain('android:usesCleartextTraffic="true"');
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    expect(xml).toContain('cleartextTrafficPermitted="false"');
    expect(xml).not.toMatch(/<base-config[^>]*cleartextTrafficPermitted="true"/);
    expect(xml).toContain("localhost");
    expect(xml).toContain("127.0.0.1");
    expect(xml).toContain("ts.net");
    expect(policy).toContain("100.64.0.0/10");
    expect(policy).toContain("mybot.localhost");
    expect(policy).toContain("fun isCgnat");
  });

  it("keeps the streaming, retry, approval, and keystore fixes wired", () => {
    const viewModel = readFileSync("android/app/src/main/java/app/mybot/android/DeskViewModel.kt", "utf8");
    const store = readFileSync("android/app/src/main/java/app/mybot/android/data/SecureStore.kt", "utf8");
    const screens = readFileSync("android/app/src/main/java/app/mybot/android/ui/Screens.kt", "utf8");
    const client = readFileSync("android/app/src/main/java/app/mybot/android/data/CompanionClient.kt", "utf8");
    expect(viewModel).not.toContain("buffer.append");
    expect(viewModel).toContain("reduceStream");
    expect(viewModel).toContain("queueAfterSendFailure");
    expect(viewModel).toContain("applyFlushedMessages");
    expect(viewModel).toContain("client.stop");
    expect(viewModel).toContain("client.approval");
    expect(store).toContain("openOrRecover");
    expect(store).toContain("deleteSharedPreferences");
    expect(screens).toContain('Text("Once"');
    expect(screens).toContain('Text("Deny"');
    expect(screens).toContain("question-card");
    expect(screens).toContain("draft-card");
    expect(screens).toContain("page-card");
    expect(screens).toContain("page-view");
    expect(screens).toContain("fillMaxSize()");
    expect(client).toContain("pickQuestion");
    expect(client).toContain("/api/clarify");
    expect(client).toContain("/api/outgoing");
    expect(screens).toContain('contentDescription = "Stop"');
    expect(client).toContain("prepareRequestUrl");
    expect(client).toContain("TailnetDns");
  });
});
