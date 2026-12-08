import React from "react";
import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ShellBar from "./top-menu/ShellBar";

function setup() {
  cleanup();
  const onTheme = vi.fn(); const onFont = vi.fn();
  render(<ShellBar
    brand={{ mark: "AIP", name: "AI Policies LAB" }}
    nav={{ items: [{ id: "evaluate", label: "Evaluate" }], current: "evaluate", onSelect: vi.fn() }}
    mode={{ value: "mock", realAvailable: true, onChange: vi.fn() }}
    vertical={{ value: "airlines", options: ["airlines", "finance"], onChange: vi.fn() }}
    present={{ active: false, onToggle: vi.fn() }}
    help={{ onClick: vi.fn() }}
    shelfUrl="https://local.ping-devops.com:8443/"
    theme={{ value: "light", onChange: onTheme }}
    fontSize={{ value: "M", onChange: onFont }}
  />);
  return { onTheme, onFont };
}

describe("final shell integration", () => {
  afterEach(() => vi.restoreAllMocks());
  it("keeps lab nav in the shell, exposes Present by name, and places Help before View and Shelf", async () => {
    const user = userEvent.setup(); setup();
    const sections = document.querySelectorAll('nav[aria-label="Lab sections"]');
    expect(sections).toHaveLength(1);
    expect(sections[0].closest(".shell-bar__in")).not.toBeNull();
    const row = document.querySelector(".top-menu__row");
    expect([...row.querySelectorAll('[data-testid="shelf-link"], [data-testid="help-menu"], [data-testid="view-menu"]')].map((n) => n.dataset.testid)).toEqual(["help-menu", "view-menu", "shelf-link"]);
    await user.click(screen.getByRole("button", { name: "Present", exact: true }));
    expect(screen.getByTestId("presenter")).toHaveAttribute("aria-pressed", "false");
  });

  it("View groups theme and size with the canonical button names and returns focus on Escape", async () => {
    const user = userEvent.setup(); const { onTheme, onFont } = setup();
    const trigger = screen.getByTestId("view-menu");
    await user.click(trigger);
    const view = screen.getByRole("group", { name: "View: theme and text size" });
    await user.click(within(view).getByRole("button", { name: "Dark", exact: true }));
    await user.click(within(view).getByRole("button", { name: "Large", exact: true }));
    await user.click(within(view).getByRole("button", { name: "Small", exact: true }));
    expect(onTheme).toHaveBeenCalledWith("dark");
    expect(onFont.mock.calls).toEqual([["L"], ["S"]]);
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("view-pop")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("phone sheet reuses the lab navigation and View controls, and Menu closes it", async () => {
    const user = userEvent.setup(); setup();
    await user.click(screen.getByRole("button", { name: "Menu", exact: true }));
    const sheet = screen.getByRole("navigation", { name: "Menu", exact: true });
    expect(within(sheet).getByRole("link", { name: "Evaluate" })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Dark", exact: true })).toBeInTheDocument();
    expect(within(sheet).getByRole("link", { name: "Shelf", exact: true })).toHaveAttribute("href", "https://local.ping-devops.com:8443/");
    await user.click(screen.getByRole("button", { name: "Menu", exact: true }));
    expect(screen.queryByTestId("menu-sheet")).toBeNull();
  });
});
