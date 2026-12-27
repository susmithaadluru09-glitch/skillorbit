"""End-to-end Playwright verification across landing, student & faculty flows, CSV upload, and responsive widths."""

from __future__ import annotations

import os
import re
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

APP_URL = os.getenv("SKILLORBIT_APP_URL", "http://127.0.0.1:5173")
ARTIFACT_DIR = Path(
    os.getenv(
        "SKILLORBIT_SCREENSHOT_DIR",
        str(Path(__file__).resolve().parent / "screenshots"),
    )
)


def assert_no_horizontal_overflow(page, label: str) -> None:
    ov = page.evaluate(
        "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"
    )
    assert ov <= 1, f"{label}: horizontal overflow detected ({ov}px)"


def sign_in(page, role: str) -> None:
    """Sign in through the real form with the demo login the page offers."""
    page.get_by_role("radio", name=role.capitalize()).check(force=True)
    page.get_by_role("button", name=f"Fill in the demo {role} login").click()
    page.get_by_role("button", name=f"Sign in as {role}").click()
    page.wait_for_selector('[data-testid="signed-in-as"]', state="attached", timeout=15000)


def check_student_is_read_only(page) -> None:
    """A student sees everything about themself and has nothing to change it with."""
    page.wait_for_selector('[data-testid="read-only-note"]')
    for control in ("#assess-score", "#target-role-select", "#student-search-input"):
        assert page.locator(control).count() == 0, f"Students should not see {control}"
    names = ["Mark as complete", "Set as target role", "Edit Data", "Class overview", "All students", "Save score"]
    for tab in ("Learning Path (", "Career Roles", "Resume Upload"):
        page.get_by_role("button", name=tab).click()
        for name in names:
            assert page.get_by_role("button", name=name).count() == 0, f"Students should not see '{name}' in {tab}"
    page.get_by_role("button", name="Try sample resume").click()
    page.get_by_text("Suggested skills from").wait_for()
    assert page.locator('[data-testid="confirm-resume-skills-btn"]').count() == 0

    # Going around the page has to fail too.
    statuses = page.evaluate(
        """async () => {
            const send = (url, method, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.status);
            const me = '/api/students/STU-0001';
            return Promise.all([
                send(`${me}/assessments`, 'POST', { skill_id: 'python', score: 100 }),
                send(me, 'PATCH', { name: 'Hacked' }),
                fetch('/api/students/STU-0002/dashboard').then(r => r.status),
                fetch('/api/faculty/students').then(r => r.status),
            ]);
        }"""
    )
    assert statuses == [403, 403, 403, 403], f"The server let a student through: {statuses}"
    page.evaluate("location.hash = '/faculty'")
    page.wait_for_selector('[data-testid="read-only-note"], [data-testid="student-role-match"]')
    assert page.locator('[data-testid="faculty-total-students"]').count() == 0


def check_tutor(page) -> None:
    """A student practises: a hint, an answer, and a prediction that moves on, with their marks left alone."""
    marks = "() => fetch('/api/students/STU-0001/records').then(r => r.text())"
    before = page.evaluate(marks)
    page.get_by_role("button", name="AI Tutor").click()
    page.wait_for_selector('[data-testid="tutor-decision"]')
    assert page.locator('[data-testid="tutor-decision"]').inner_text().startswith("Next: ")
    page.get_by_role("button", name="Practise Containers & Docker").click()
    question = page.locator('[data-testid="tutor-question"]')
    question.get_by_role("button", name="Hint 1 of 3").click()
    page.locator('[data-testid="tutor-hints"]').get_by_text("Checked against the skill map").wait_for()
    assert question.get_by_role("button", name="Check answer").is_disabled()
    for _ in range(4):
        question.get_by_role("radio", disabled=False).first.check()
        question.get_by_role("button", name="Check answer").click()
        page.locator('[data-testid="tutor-result"]').wait_for()
        question.locator("button:not([disabled])").first.wait_for()
        if question.get_by_role("button", name="Next question").count():
            break
        question.get_by_role("button", name="Hint 2 of 3").wait_for()
    assert "That's right." in page.locator('[data-testid="tutor-result"]').inner_text()
    question.get_by_role("button", name="Next question").click()
    question.get_by_role("button", name="Hint 1 of 3").wait_for()
    assert page.evaluate(marks) == before, "Practice must not change marks"
    assert_no_horizontal_overflow(page, "tutor-1440")


def check_all_students(page) -> None:
    """Faculty see everyone, narrow the list down, open one student and come back to the same place."""
    page.get_by_role("button", name="All students", exact=True).click()
    rows = page.locator('[data-testid="all-students"] > li')
    rows.first.wait_for()
    # Column headings share a tight row, so make sure none of them run into each other.
    for width in (1440, 1280):
        page.set_viewport_size({"width": width, "height": 900})
        overlaps = page.evaluate(
            """() => {
                const boxes = [...document.querySelectorAll('[data-testid="all-students-headings"] span:not(:has(span))')].map((el) => {
                    const range = document.createRange();
                    range.selectNodeContents(el);
                    return { text: el.textContent, box: range.getBoundingClientRect() };
                }).filter((h) => h.text);
                return boxes.slice(1).filter((h, i) => h.box.left < boxes[i].box.right + 1).map((h) => h.text);
            }"""
        )
        assert overlaps == [], f"Headings overlap at {width}px: {overlaps}"
    page.set_viewport_size({"width": 1440, "height": 900})
    seen = 0
    while True:
        seen += rows.count()
        following = page.get_by_role("button", name="Next")
        if following.is_disabled():
            break
        following.click()
    total = int(re.search(r"of (\d+)$", page.locator("#all-students-list").inner_text()).group(1))
    assert seen == total >= 300, f"The pages list {seen} students, the heading says {total}"
    page.get_by_label("Status").select_option("support")
    assert rows.get_by_text("Needs support").count() == rows.count() > 0
    page.get_by_label("Sort by").select_option("low")
    matches = [float(t.split("%")[0]) for t in rows.get_by_text(re.compile(r"% match")).all_inner_texts()]
    assert matches == sorted(matches), "Lowest career match should come first"
    page.get_by_label("Search").fill("no such person")
    page.get_by_text("Nobody matches these filters").wait_for()
    page.get_by_role("button", name="Clear filters").click()
    page.get_by_label("Search").fill("STU-0010")
    assert rows.count() == 1
    name = rows.get_by_role("heading").inner_text()
    rows.get_by_role("button", name=f"Open {name}'s overview").click()
    page.get_by_role("heading", name=name, level=1).wait_for()
    page.get_by_role("button", name="Back to all students").click()
    rows.first.wait_for()
    assert rows.count() == 1, "The search should still be there after coming back"
    page.get_by_label("Search").fill("")


def ask_for_account(page, role: str, fields: dict[str, str]) -> None:
    """Fill in the sign-up form for one role and send it."""
    page.get_by_role("radio", name=role.capitalize()).check(force=True)
    if page.get_by_role("heading", name="Create your account").count() == 0:
        page.get_by_role("button", name=f"Create a {role} account").click()
    page.get_by_role("button", name="Ask for my account").click()
    page.get_by_text("Enter your full name.").wait_for()
    for name, value in fields.items():
        field = page.locator(f"#signup-{name}")
        if name in ("semester", "target_role"):
            field.select_option(value)
        else:
            field.fill(value)
    page.get_by_role("button", name="Ask for my account").click()
    page.get_by_role("heading", name="Request sent").wait_for()
    page.get_by_role("button", name="Go to sign in").click()
    page.get_by_role("heading", name="Sign in", exact=True).wait_for()


def check_sign_up(browser, on_console, on_page_error) -> None:
    """A new student and a new teacher ask for accounts; faculty approve one and decline the other."""
    newcomer, office = browser.new_context(), browser.new_context()
    page, desk = newcomer.new_page(), office.new_page()
    for p in (page, desk):
        p.on("console", on_console)
        p.on("pageerror", on_page_error)
        p.set_default_timeout(15000)
        p.goto(f"{APP_URL}/?fallback=1#/login")
    ask_for_account(page, "student", {
        "name": "Nadia Verma", "student_id": "cs-24-001", "email": "nadia@college.test", "password": "nadias-password",
        "program": "B.Tech CS", "semester": "3", "target_role": "data_scientist",
    })
    ask_for_account(page, "faculty", {
        "name": "Omar Reid", "program": "Mathematics", "email": "omar@college.test", "password": "omars-password",
    })

    def enter() -> None:
        page.get_by_role("radio", name="Student").check(force=True)
        page.locator("#login-email").fill("nadia@college.test")
        page.locator("#login-password").fill("nadias-password")
        page.get_by_role("button", name="Sign in as student").click()

    enter()
    page.get_by_text("waiting for faculty to approve").wait_for()
    sign_in(desk, "faculty")
    waiting = desk.locator('[data-testid="signup-requests"]')
    waiting.get_by_role("button", name="Approve Nadia Verma").click()
    waiting.get_by_text("Nadia Verma can now sign in").wait_for()
    waiting.get_by_role("button", name="Decline Omar Reid").click()
    waiting.get_by_text("Nobody is waiting").wait_for()
    enter()
    page.get_by_role("heading", name="Nadia Verma", level=1).wait_for()
    page.get_by_text("CS-24-001").first.wait_for()
    newcomer.close()
    office.close()


def check_faculty_edits(page) -> None:
    """Edit a record, delete it, rename the student, and find all three in the history."""
    page.get_by_role("button", name="Edit Data").click()
    page.wait_for_selector('[data-testid="record-editor"]')
    saved = page.locator('[data-testid="record-saved"]')
    editor = page.locator('[data-testid="record-editor"]')
    editor.get_by_role("combobox", name="Skill").select_option("docker")
    editor.get_by_label("Score", exact=True).fill("61")
    editor.get_by_role("button", name="Add record").click()
    saved.get_by_text("Assessment added.").wait_for()
    editor.get_by_label("Filter by skill or type").fill("docker")
    editor.get_by_role("button", name="Edit Containers & Docker").first.click()
    editor.locator("li form").get_by_label("Score").fill("93")
    editor.locator("li form").get_by_role("button", name="Save").click()
    saved.get_by_text("updated.").wait_for()
    assert editor.get_by_text("93 of 100").count() == 1
    assert_no_horizontal_overflow(page, "record-editor")
    editor.get_by_role("button", name="Delete Containers & Docker").first.click()
    editor.get_by_role("button", name="Delete it").click()
    saved.get_by_text("deleted.").wait_for()
    editor.get_by_label("Name").fill("Renamed By Faculty")
    editor.get_by_role("button", name="Save details").click()
    page.get_by_role("heading", name="Renamed By Faculty", level=1).wait_for()
    history = page.locator('[data-testid="change-history"]').inner_text()
    for part in ("61 on", "to 93 on", "Deleted Containers & Docker", "Renamed By Faculty", "Demo Faculty"):
        assert part in history, f"'{part}' is missing from the change history"


def run_e2e(capture_screenshots: bool = True, part: str = "all") -> None:
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    console_errors: list[str] = []
    page_errors: list[str] = []
    expect_422_bad_csv = {"active": False}
    expect_refusal = {"active": False}

    def on_console(msg) -> None:
        if msg.type != "error":
            return
        if expect_refusal["active"] and re.search(r"status of 40[13]", msg.text):
            return
        if expect_422_bad_csv["active"] and "422 (Unprocessable Entity)" in msg.text:
            return
        console_errors.append(msg.text)

    with sync_playwright() as p:
        browser = p.chromium.launch(
            channel="chrome",
            headless=True,
            args=["--use-angle=d3d11", "--enable-webgl", "--ignore-gpu-blocklist"],
        )

        if part in ("all", "desktop"):
            # 1. Desktop 1440px end-to-end flow: Landing -> Student Login -> Score Change -> Mark Complete -> Faculty -> CSV
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            page.on("console", on_console)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(APP_URL, wait_until="networkidle")
            page.wait_for_selector("h1", timeout=15000)
            assert_no_horizontal_overflow(page, "landing-1440")

            # Scroll down to Landing sections (How it works + Skill Map + Career Match + Faculty)
            page.locator("#how-it-works").scroll_into_view_if_needed()
            page.wait_for_timeout(450)
            if capture_screenshots:
                page.screenshot(path=str(ARTIFACT_DIR / "qa-landing-sections-1440.png"))

            page.locator("#skill-map-preview").scroll_into_view_if_needed()
            page.wait_for_timeout(700)
            assert_no_horizontal_overflow(page, "landing-skillmap-1440")
            if capture_screenshots:
                page.screenshot(path=str(ARTIFACT_DIR / "qa-landing-skillmap-1440.png"))

            # Student login: a wrong password is refused, the right one opens a read-only record
            page.get_by_role("button", name="Student sign in").first.click()
            page.wait_for_selector("#login-email")
            page.wait_for_timeout(2500)
            assert_no_horizontal_overflow(page, "login-1440")
            if capture_screenshots:
                page.screenshot(path=str(ARTIFACT_DIR / "qa-login-1440.png"))
            expect_refusal["active"] = True
            page.get_by_role("button", name="Fill in the demo student login").click()
            page.locator("#login-password").fill("not the password")
            page.locator("#login-password").press("Enter")
            page.locator("#login-error").wait_for()
            sign_in(page, "student")
            page.wait_for_selector('[data-testid="student-role-match"]', timeout=15000)
            check_student_is_read_only(page)
            page.evaluate("location.hash = '/student'")
            check_tutor(page)
            page.wait_for_timeout(200)
            expect_refusal["active"] = False

            # Signing out closes the record; faculty then open the same student with editing
            page.get_by_role("button", name="Sign out").click()
            page.wait_for_selector("#login-email")
            page.evaluate("location.hash = '/student?id=STU-0001'")
            page.wait_for_selector("#login-email")
            sign_in(page, "faculty")
            page.wait_for_selector('[data-testid="student-role-match"]', timeout=15000)
            page.wait_for_timeout(600)
            assert_no_horizontal_overflow(page, "student-overview-1440")
            if capture_screenshots:
                page.screenshot(path=str(ARTIFACT_DIR / "qa-student-overview-1440.png"))

            initial_match_text = page.locator('[data-testid="student-role-match"]').inner_text()

            # Verify changing a student's assessment score changes role match immediately
            # Python counts towards this role; a supporting skill would rightly leave the match unchanged.
            page.locator("#assess-skill").select_option("python")
            page.locator("#assess-score").fill("98")
            page.get_by_role("button", name="Save score & recalculate").click()
            page.wait_for_selector('[data-testid="student-status-banner"]', timeout=10000)
            status_text = page.locator('[data-testid="student-status-banner"]').inner_text()
            updated_match_after_score = page.locator('[data-testid="student-role-match"]').inner_text()
            assert "Recorded" in status_text, f"Expected score confirmation, got: {status_text}"
            assert updated_match_after_score != initial_match_text, (
                f"Role match stayed at {initial_match_text} after a new score was saved"
            )

            # Switch to Learning Path tab & Mark as complete
            page.get_by_role("button", name="Learning Path (").click()
            page.wait_for_timeout(300)
            if capture_screenshots:
                page.screenshot(path=str(ARTIFACT_DIR / "qa-student-path-1440.png"))

            mark_buttons = page.get_by_role("button", name="Mark as complete")
            steps_before = mark_buttons.count()
            assert steps_before > 0, "Expected at least one step to complete"
            mark_buttons.first.click()
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"student-status-banner\"]')?.textContent?.includes('Completed')",
                timeout=10000,
            )
            assert mark_buttons.count() == steps_before - 1, "The completed step should leave the path"

            # Switch to 3D Skill Map tab & Career Roles tab
            page.get_by_role("button", name="3D Skill Map & List").click()
            page.wait_for_timeout(600)
            assert_no_horizontal_overflow(page, "student-map-1440")

            page.get_by_role("button", name="Career Roles").click()
            page.wait_for_timeout(300)
            assert page.locator("article").count() >= 8, "Expected 8 career role cards"

            # Part 2 Feature 1: What-If Simulator
            page.get_by_role("button", name="What-If Simulator").click()
            page.wait_for_selector('[data-testid="whatif-simulated-match"]', timeout=10000)
            before_sim = page.locator('[data-testid="whatif-simulated-match"]').inner_text()
            first_cb = page.locator('input[type="checkbox"]').first
            first_cb.check()
            page.wait_for_function(
                "before => document.querySelector('[data-testid=\"whatif-simulated-match\"]')?.innerText !== before",
                arg=before_sim,
                timeout=10000,
            )
            sim_value = lambda text: float(re.search(r"[\d.]+", text).group())
            after_sim = page.locator('[data-testid="whatif-simulated-match"]').inner_text()
            assert sim_value(after_sim) > sim_value(before_sim), f"Mastering a skill lowered the match: {before_sim} to {after_sim}"

            # Part 2 Feature 2: Weekly Study Planner
            page.get_by_role("button", name="Study Planner").click()
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"planner-total-weeks\"]')?.textContent?.includes('weeks')",
                timeout=10000,
            )
            assert "weeks" in page.locator('[data-testid="planner-total-weeks"]').inner_text()

            # Part 2 Feature 3: PDF Report Export
            with page.expect_download() as dl_info:
                page.locator('[data-testid="export-pdf-btn"]').click()
            dl = dl_info.value
            assert dl.suggested_filename.endswith(".pdf")
            pdf_path = dl.path()
            assert Path(pdf_path).read_bytes().startswith(b"%PDF-1.4")

            # Part 2 Feature 4: Resume Upload & Skill Confirmation
            page.get_by_role("button", name="Resume Upload").click()
            page.get_by_role("button", name="Try sample resume").click()
            page.wait_for_selector('[data-testid="confirm-resume-skills-btn"]', timeout=10000)
            page.locator('[data-testid="confirm-resume-skills-btn"]').click()
            page.wait_for_selector('[data-testid="resume-confirm-success"]', timeout=10000)

            # Part 2 Feature 5: Offline Data-Grounded Mentor
            page.get_by_role("button", name="Data Mentor").click()
            page.locator("#mentor-input").fill("What should I learn next?")
            page.get_by_role("button", name="Ask", exact=True).click()
            page.locator('[data-testid="mentor-messages"]').get_by_text(re.compile("learning path|step", re.I)).first.wait_for(timeout=10000)
            mentor_text = page.locator('[data-testid="mentor-messages"]').inner_text()
            assert "learning path" in mentor_text.lower() or "step" in mentor_text.lower()

            page.locator("#mentor-input").fill("What is the capital of France?")
            page.get_by_role("button", name="Ask", exact=True).click()
            page.locator('[data-testid="mentor-messages"]').get_by_text("Out of scope").first.wait_for(timeout=10000)

            check_faculty_edits(page)

            # Navigate to the class overview
            page.get_by_role("button", name="Class overview").click()
            page.wait_for_selector('[data-testid="faculty-total-students"]', timeout=15000)
            page.wait_for_timeout(600)
            assert_no_horizontal_overflow(page, "faculty-1440")
            page.wait_for_selector('[data-testid="model-table"]', timeout=15000)
            assert page.locator('[data-testid="model-table"] tbody tr').count() == 4
            if capture_screenshots:
                page.screenshot(path=str(ARTIFACT_DIR / "qa-faculty-1440.png"))

            # Test CSV Upload: Bad CSV first -> expects row-level error table
            bad_csv = (
                "student_id,name,program,semester,target_role,skill_id,record_type,value,date\n"
                "STU-9991,Test Student,B.S. Data Science,4,invalid_role,python_core,assessment,85,2026-01-10\n"
                "STU-9992,Another Student,B.S. CS,19,ml_engineer,unknown_skill,assessment,140,bad-date\n"
            )
            with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8") as tmp_bad:
                tmp_bad.write(bad_csv)
                bad_path = tmp_bad.name

            try:
                expect_422_bad_csv["active"] = True
                page.locator('[data-testid="csv-upload-input"]').set_input_files(bad_path)
                page.wait_for_selector('[data-testid="csv-import-errors"]', timeout=10000)
                err_text = page.locator('[data-testid="csv-import-errors"]').inner_text()
                assert "Row 2" in err_text and "Row 3" in err_text, f"Expected row-level errors, got: {err_text}"
            finally:
                expect_422_bad_csv["active"] = False
                Path(bad_path).unlink(missing_ok=True)

            # Test CSV Upload: Good CSV -> expects success and +1 student count
            before_total = int(page.locator('[data-testid="faculty-total-students"]').inner_text().strip())
            good_csv = (
                "student_id,name,program,semester,target_role,skill_id,record_type,value,date\n"
                "STU-9999,E2E Imported Student,B.Tech Data Science & AI,5,ml_engineer,python,assessment,91,2026-12-01\n"
            )
            with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8") as tmp_good:
                tmp_good.write(good_csv)
                good_path = tmp_good.name

            try:
                page.locator('[data-testid="csv-upload-input"]').set_input_files(good_path)
                page.wait_for_selector('[data-testid="csv-import-success"]', timeout=10000)
                page.wait_for_function(
                    "before => Number(document.querySelector('[data-testid=\"faculty-total-students\"]')?.textContent) > before",
                    arg=before_total,
                    timeout=15000,
                )
                after_total = int(page.locator('[data-testid="faculty-total-students"]').inner_text().strip())
                assert after_total == before_total + 1, (
                    f"Expected student count to increase from {before_total}, got {after_total}"
                )
            finally:
                Path(good_path).unlink(missing_ok=True)

            # A normal marks sheet brings in a whole class, and its students can be opened straight away
            with page.expect_download() as sheet:
                page.get_by_role("link", name="Download the marks sheet").click()
            page.locator('[data-testid="csv-upload-input"]').set_input_files({"name": "class.csv", "mimeType": "text/csv", "buffer": Path(sheet.value.path()).read_bytes()})
            page.get_by_text("Added 10 new students").wait_for()
            page.get_by_role("button", name="Open Ananya Rao's record").first.click()
            page.get_by_role("heading", name="Ananya Rao", level=1).wait_for()
            assert page.locator('[data-testid="marks-panel"] tbody tr').count() == 10
            page.get_by_role("button", name="Class overview").click()
            page.wait_for_selector('[data-testid="faculty-total-students"]')

            check_all_students(page)
            page.get_by_role("button", name="Class overview").click()
            page.wait_for_selector('[data-testid="faculty-total-students"]')

            # Faculty can create an account from the same page
            page.get_by_role("button", name="Add an account").click()
            page.get_by_label("Full name").fill("Second Teacher")
            page.get_by_label("Account type").select_option("faculty")
            page.get_by_label("Email", exact=True).fill("second.teacher@skillorbit.test")
            page.get_by_label("First password").fill("a-second-password")
            page.get_by_role("button", name="Create account").click()
            page.get_by_text("Second Teacher can now sign in").wait_for()

            expect_refusal["active"] = True
            check_sign_up(browser, on_console, lambda err: page_errors.append(str(err)))
            expect_refusal["active"] = False

            # Reset demo data back to deterministic 300 seeded baseline
            page.get_by_role("button", name="Reset demo data").click()
            page.get_by_role("button", name="Reset everything").click()
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"faculty-total-students\"]')?.textContent?.trim() === '300'",
                timeout=15000,
            )
            reset_total = int(page.locator('[data-testid="faculty-total-students"]').inner_text().strip())
            assert reset_total == 300, f"Expected 300 students after reset, got {reset_total}"
            context.close()

        if part in ("all", "widths"):
            # 2. Tablet 768px & Mobile 360px Checks + Reduced Motion & No-WebGL Fallback
            for width, tag in [(768, "768"), (360, "360")]:
                ctx = browser.new_context(viewport={"width": width, "height": 844})
                p_resp = ctx.new_page()
                p_resp.on("pageerror", lambda err: page_errors.append(str(err)))
                p_resp.goto(APP_URL, wait_until="networkidle")
                p_resp.wait_for_selector("h1", timeout=15000)
                assert_no_horizontal_overflow(p_resp, f"landing-{tag}")
                if capture_screenshots:
                    p_resp.screenshot(path=str(ARTIFACT_DIR / f"qa-landing-{tag}.png"))

                p_resp.get_by_role("button", name="Faculty sign in").last.click()
                p_resp.wait_for_selector("#login-email")
                assert_no_horizontal_overflow(p_resp, f"login-{tag}")
                if capture_screenshots:
                    p_resp.wait_for_timeout(2000)
                    p_resp.screenshot(path=str(ARTIFACT_DIR / f"qa-login-{tag}.png"))
                sign_in(p_resp, "faculty")
                p_resp.wait_for_selector('[data-testid="faculty-total-students"]', timeout=15000)
                p_resp.get_by_role("button", name="All students", exact=True).click()
                p_resp.wait_for_selector('[data-testid="all-students"]')
                assert_no_horizontal_overflow(p_resp, f"all-students-{tag}")
                p_resp.get_by_role("button", name=re.compile("^Open .* overview$")).first.click()
                p_resp.wait_for_selector('[data-testid="student-role-match"]', timeout=15000)
                p_resp.wait_for_timeout(500)
                assert_no_horizontal_overflow(p_resp, f"student-{tag}")
                if capture_screenshots:
                    p_resp.screenshot(path=str(ARTIFACT_DIR / f"qa-student-{tag}.png"))

                p_resp.get_by_role("button", name="Edit Data").click()
                p_resp.wait_for_selector('[data-testid="record-editor"]')
                assert_no_horizontal_overflow(p_resp, f"editor-{tag}")
                p_resp.get_by_role("button", name="Class overview").click()
                p_resp.wait_for_selector('[data-testid="faculty-total-students"]', timeout=15000)
                p_resp.wait_for_timeout(500)
                assert_no_horizontal_overflow(p_resp, f"faculty-{tag}")
                if capture_screenshots:
                    p_resp.screenshot(path=str(ARTIFACT_DIR / f"qa-faculty-{tag}.png"))
                ctx.close()

            # 3. Reduced Motion & No-WebGL fallback (?fallback=1 + prefers-reduced-motion: reduce)
            rm_ctx = browser.new_context(
                viewport={"width": 1440, "height": 900},
                reduced_motion="reduce",
            )
            rm_page = rm_ctx.new_page()
            rm_page.goto(f"{APP_URL}/?fallback=1", wait_until="networkidle")
            rm_page.wait_for_selector("h1", timeout=15000)
            canvas_count = rm_page.locator("canvas").count()
            assert canvas_count == 0, f"Expected 0 WebGL canvases in fallback mode, got {canvas_count}"
            assert_no_horizontal_overflow(rm_page, "fallback-reduced-motion")
            assert rm_page.locator("#faculty-insights").count() == 1
            rm_page.goto(f"{APP_URL}/?fallback=1#/login")
            rm_page.wait_for_selector("#login-email")
            assert rm_page.locator("canvas").count() == 0, "The login page should work without 3D"
            sign_in(rm_page, "student")
            rm_page.wait_for_selector('[data-testid="read-only-note"]')
            rm_ctx.close()

        browser.close()

    assert not console_errors, f"Console errors observed: {console_errors}"
    assert not page_errors, f"Page errors observed: {page_errors}"
    print(f"E2E CHECKS PASSED ({part}, 0 console/page errors)")


if __name__ == "__main__":
    parts = [a.removeprefix("--part=") for a in sys.argv if a.startswith("--part=")]
    run_e2e(capture_screenshots="--no-screenshots" not in sys.argv, part=parts[0] if parts else "all")
