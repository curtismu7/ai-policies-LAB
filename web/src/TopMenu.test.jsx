import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TopMenu from "./top-menu/TopMenu";

function setup() {
  const onTheme = vi.fn(); const onFont = vi.fn();
  render(<TopMenu
    mode={{ value: "mock", realAvailable: true, onChange: vi.fn() }}
    vertical={{ value: "airlines", options: ["airlines", "finance"], onChange: vi.fn() }}
    present={{ active: false, onToggle: vi.fn() }}
    help={{ onClick: vi.fn() }}
    shelfUrl="https://local.ping-devops.com:8443/"
    theme={{ value: "light", onChange: onTheme }}
    fontSize={{ value: "M", onChange: onFont }}
  ><nav aria-label="Lab sections"><a href="#evaluate">Evaluate</a></nav></TopMenu>);
  return { onTheme, onFont };
}

describe("final shell integration", () => {
  afterEach(() => vi.restoreAllMocks());
  it("keeps lab nav in the shell, exposes Present by name, and places Shelf before Help", async () => {
    const user = userEvent.setup(); setup();
    const sections = document.querySelectorAll('nav[aria-label="Lab sections"]');
    expect(sections).toHaveLength(1);
    expect(sections[0].closest(".shell-right")).not.toBeNull();
    const row = document.querySelector(".top-menu__row");
    expect([...row.querySelectorAll('[data-testid="shelf-link"], [data-testid="help-link"]')].map((n) => n.dataset.testid)).toEqual(["shelf-link", "help-link"]);
    await user.click(screen.getByRole("button", { name: "Present", exact: true }));
    expect(screen.getByTestId("presenter")).toHaveAttribute("aria-pressed", "false");
  });

  it("View groups theme and size, exposes the #913 stepper names, and returns focus on Escape", async () => {
    const user = userEvent.setup(); const { onTheme, onFont } = setup();
    const trigger = screen.getByTestId("view-menu");
    await user.click(trigger);
    const view = screen.getByRole("group", { name: "View: theme and text size" });
    await user.click(within(view).getByRole("button", { name: "Dark", exact: true }));
    await user.click(within(view).getByRole("button", { name: "A+, larger text" }));
    await user.click(within(view).getByRole("button", { name: "A−, smaller text" }));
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
    expect(within(sheet).getByRole("navigation", { name: "Lab sections" })).toBeInTheDocument();
    expect(within(sheet).getByRole("link", { name: "Evaluate" })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Dark", exact: true })).toBeInTheDocument();
    expect(within(sheet).getByRole("link", { name: "Shelf", exact: true })).toHaveAttribute("href", "https://local.ping-devops.com:8443/");
    await user.click(screen.getByRole("button", { name: "Menu", exact: true }));
    expect(screen.queryByTestId("menu-sheet")).toBeNull();
  });
});
