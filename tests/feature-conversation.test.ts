import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";

let dir = "";
let store: Store;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-conversation-features-"));
  store = new Store(dir);
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("features de uma conversa", () => {
  test("uma conversa pode originar várias features draft", () => {
    const conversation = store.createConversation(1, "Brainstorm com duas features");
    const first = store.createDraftFeature({ title: "Primeira feature" });
    const second = store.createDraftFeature({ title: "Segunda feature" });

    store.linkFeatureToConversation(conversation.id, first.id);
    store.linkFeatureToConversation(conversation.id, second.id);
    store.linkFeatureToConversation(conversation.id, first.id);

    const linked = store.listFeaturesForConversation(conversation.id);
    expect(linked).toHaveLength(2);
    expect(linked[0]?.title).toBe("Primeira feature");
    expect(linked[1]?.title).toBe("Segunda feature");
    expect(linked.every((feature) => feature.status === "draft")).toBe(true);
  });
});
