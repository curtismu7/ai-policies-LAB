// Pin the one-screen wiring separately from the full run behaviour in consoleRun.test.jsx.
// Do not render App's fetch/state machinery here: this checks the one shared slot, not a mock engine.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = readFileSync(`${process.cwd()}/src/App.jsx`, "utf8");

describe("temporary Details wiring", () => {
  it("one shared Agent + Evidence conversation sits inside the existing Details composition", () => {
    expect(app).toContain("<ConsoleRun story={story}");
    expect(app).toContain("{({ agent, layoutProps }) => <AgentRunLayout {...layoutProps}");
    expect(app).not.toContain("import ConsumerViews");
    expect(app).not.toContain("import ConsumerRun");
  });
});
