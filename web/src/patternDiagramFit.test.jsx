import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import PatternDiagram from "./components/PatternDiagram.jsx";

const fits = vi.hoisted(() => []);
vi.mock("@xyflow/react", () => ({
  BaseEdge: () => null, ViewportPortal: ({ children }) => children, useReactFlow: () => ({ fitView: vi.fn() }), useStore: () => [], getBezierPath: () => ["", 0, 0],
  Background: () => null, BackgroundVariant: { Dots: "dots" }, Controls: () => null,
  Handle: () => null, MarkerType: { ArrowClosed: "arrow" }, Position: { Top: "top", Bottom: "bottom", Left: "left", Right: "right" },
  ReactFlow: ({ children, fitViewOptions, minZoom }) => <div data-testid="pattern-flow" data-padding={fitViewOptions.padding} data-min-zoom={minZoom}>{children}</div>,
  ReactFlowProvider: ({ children }) => children,
}));
vi.mock("../src/hooks/useFitOnResize.js", () => ({ REFIT_EVENT: "diagram:refit", useFitOnResize: (_, fit) => { fits.push(fit); } }));

const original = window.matchMedia;
const listeners = new Set(); let small = false;
const media = { get matches() { return small; }, addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) };
afterEach(() => { cleanup(); window.matchMedia = original; listeners.clear(); fits.length = 0; });

describe("the lab diagram's phone fit", () => {
  it("responds to its media query, refits, and lowers the zoom floor after a desktop resize", () => {
    small = false;
    window.matchMedia = (query) => query === "(max-width: 600px)" ? media : original?.(query);
    render(<PatternDiagram pattern={{ title: "A pattern", intro: "", nodes: [{ id: "a", label: "Agent", kind: "you", x: 0, y: 0 }], steps: [] }} />);
    expect(screen.getByTestId("pattern-flow")).toHaveAttribute("data-padding", "0.22");
    expect(screen.getByTestId("pattern-flow")).toHaveAttribute("data-min-zoom", "0.3");
    act(() => { small = true; for (const change of listeners) change(); });
    expect(screen.getByTestId("pattern-flow")).toHaveAttribute("data-min-zoom", "0.05");
    expect(fits.at(-1)).toEqual({ padding: 0.22, minZoom: 0.05 });
  });
});
