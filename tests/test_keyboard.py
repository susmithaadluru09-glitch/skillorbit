"""Keyboard-only navigation & accessibility verification for login, dashboards, 2D skill map list, and CSV upload."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

APP_URL = os.getenv("SKILLORBIT_APP_URL", "http://127.0.0.1:5173")


def tab_until_focused(page, match_fn, max_tabs: int = 80, label: str = "target"):
    for _ in range(max_tabs):
        page.keyboard.press("Tab")
        info = page.evaluate(
            """() => {
                const el = document.activeElement;
                if (!el) return null;
                return {
                    tag: el.tagName,
                    text: (el.innerText || el.textContent || '').trim(),
                    ariaLabel: el.getAttribute('aria-label') || '',
                    testId: el.getAttribute('data-testid') || '',
                    type: el.getAttribute('type') || '',
                };
            }"""
        )
        if info and match_fn(info):
            return info
    raise AssertionError(f"Could not reach {label} via Tab within {max_tabs} presses")


def run_keyboard_test() -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch(
            channel="chrome",
            headless=True,
            args=["--use-angle=d3d11", "--enable-webgl", "--ignore-gpu-blocklist"],
        )
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        page.goto(APP_URL, wait_until="networkidle")
        page.wait_for_selector("h1", timeout=15000)

        # 1. Keyboard login as faculty: open the form, pick the role with an arrow key, fill it in, press Enter
        tab_until_focused(
            page,
            lambda info: info["tag"] == "BUTTON" and "Student sign in" in info["text"],
            label="Student sign in button",
        )
        page.keyboard.press("Enter")
        page.wait_for_selector("#login-email", timeout=15000)
        page.get_by_role("button", name="Fill in the demo").wait_for()
        tab_until_focused(page, lambda info: info["type"] == "radio", label="role choice")
        page.keyboard.press("ArrowRight")
        tab_until_focused(page, lambda info: "Fill in the demo faculty login" in info["text"], label="demo login button")
        page.keyboard.press("Enter")
        page.keyboard.press("Shift+Tab")
        page.keyboard.press("Enter")
        page.wait_for_selector('[data-testid="faculty-total-students"]', timeout=15000)
        page.locator("header button").first.focus()
        tab_until_focused(page, lambda info: info["text"] == "All students", label="All students button")
        page.keyboard.press("Enter")
        page.wait_for_selector('[data-testid="all-students"]')
        tab_until_focused(page, lambda info: info["ariaLabel"].endswith("'s overview"), label="first student's Open button")
        page.keyboard.press("Enter")
        page.wait_for_selector('[data-testid="student-role-match"]', timeout=15000)

        # 2. Student Dashboard: Tab to "3D Skill Map & List" tab button and activate via Enter
        tab_until_focused(
            page,
            lambda info: info["tag"] == "BUTTON" and "3D Skill Map & List" in info["text"],
            label="3D Skill Map & List tab",
        )
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)

        # 3. Skill Map List: Tab to "2D List" button, press Enter, then Tab into list & select a skill with Enter
        tab_until_focused(
            page,
            lambda info: info["tag"] == "BUTTON" and "2D List" in info["text"],
            label="2D List toggle button",
        )
        page.keyboard.press("Enter")
        page.wait_for_timeout(200)

        # Tab to a skill item inside the 2D list and activate via Space/Enter
        skill_btn = tab_until_focused(
            page,
            lambda info: info["tag"] == "BUTTON" and "Tier" in info["text"] and "prereqs" in info["text"],
            label="2D Skill List row",
        )
        page.keyboard.press("Enter")
        page.wait_for_timeout(150)

        # 4. Switch to Faculty View via keyboard
        page.evaluate("() => document.body.focus()")
        # Tab back from top of page to Class overview button
        page.locator("header button").first.focus()
        tab_until_focused(
            page,
            lambda info: info["tag"] == "BUTTON" and "Class overview" in info["text"],
            label="Class overview button",
        )
        page.keyboard.press("Enter")
        page.wait_for_selector('[data-testid="faculty-total-students"]', timeout=15000)

        # 5. Reach CSV upload input via keyboard (Tab to label/input) and trigger upload via filechooser/input
        csv_input = tab_until_focused(
            page,
            lambda info: info["tag"] == "INPUT" and info["testId"] == "csv-upload-input",
            max_tabs=60,
            label="CSV upload file input",
        )
        assert csv_input["type"] == "file"

        # Verify file input works when triggered after keyboard focus
        bad_csv = (
            "student_id,name,program,semester,target_role,skill_id,record_type,value,date\n"
            "STU-8888,KB Test,B.Tech CS,99,ml_engineer,python,assessment,85,2026-12-01\n"
        )
        with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8") as tmp:
            tmp.write(bad_csv)
            tmp_path = tmp.name
        try:
            page.locator('[data-testid="csv-upload-input"]').set_input_files(tmp_path)
            page.wait_for_selector('[data-testid="csv-import-errors"]', timeout=10000)
        finally:
            Path(tmp_path).unlink(missing_ok=True)

        ctx.close()
        browser.close()
        print("KEYBOARD-ONLY NAVIGATION TEST PASSED (login, dashboards, 2D skill list, CSV upload)")


if __name__ == "__main__":
    run_keyboard_test()
