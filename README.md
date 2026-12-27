# SkillOrbit

Intelligent Skill Mapping and Personalized Learning Recommendations driven by a real Python analytics engine, SQLite, FastAPI, scikit-learn, and an interactive React + Three.js frontend.

## Key Capabilities

- **Landing Experience**: Solar Descent, a scroll-driven 3D hero where a student astronaut slides from the sun to their target role. Every ring is a gauge drawn from real engine output (arc = score, pin = target, dashes = no data). Below it: a real score taken apart by evidence source, a 3D/2D skill map, a live 8-role career match and a 3D cohort landscape. Phones, reduced-motion users and browsers without WebGL get a lightweight version of the same story.
- **Login (`#/login`)**: one page for students and faculty beside a live 3D solar system. Orbits light up as the email is typed, choosing Faculty lifts the camera above the whole system, and signing in flies into the sun. There is a flat version for browsers without 3D and a pause button.
- **Student Dashboard (`#/student`)**, read-only for students, editable for faculty:
  - Faculty can open any of the 300 seeded profiles (`STU-0001`..`STU-0300`, `seed=42`).
  - Category skill radar, 6-month progress charts (Recharts), and a table of every test, project and course by skill.
  - Faculty: live assessment score entry that immediately recalculates proficiency, role gaps, and learning path.
  - Interactive 3D skill prerequisite graph (`SkillMap3D`) with a 2D list view toggle and click-to-inspect evidence panel (`"No data"` displayed explicitly when evidence is absent).
  - Topologically ordered learning path (Kahn's algorithm) with verified external resource links, estimated hours, template explanations, and **Mark as complete**. Completing a course doesn't invent a score: the skill moves to "waiting for an assessment" until one is recorded.
  - Weighted career match breakdown across all 8 career roles with one-click target role switching for faculty.
  - **AI Tutor**: practice questions chosen by a knowledge-tracing model, with checked hints (see below).
  - **What-If Simulator** (counterfactual skill mastery impact without altering DB state), **Weekly Study Planner**, **PDF Skill Report Export**, **Resume Upload & Confirmation**, and a local **Data-Grounded Mentor** (works with no API key).
  - **Edit Data** tab (faculty only): change a student's details, login email or password; add, correct or delete assessments, projects and courses; and see a history of who changed what and when.
- **Faculty & Admin Console (`#/faculty`)**:
  - **All students** page (`#/student`): every student's career match, average in each subject area, biggest gap and support status, with search, filters, sorting and class totals. Opening one shows the full overview.
  - Student search with last sign-in, and account creation for students and other faculty.
  - **AI Tutor** panel: how many students are on each pathway, which basics to strengthen first, and the measured results of the tracing model.
  - Cohort proficiency heatmap across all 40 skills and 4 academic programs.
  - Common class-wide skill gaps chart and K-means student clustering (`scikit-learn`).
  - Rule-based support flags showing the exact rule and computed evidence per flagged student.
  - Class upload from one CSV (students, logins and marks) with every mistake listed by row, sample files, and a demo data reset.

## Sensible Design & Engineering Choices

- **Visual design**: `#0A0E14` / `#121822` / `#232C3A` / `#F3EFE6` / `#FFB547` / `#3FD8C2` / `#FF6B6B`, Instrument Serif for display and Geist for UI. The 3D scenes are procedural: no downloaded models or textures, and each loads only when needed.
- **Scoring**: assessments 50%, projects 30%, courses 20%, re-weighted when a source is missing. A record loses half its influence every 60 days.
- **Self-reported skills**: levels confirmed from a resume are used only where nothing has been measured, are marked low confidence, and never override real evidence.
- **Verified Learning Resources**: Includes 120 official documentation and open-course links (3 per skill across all 40 skills), each verified live (`HTTP 200` + matching page title) via `backend/verify_resources.py` rather than padding with unverified URLs.
- **Missing Evidence Display**: Skills without assessments, projects, or completed courses render `"No data"` (`has_data = false`) instead of `0`.
- **Startup Cache**: FastAPI pre-warms the cohort K-means analytics in `lifespan` and invalidates `_FACULTY_CACHE` automatically on writes (CSV imports, completions, score additions, role updates, or demo reset), keeping `/api/faculty/overview` responses under 500ms.
- **No API keys needed**: explanations, the mentor and the tutor's hints all run offline. Gemini hints are optional and off until a key is added.

## The AI Tutor (the paper's algorithm)

It follows the four layers of *Intelligent Skill Mapping and Personalized Learning Recommendations Through AI-Driven Student Analytics*:

| Layer in the paper | Here | File in `backend/app` |
|---|---|---|
| 1. Input telemetry | Every practice question records the skill, right or wrong first time, speed, tries, hints, the time since the last one, and for code the syntax-tree edit distance between tries | `telemetry.py`, `code_check.py`, `knowledge.py` |
| 2. MT-AKT neural engine | Attention over past answers that fades exponentially with time and knows the prerequisite graph. One output predicts the next answer, three predict persistence, problem breakdown and response speed | `mtakt.py`, trained by `backend/train_mtakt.py` |
| 3. Knowledge graph and ZPD policy | Below 0.45: remediation, tracing back to the weakest prerequisite. 0.45 to 0.70: scaffolding, same skill with hints. Above 0.70: advancement to the next skill in the graph | `tutor.py` |
| 4. Regulated hints | Each hint is compared with the checked facts of its skill. Other skills' terms, changed or reversed facts, made-up functions and given-away answers are blocked, and a built-in hint is shown instead | `hints.py` |

- **Practice is separate from marks.** Students answer 126 questions (3 per skill, plus 6 Python tasks) and their marks never change. Faculty see the results but can't answer for a student.
- **Student code is never run as Python.** `code_check.py` walks its syntax tree with a small evaluator that has no files, imports or attributes and stops after a fixed amount of work.
- **Fewer than 5 answers**: the tutor says so instead of guessing.
- **Demo students have simulated practice history**, marked as such on the page.

### Measured results

Averages over repeated training runs, on 29,711 answers from 600 simulated learners kept out of training. Rebuild with `python train_mtakt.py --summarise`.

| Model | AUC | RMSE |
|---|---|---|
| BKT | 0.640 | 0.480 |
| DKT | 0.718 | 0.458 |
| AKT | 0.727 | 0.455 |
| **MT-AKT** | **0.729** | **0.454** |

- **These are not the paper's numbers.** The paper reports 0.892 on ASSISTments2012. This project hasn't been trained or tested on ASSISTments, EdNet or real students, so quote that figure only as the paper's.
- The order matches the paper, but MT-AKT's lead over AKT is very small here. Answers in the simulation involve luck, so even a perfect model would reach only 0.783.
- Response speed is forecast well (error 0.080, against 0.113 for guessing the average) and persistence slightly (0.286 against 0.293). Problem breakdown is no better than guessing, so only its measured value is shown.
- The hint check blocked all 414 wrong hints planted on purpose. That measures those kinds of mistakes, not every possible one. Learning gain can't be measured without real students.

### Optional: Gemini for hints

1. Make a key at https://aistudio.google.com/apikey (Google requires the account holder to be 18 or older).
2. Copy `backend/.env.example`, name the copy `backend/.env`, and put the key after `GEMINI_API_KEY=`.
3. In the `backend` folder run `python -m app.hints`. It says whether the key works. No restart is needed.

- The model is `gemini-3.5-flash-lite`. Only the question, its options and its facts are sent, never a student's name, marks, answers or code.
- Every suggestion goes through the same check. If one fails, or Google can't be reached, the built-in hint is shown.
- On Google's free tier, what is sent may be used to improve Google's products. Check Google's pricing page for current limits and costs.
- The connection has been tested with a stand-in for Google, not a live key.
- Keep `.env` private. Remove it before handing the project folder to anyone who shouldn't use the key.

To retrain, run `python -m pip install torch`, then the commands at the top of `backend/train_mtakt.py`. The website itself doesn't need PyTorch.

## Accounts and permissions

| | Student | Faculty |
|---|---|---|
| Own dashboard, planner, what-if, mentor, PDF | Yes | Yes, for every student |
| Another student's record, class overview | No | Yes |
| Answer practice questions | Own only | No |
| Change scores, details, roles, imports, accounts | No | Yes |

- The server checks every request, so these rules hold even if someone skips the web page. `backend/tests/test_auth.py` calls every route as a visitor and as a student.
### Creating an account

**Create an account** on the login page (`#/signup`) has a different form for each role. Nobody gets in until a faculty member approves the request under **Class overview, Sign-up requests**.

- **Students** give a roll number, program, semester and target career. If faculty have already uploaded that roll number, approval connects the student to those marks and replaces the login the upload made. Otherwise it starts an empty record, which fills when marks for that roll number are uploaded.
- **Faculty** give their department. Approval lets them view and edit every student.
- Students need approval too, because otherwise anyone could type a classmate's roll number and read their marks. A record whose account is already in use can't be claimed again.
- No emails are sent. People find out by signing in, which tells them if they are still waiting or were turned down.

- The database (`backend/skillorbit.db`) stores accounts in `users`, sign-up requests in `signup_requests`, sign-ins in `sessions` and `login_events`, and edits in `change_log`. Passwords are salted and hashed with scrypt, never stored as text. Five wrong passwords in a row lock that email for five minutes; sessions last 12 hours.
- An older database gets accounts for its students the next time the backend starts. Nothing in it is removed.
- **Demo logins**: the login page has a button that fills one in for each role. All seeded accounts share the password `DEMO_PASSWORD` in `backend/app/auth.py`. It is public, so before using real people's data set `SKILLORBIT_DEMO_LOGINS=0` **before the first start**, create your own accounts, and serve the site over HTTPS with a `Secure` cookie. With demo logins off from the start, seeded accounts get a random password, so the first faculty account has to be set in the database.
- **Reset demo data** replaces all students and student logins. Faculty accounts, waiting sign-up requests and the history of edits stay.

## Running Locally

### 1. Backend (FastAPI + SQLite + Engine)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Run the backend tests, from the project folder (split over a few processes to save time):

```powershell
.\backend\.venv\Scripts\python.exe tests/run_backend_tests.py
```

### 2. Frontend (React + TypeScript + Vite)

```powershell
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

Open **http://127.0.0.1:5173/** in your browser.

Build production assets:

```powershell
cd frontend
npm run build
```

### 3. End-to-End & Keyboard Browser Tests (Playwright)

Needs Google Chrome and a finished `npm run build`. The runner starts its own servers on spare ports with throwaway databases, so your data is never touched:

```powershell
.\backend\.venv\Scripts\python.exe tests/run_browser_tests.py
```

Running `tests/test_e2e.py` on its own uses whatever is at `127.0.0.1:5173` and **resets that server's demo data**.

## Putting It Online

`render.yaml` describes one free service on [Render](https://render.com) that serves both the website and the API.

1. Push this project to GitHub. `.gitignore` leaves out `.env`, the database and other private files.
2. In Render choose **New**, then **Blueprint**, and pick the repository.
3. When it asks for `SKILLORBIT_GEMINI_KEY`, paste the Gemini key, or leave it empty to use the built-in hints.

- **Changes don't last on the free plan.** Render erases saved files when the site restarts, is updated, or sleeps after 15 quiet minutes. It then starts again with the original demo data. Waking takes a minute or two.
- **Anyone can use the demo logins**, including the faculty one, so never put real student data on the public site.
- Gemini is asked for at most 300 hints a day. After that the built-in hints are used.

## CSV Import

Faculty upload one file under **Class overview, Upload a class**. It creates the students, their logins and all their marks. If any cell is wrong, nothing is saved and every mistake is listed by row and column. Uploading the same file twice doesn't add the marks twice.

**Marks sheet** (one row per student): `Student ID, Name, Program, Semester, Target Role`, then one column per skill holding a mark from 0 to 100. `Email` (login) and `Date` (`YYYY-MM-DD`, today if left out) are optional. Skills and roles can be written by name or by id, common names such as `Roll No` and `Branch` work, and empty cells are skipped. The page has a ready-to-upload sheet with ten synthetic students.

**Record list** (one row per mark, needed for projects and courses): `student_id,name,program,semester,target_role,skill_id,record_type,value,date`
- `record_type`: `assessment` (`0-100`), `project` (`1-5` or `0-100`), or `course` (`1`)

New students start with the shared demo password; set their own in the **Edit Data** tab.

## Synthetic Data Notice

Demo students have marks in most skills. The first start after this update adds them to an older database once, without changing existing rows, learning paths or support flags. Some skills are left without data on purpose, to show how gaps in evidence are handled.

All demo records (`300` students, `40` skills, `8` career roles, `120` learning resources, `6` months of synthetic scores with `seed=42`) are generated synthetically. No real student data is included. See [CREDITS.md](./CREDITS.md) for package, font, skill, and resource attributions.
