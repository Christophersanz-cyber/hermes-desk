import { describe, expect, it } from "vitest";
import { isParameterError, promptSubmitParams, readableHermesError, rpcFailure, sessionCreateParams } from "../src/shared/hermes-request";

describe("Hermes request payload", () => {
  it("sends the canonical session and prompt shape", () => {
    const created = sessionCreateParams("front-desk", "req-1");
    expect(created).toEqual({
      source: "gui",
      request_id: "req-1",
      profile: "front-desk",
    });
    expect(created).not.toHaveProperty("input_id");
    expect(Object.values(created).every((value) => value !== "")).toBe(true);

    const submitted = promptSubmitParams("sess-1", "what can you do for me?", "sub-1");
    expect(submitted).toEqual({
      session_id: "sess-1",
      text: "what can you do for me?",
      submission_id: "sub-1",
    });
    expect(Object.keys(submitted).sort()).toEqual(["session_id", "submission_id", "text"]);
  });

  it("adds the ChatGPT provider only for the fallback attempt", () => {
    expect(sessionCreateParams("front-desk", "req-2", "openai-codex")).toEqual({
      source: "gui",
      request_id: "req-2",
      profile: "front-desk",
      provider: "openai-codex",
    });
    expect(sessionCreateParams("front-desk", "req-3", "not-a-provider")).not.toHaveProperty("provider");
  });

  it("turns a bare invalid_params code into a readable error", () => {
    const failure = rpcFailure({ code: -32602, message: "invalid_params", data: { message: "Nous rejected model." } });
    expect(failure.parameter).toBe(true);
    expect(failure.message).toBe("The model rejected a parameter in the request. Nous rejected model.");
    expect(failure.message).not.toBe("invalid_params");
    expect(isParameterError("invalid_params")).toBe(true);
    expect(readableHermesError("invalid_params")).toMatch(/rejected a parameter/);
  });
});
