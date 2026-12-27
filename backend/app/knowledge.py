"""What the tutor knows about each skill: its technical terms, checked facts and practice questions.

These are the attributes of each node in the prerequisite graph. Hints may only state facts listed here
for the skill (or for the skills it builds on), so anything else can be recognised and rejected.
"""

from __future__ import annotations

from typing import Any

# skill: (terms, facts, questions). A question is (difficulty 1-3, focus term, fact number, text, right answer, three wrong ones).
_NODES: dict[str, tuple[str, list[str], list[tuple]]] = {
    "python": (
        "tuple|list comprehension|dictionary|default argument|generator|len()|append()",
        [
            "A tuple cannot be changed after it is created, while a list can.",
            "A dictionary looks values up by key.",
            "A default argument is created once, when the function is defined.",
        ],
        [
            (1, "dictionary", 1, "You need to look up a phone number by a person's name. Which type fits best?", "A dictionary", "A tuple", "A string", "A float"),
            (2, "tuple", 0, "What happens when you run t = (1, 2); t[0] = 5?", "It raises a TypeError", "t becomes (5, 2)", "t becomes [5, 2]", "Nothing changes and there is no error"),
            (3, "default argument", 2, "def add(x, items=[]): items.append(x); return items. What does the second call, add(2), return after add(1)?", "[1, 2]", "[2]", "[1]", "An error"),
        ],
    ),
    "git": (
        "commit|branch|merge conflict|staging area|git add|git rebase|git revert",
        [
            "The staging area holds the changes that will go into the next commit.",
            "A merge conflict happens when two branches change the same lines differently.",
            "git revert undoes a commit by adding a new commit, so the shared history stays intact.",
        ],
        [
            (1, "staging area", 0, "What does git add do?", "Puts changes in the staging area", "Uploads changes to the server", "Creates a branch", "Deletes untracked files"),
            (2, "merge conflict", 1, "When does Git ask you to resolve a merge conflict?", "Two branches changed the same lines differently", "Two branches have different names", "A branch has more than ten commits", "A commit message is empty"),
            (3, "git revert", 2, "A bad commit is already on the shared main branch. What is the safest way to undo it?", "git revert", "git reset --hard and force push", "Delete the repository", "git rebase onto the bad commit"),
        ],
    ),
    "dsa": (
        "binary search|hash table|stack|queue|big-o|linked list|recursion",
        [
            "Binary search needs sorted data and halves the search range at every step.",
            "A stack returns the last item added first.",
            "A hash table finds an item by key in constant time on average.",
        ],
        [
            (1, "stack", 1, "You push 1, 2 and 3 onto a stack. What does the first pop return?", "3", "1", "2", "All three"),
            (2, "binary search", 0, "About how many steps does binary search need for 1,000,000 sorted items?", "20", "1,000", "500,000", "1,000,000"),
            (3, "hash table", 2, "You must check for repeats in a long unsorted list. Which approach takes linear time on average?", "Remember seen items in a hash table", "Compare every pair", "Run binary search on the unsorted list", "Sort it first, then compare neighbours"),
        ],
    ),
    "oop": (
        "encapsulation|inheritance|polymorphism|composition|constructor|subclass",
        [
            "Encapsulation keeps an object's data behind its own methods.",
            "Polymorphism lets different classes answer the same method call in their own way.",
            "Composition builds an object out of other objects instead of extending a parent class.",
        ],
        [
            (1, "encapsulation", 0, "Which idea is about hiding an object's data behind methods?", "Encapsulation", "Inheritance", "Recursion", "Compilation"),
            (2, "polymorphism", 1, "Circle and Square both have area(), and a loop calls shape.area() on each. What is this called?", "Polymorphism", "Encapsulation", "Overflow", "Composition"),
            (3, "composition", 2, "A Car needs an Engine that can be swapped. Which design fits best?", "Car holds an Engine object", "Car inherits from Engine", "Engine inherits from Car", "Copy the Engine code into Car"),
        ],
    ),
    "linux": (
        "chmod|grep|pipe|stdout|shell script|ls -l|sudo",
        [
            "grep prints the lines that match a pattern.",
            "A pipe sends the output of one command to the input of the next.",
            "chmod changes who may read, write or run a file.",
        ],
        [
            (1, "grep", 0, "Which command shows only the lines containing 'error'?", "grep error app.log", "chmod error app.log", "ls error app.log", "cd error app.log"),
            (2, "pipe", 1, "What does ls | wc -l tell you?", "How many entries are in the folder", "The size of the folder", "Who owns the folder", "The longest file name"),
            (3, "chmod", 2, "A script says 'Permission denied' when you run ./deploy.sh as its owner. What fixes it?", "chmod u+x deploy.sh", "grep x deploy.sh", "rename it to deploy.txt", "chmod u-r deploy.sh"),
        ],
    ),
    "testing": (
        "unit test|integration test|mock|assertion|regression test|code coverage",
        [
            "A unit test checks one small piece of code on its own.",
            "A mock stands in for a real dependency so the test controls what it returns.",
            "Code coverage shows which lines ran, not whether their results were checked.",
        ],
        [
            (1, "unit test", 0, "What does a unit test check?", "One small piece of code on its own", "The whole system with real users", "The network speed", "The design of the screens"),
            (2, "mock", 1, "Your function calls a payment service. How do you test it without charging a card?", "Replace the service with a mock", "Skip the test", "Use a real card each time", "Delete the payment call"),
            (3, "code coverage", 2, "A project has 100% code coverage. What does that prove?", "Every line ran during the tests", "There are no bugs", "Every result was checked", "The code is fast"),
        ],
    ),
    "system_design": (
        "load balancer|horizontal scaling|single point of failure|stateless|sharding",
        [
            "A load balancer spreads requests over several servers.",
            "Horizontal scaling adds more machines instead of a bigger one.",
            "A stateless server keeps no session data of its own, so any server can answer any request.",
        ],
        [
            (1, "load balancer", 0, "What spreads incoming requests over several servers?", "A load balancer", "A compiler", "A primary key", "A style sheet"),
            (2, "horizontal scaling", 1, "Which of these is horizontal scaling?", "Adding three more servers", "Buying a faster processor", "Adding memory to one server", "Rewriting the page layout"),
            (3, "stateless", 2, "Users get signed out whenever a second server answers them. What is the best fix?", "Keep sessions in a shared store so servers are stateless", "Remove the load balancer for good", "Ask users to sign in twice", "Give each server its own user list"),
        ],
    ),
    "html_css": (
        "semantic element|flexbox|css grid|media query|specificity|alt text",
        [
            "A semantic element such as nav or button tells the browser what the content is for.",
            "Flexbox lays items out along one axis, while CSS grid handles rows and columns together.",
            "A media query applies styles only when the screen matches a condition.",
        ],
        [
            (1, "semantic element", 0, "Which element is right for a clickable action?", "button", "div", "span", "p"),
            (2, "css grid", 1, "You need rows and columns to line up together. What fits best?", "CSS grid", "Flexbox on each row", "Line breaks", "Bold text"),
            (3, "media query", 2, "A two-column layout must become one column on phones. What do you use?", "A media query", "A longer page title", "An inline script that reloads the page", "A larger font everywhere"),
        ],
    ),
    "javascript": (
        "promise|closure|async function|event loop|strict equality|await",
        [
            "Strict equality compares without converting types.",
            "An async function always returns a promise.",
            "A closure keeps access to the variables of the function that created it.",
        ],
        [
            (1, "strict equality", 0, "What is the value of '5' === 5?", "false", "true", "undefined", "An error"),
            (2, "async function", 1, "async function f() { return 3 }. What does f() give you?", "A promise that resolves to 3", "The number 3", "undefined", "A callback"),
            (3, "closure", 2, "function make() { let n = 0; return () => ++n }. After const c = make(), what do two calls to c() return?", "1, then 2", "1, then 1", "0, then 1", "An error, because n is gone"),
        ],
    ),
    "typescript": (
        "union type|interface|type narrowing|type annotation|unknown type|any type",
        [
            "TypeScript checks types before the program runs, and the types are removed from the output.",
            "Type narrowing uses a check such as typeof to work out the exact type inside a branch.",
            "The unknown type must be checked before use, while the any type turns checking off.",
        ],
        [
            (1, "type annotation", 0, "When does TypeScript report a type mistake?", "Before the program runs", "Only when a user reports it", "Never", "After the page is closed"),
            (2, "type narrowing", 1, "x is string | number. How do you safely call x.toUpperCase()?", "Check typeof x === 'string' first", "Call it straight away", "Rename x", "Add a comment"),
            (3, "unknown type", 2, "Which type is safest for data that just arrived from outside?", "unknown", "any", "never", "void"),
        ],
    ),
    "react": (
        "usestate|useeffect|props|component state|key prop|re-render",
        [
            "Props are passed in by the parent, and a component must not change them.",
            "Setting component state asks React for a re-render with the new value.",
            "The key prop tells React which list item is which between renders.",
        ],
        [
            (1, "props", 0, "Who sets a component's props?", "Its parent", "The component itself", "The database", "The browser window"),
            (2, "component state", 1, "You write count = count + 1 on a state variable and the screen does not change. Why?", "The setter was not called", "React only shows text", "Numbers cannot be state", "The page needs more CSS"),
            (3, "key prop", 2, "Typed text jumps to the wrong row when a list is reordered. What is the likely cause?", "The array index is used as the key", "The list is too short", "The props are read only", "The component has a name"),
        ],
    ),
    "accessibility": (
        "screen reader|contrast ratio|aria-label|focus order|keyboard trap",
        [
            "WCAG AA asks for a contrast ratio of at least 4.5 to 1 for normal text.",
            "Everything that works with a mouse must also work with the keyboard.",
            "An aria-label gives a screen reader a name for a control that has no visible text.",
        ],
        [
            (1, "keyboard trap", 1, "A menu opens only when the mouse hovers over it. Who is shut out?", "People who use a keyboard", "Nobody", "People with large screens", "People with fast internet"),
            (2, "aria-label", 2, "A button shows only a bin icon. What should you add?", "An accessible name such as an aria-label", "A louder colour", "A longer animation", "A second bin icon"),
            (3, "contrast ratio", 0, "Normal text has a contrast ratio of 3 to 1. Does it pass WCAG AA?", "No, it needs at least 4.5 to 1", "Yes, 3 to 1 is enough", "Yes, any ratio passes", "No, it needs at least 21 to 1"),
        ],
    ),
    "web_perf": (
        "largest contentful paint|cumulative layout shift|lazy loading|code splitting|core web vitals",
        [
            "Largest Contentful Paint measures when the main content appears.",
            "Cumulative Layout Shift measures how much the page jumps while loading.",
            "Code splitting sends only the script a page needs and loads the rest later.",
        ],
        [
            (1, "largest contentful paint", 0, "Which measure tells you when the main content appears?", "Largest Contentful Paint", "Cumulative Layout Shift", "Time zone", "File count"),
            (2, "cumulative layout shift", 1, "Text jumps down when images load. What helps most?", "Set the width and height of images", "Use more images", "Remove the page title", "Add another font"),
            (3, "code splitting", 2, "A chart library slows down the login page, which has no charts. What is the best fix?", "Load the library only on the chart page", "Load it twice", "Put it in the login form", "Make the login page longer"),
        ],
    ),
    "threejs": (
        "scene graph|mesh|shader|render loop|draw call|perspective camera",
        [
            "A mesh combines a geometry, which is the shape, with a material, which is the surface.",
            "A perspective camera makes distant objects look smaller.",
            "Instancing draws many copies of one mesh in a single draw call.",
        ],
        [
            (1, "mesh", 0, "What does a mesh combine?", "A geometry and a material", "A camera and a light", "A sound and an image", "Two web pages"),
            (2, "perspective camera", 1, "Which camera makes distant objects look smaller?", "Perspective", "Orthographic", "Static", "Audio"),
            (3, "draw call", 2, "5,000 identical trees make the scene slow. What helps most?", "Instancing, so they share one draw call", "A separate material for each tree", "A second camera", "A larger window"),
        ],
    ),
    "sql": (
        "primary key|foreign key|inner join|left join|group by|having clause",
        [
            "A primary key identifies each row and cannot repeat.",
            "A left join keeps every row of the left table, even when nothing matches.",
            "WHERE filters rows before grouping, and the HAVING clause filters groups after it.",
        ],
        [
            (1, "primary key", 0, "Which column makes the best primary key for students?", "Roll number", "First name", "City", "Age"),
            (2, "left join", 1, "You want all students, including those with no marks. Which join do you use from students to marks?", "LEFT JOIN", "INNER JOIN", "No join", "CROSS JOIN"),
            (3, "having clause", 2, "You want only cities with more than 10 students. Where does COUNT(*) > 10 go?", "In HAVING", "In WHERE", "In ORDER BY", "In SELECT only"),
        ],
    ),
    "postgresql": (
        "b-tree index|explain analyze|sequential scan|vacuum|composite index",
        [
            "An index makes reads faster but makes writes slower, because it must be updated too.",
            "EXPLAIN ANALYZE runs a query and shows the plan with the real times.",
            "A composite index on (a, b) helps filters on a, or on a and b together, but rarely on b alone.",
        ],
        [
            (1, "b-tree index", 0, "What is the cost of adding an index?", "Writes become slower", "Reads become slower", "Rows are deleted", "Nothing, it is free"),
            (2, "explain analyze", 1, "A query is slow. What shows the plan with real times?", "EXPLAIN ANALYZE", "DROP TABLE", "COMMIT", "GRANT"),
            (3, "composite index", 2, "There is an index on (city, age). Which filter benefits least?", "age = 20", "city = 'Pune'", "city = 'Pune' AND age = 20", "city = 'Pune' ORDER BY age"),
        ],
    ),
    "rest_apis": (
        "status code|idempotent|http method|request body|404|put request",
        [
            "GET reads data and must not change it.",
            "Status code 404 means the resource was not found, and 401 means the caller is not signed in.",
            "An idempotent request has the same effect whether it is sent once or many times.",
        ],
        [
            (1, "http method", 0, "Which method should only read data?", "GET", "POST", "DELETE", "PATCH"),
            (2, "status code", 1, "Someone who is not signed in asks for a private page. Which status code fits?", "401", "200", "404", "500"),
            (3, "idempotent", 2, "A client may send the same request twice after a timeout. Which one is safe to repeat?", "PUT /users/5 with the full record", "POST /payments", "POST /users", "POST /emails/send"),
        ],
    ),
    "fastapi": (
        "pydantic|path parameter|dependency injection|uvicorn|response model",
        [
            "FastAPI uses Pydantic models to check the request body and answers 422 when it is invalid.",
            "Depends runs shared code, such as a sign-in check, before the route.",
            "A blocking call inside an async route stops the server from answering other requests.",
        ],
        [
            (1, "pydantic", 0, "What does FastAPI use to check a request body?", "Pydantic models", "CSS rules", "Git branches", "Cron jobs"),
            (2, "dependency injection", 1, "Ten routes need the same sign-in check. What is the FastAPI way?", "Depends", "Copy the code ten times", "A global counter", "A second server"),
            (3, "uvicorn", 2, "An async route calls time.sleep(5). What happens?", "Other requests wait too", "Only that request waits", "The route returns at once", "The server restarts"),
        ],
    ),
    "nodejs": (
        "npm|package.json|non-blocking i/o|worker thread|middleware",
        [
            "Node.js runs your JavaScript on one main thread and uses non-blocking I/O for slow work.",
            "The package.json file lists a project's dependencies and scripts.",
            "A worker thread keeps heavy calculation away from the main thread.",
        ],
        [
            (1, "package.json", 1, "Which file lists a Node.js project's dependencies?", "package.json", "index.html", "README.txt", "style.css"),
            (2, "non-blocking i/o", 0, "How does Node.js serve many slow file reads at once?", "Non-blocking I/O", "One computer per file", "It refuses all but one", "It turns files into CSS"),
            (3, "worker thread", 2, "Resizing a huge image freezes the whole server. What helps?", "Do the resizing in a worker thread", "Add an await before the loop", "Use a longer file name", "Log every pixel"),
        ],
    ),
    "auth_security": (
        "password hashing|sql injection|salt|cross-site scripting|httponly cookie|parameterized query",
        [
            "Passwords are stored as slow, salted hashes and never as plain text.",
            "A parameterized query keeps user input as data, which stops SQL injection.",
            "Page scripts cannot read an HttpOnly cookie, so cross-site scripting cannot steal it that way.",
        ],
        [
            (1, "password hashing", 0, "How should passwords be stored?", "As salted hashes", "As plain text", "In the page address", "In a shared document"),
            (2, "sql injection", 1, "What stops SQL injection?", "Parameterized queries", "Longer table names", "A faster server", "Hiding the login page"),
            (3, "httponly cookie", 2, "What does marking the session cookie HttpOnly prevent?", "Page scripts from reading it", "The server from reading it", "Users from signing out", "The cookie from expiring"),
        ],
    ),
    "caching": (
        "cache hit|time to live|cache invalidation|message queue|redis|cache-aside",
        [
            "A cache hit returns stored data without asking the slower source.",
            "Time to live sets how long a cached value may be used before it expires.",
            "A message queue lets slow work finish later, so the user does not wait for it.",
        ],
        [
            (1, "cache hit", 0, "What is a cache hit?", "The data was already in the cache", "The cache crashed", "The data was missing", "The server restarted"),
            (2, "time to live", 1, "Prices may be at most 60 seconds old. What do you set?", "A time to live of 60 seconds", "60 servers", "A 60 character key", "No expiry"),
            (3, "message queue", 2, "Sign-up is slow because it sends an email first. What is the best fix?", "Put the email job on a message queue", "Cache the password", "Send the email twice", "Ask the user to wait longer"),
        ],
    ),
    "statistics": (
        "standard deviation|median|p-value|normal distribution|confidence interval|outlier",
        [
            "The median is less affected by outliers than the mean.",
            "Standard deviation measures how far values spread around the mean.",
            "A p-value is the chance of data at least this extreme if there were no real effect.",
        ],
        [
            (1, "standard deviation", 1, "What does the standard deviation measure?", "How spread out the values are", "The largest value", "The number of values", "The middle value"),
            (2, "median", 0, "One salary in a small team is extremely high. Which average describes a typical salary best?", "The median", "The mean", "The maximum", "The sum"),
            (3, "p-value", 2, "A test gives p = 0.03. What does that mean?", "Data this extreme would be rare if there were no real effect", "The effect is 3% large", "There is a 97% chance the idea is right", "3% of the data is wrong"),
        ],
    ),
    "linear_algebra": (
        "dot product|matrix multiplication|eigenvector|transpose|orthogonal vectors",
        [
            "A 2 by 3 matrix can multiply a 3 by 4 matrix, because the inner sizes match.",
            "The dot product of orthogonal vectors is zero.",
            "A matrix only stretches or flips its eigenvector and keeps it on the same line.",
        ],
        [
            (1, "dot product", 1, "What is the dot product of (1, 0) and (0, 1)?", "0", "1", "2", "(1, 1)"),
            (2, "matrix multiplication", 0, "What shape is a 2 by 3 matrix times a 3 by 4 matrix?", "2 by 4", "3 by 3", "4 by 2", "It cannot be done"),
            (3, "eigenvector", 2, "Av = 3v for a non-zero v. What is v?", "An eigenvector with eigenvalue 3", "The inverse of A", "Always the zero vector", "The transpose of A"),
        ],
    ),
    "pandas": (
        "dataframe|groupby|missing values|dropna|vectorized operation|merge()",
        [
            "A DataFrame is a table with labelled rows and columns.",
            "groupby splits rows into groups so each group can be summarised.",
            "A vectorized operation works on a whole column at once and is much faster than a Python loop.",
        ],
        [
            (1, "dataframe", 0, "What is a DataFrame?", "A table with labelled rows and columns", "A picture frame", "A kind of loop", "A web server"),
            (2, "groupby", 1, "You need the average mark per class. What do you use?", "df.groupby('class')['mark'].mean()", "df['mark'].mean()", "df.head()", "df.dropna()"),
            (3, "vectorized operation", 2, "Which is the fastest way to add 5 to every mark in a million rows?", "df['mark'] + 5", "A for loop with iterrows()", "Editing the file by hand", "Calling apply() on every row"),
        ],
    ),
    "data_viz": (
        "bar chart|line chart|scatter plot|histogram|truncated axis",
        [
            "A line chart shows change over time, and a bar chart compares categories.",
            "A scatter plot shows how two number columns relate.",
            "A bar chart needs to start at zero, because a truncated axis exaggerates differences.",
        ],
        [
            (1, "line chart", 0, "Which chart shows monthly sales over two years best?", "A line chart", "A pie chart", "A table of names", "A single number"),
            (2, "scatter plot", 1, "You want to see if study hours relate to marks. Which chart fits?", "A scatter plot", "A pie chart", "A bar chart of names", "A map"),
            (3, "truncated axis", 2, "A bar chart starts at 95, so 96 looks far smaller than 98. What is wrong?", "The axis does not start at zero", "There are too few colours", "The bars are too wide", "The title is too short"),
        ],
    ),
    "scikit_learn": (
        "overfitting|train-test split|cross-validation|random forest|logistic regression|data leakage",
        [
            "Overfitting means a model does well on training data but poorly on new data.",
            "A model must be tested on data it did not see during training.",
            "Fitting a scaler on all the data before the split is data leakage.",
        ],
        [
            (1, "train-test split", 1, "Why keep a separate test set?", "To check the model on data it has not seen", "To make training slower", "To store backups", "To remove columns"),
            (2, "overfitting", 0, "Training accuracy is 99% and test accuracy is 62%. What is this?", "Overfitting", "Underfitting", "A perfect model", "A sorting mistake"),
            (3, "data leakage", 2, "You scale all rows, then split them into training and test sets. What is the problem?", "Data leakage from the test set", "The model trains too fast", "Scaling deletes rows", "There is no problem"),
        ],
    ),
    "deep_learning": (
        "gradient descent|backpropagation|activation function|dropout|learning rate|epoch",
        [
            "Backpropagation works out how much each weight added to the error.",
            "A learning rate that is too high makes the loss jump around or grow.",
            "Without an activation function, stacked layers act like one linear layer.",
        ],
        [
            (1, "backpropagation", 0, "What does backpropagation calculate?", "How each weight affects the error", "The number of images", "The file size", "The screen colour"),
            (2, "learning rate", 1, "The loss jumps up and down and then grows. What do you try first?", "A lower learning rate", "A higher learning rate", "Fewer labels", "A bigger screen"),
            (3, "activation function", 2, "You stack ten linear layers with nothing between them. What can the network learn?", "Only what one linear layer can", "Any shape at all", "Nothing", "Ten times more than one layer"),
        ],
    ),
    "nlp_llms": (
        "tokenization|word embedding|retrieval-augmented generation|hallucination|context window|prompt injection",
        [
            "Tokenization splits text into the small pieces a language model reads.",
            "Word embeddings place words with similar meanings close together.",
            "Retrieval-augmented generation gives the model trusted documents to answer from, which reduces hallucination.",
        ],
        [
            (1, "tokenization", 0, "What does tokenization do?", "Splits text into small pieces", "Translates text", "Deletes punctuation only", "Encrypts text"),
            (2, "word embedding", 1, "In a good word embedding, which pair is closest?", "king and queen", "king and carrot", "queen and Tuesday", "carrot and gravity"),
            (3, "retrieval-augmented generation", 2, "A chatbot invents college rules. What helps most?", "Give it the real rules to answer from", "Ask it to write longer answers", "Raise the randomness", "Remove the question"),
        ],
    ),
    "docker": (
        "dockerfile|container image|docker volume|port mapping|image layer",
        [
            "An image is the read-only template, and a container is a running copy of it.",
            "A Docker volume keeps data after the container is removed.",
            "Docker reuses an image layer until something it depends on changes, so copy the dependency list before the code.",
        ],
        [
            (1, "container image", 0, "What is the difference between an image and a container?", "A container is a running copy of an image", "They are the same thing", "An image is a running copy of a container", "A container is a photo"),
            (2, "docker volume", 1, "The database loses its data whenever its container is replaced. What do you add?", "A volume", "A second port", "A longer name", "Another image tag"),
            (3, "image layer", 2, "Every code change reinstalls all dependencies during the build. What is the fix?", "Copy the dependency list and install before copying the code", "Copy the code first", "Delete the Dockerfile", "Use a bigger base image"),
        ],
    ),
    "ci_cd": (
        "continuous integration|continuous deployment|build pipeline|rollback|build artifact",
        [
            "Continuous integration builds and tests every change soon after it is pushed.",
            "A pipeline stops at the first failed step, so broken code does not reach users.",
            "Building one artifact and using it everywhere means production runs exactly what was tested.",
        ],
        [
            (1, "continuous integration", 0, "What does continuous integration do on every push?", "Builds and tests the change", "Emails every user", "Deletes old branches", "Writes the documentation"),
            (2, "build pipeline", 1, "The test step fails. What should the pipeline do next?", "Stop before deploying", "Deploy anyway", "Skip to the next project", "Delete the tests"),
            (3, "build artifact", 2, "Staging works but production, built again separately, breaks. What prevents this?", "Deploy the same artifact to both", "Build a third time", "Remove staging", "Turn off the tests"),
        ],
    ),
    "cloud_core": (
        "virtual machine|object storage|availability zone|auto scaling|least privilege|iam role",
        [
            "Object storage holds files such as images and backups.",
            "Running in two availability zones keeps a service up when one of them fails.",
            "Least privilege gives each user or program only the access it needs.",
        ],
        [
            (1, "object storage", 0, "Where should an app keep millions of uploaded photos?", "Object storage", "Source code", "An environment variable", "A log line"),
            (2, "availability zone", 1, "Why run servers in two availability zones?", "One can fail without stopping the service", "It makes code shorter", "It removes the need for backups", "It hides the servers"),
            (3, "least privilege", 2, "A program only reads one storage bucket. Which access should it have?", "Read access to that bucket", "Full administrator access", "Write access to every bucket", "The owner's password"),
        ],
    ),
    "kubernetes": (
        "pod|kubernetes deployment|kubernetes service|readiness probe|rolling update|replica",
        [
            "A pod is the smallest unit Kubernetes runs, and it holds one or more containers.",
            "A Kubernetes Service gives a group of pods one stable address.",
            "A readiness probe keeps traffic away from a pod until it can answer.",
        ],
        [
            (1, "pod", 0, "What is the smallest unit Kubernetes runs?", "A pod", "A cluster", "A region", "A browser tab"),
            (2, "kubernetes service", 1, "Pods come and go with new addresses. How do other apps reach them?", "Through a Service", "By guessing the address", "By restarting the cluster", "Through a text file"),
            (3, "readiness probe", 2, "Users see errors for ten seconds whenever a new pod starts. What is missing?", "A readiness probe", "A larger logo", "A second cluster", "More labels"),
        ],
    ),
    "observability": (
        "distributed trace|metrics|structured logs|alert fatigue|service level objective|percentile",
        [
            "A distributed trace follows one request through every service it touches.",
            "The 95th percentile shows the slow requests that an average hides.",
            "Alerts belong on problems users feel, because too many alerts get ignored.",
        ],
        [
            (1, "distributed trace", 0, "What follows one request through many services?", "A trace", "A logo", "A backup", "A password"),
            (2, "percentile", 1, "The average response is fine but some users complain. What do you look at?", "The 95th percentile", "The average again", "The number of servers", "The fastest request"),
            (3, "alert fatigue", 2, "The team ignores 200 alerts a day. What is the best change?", "Alert only on problems users feel", "Send 400 alerts", "Turn every log line into an alert", "Mute everything for good"),
        ],
    ),
    "mlops": (
        "data drift|model registry|model monitoring|feature store|shadow deployment",
        [
            "Data drift means live data no longer looks like the training data.",
            "A model registry records each model version with its data and results.",
            "A shadow deployment runs a new model on live traffic without using its answers.",
        ],
        [
            (1, "model registry", 1, "Where do you record each model version and its results?", "A model registry", "A chat message", "The page footer", "The recycle bin"),
            (2, "data drift", 0, "A model slowly gets worse though its code never changed. What is the likely cause?", "Data drift", "A faster server", "A new logo", "Too many tests"),
            (3, "shadow deployment", 2, "How do you try a new model on live traffic without risk to users?", "Run it in shadow and compare its answers", "Replace the old one at once", "Test it on the training data", "Turn off monitoring"),
        ],
    ),
    "product_metrics": (
        "retention rate|conversion rate|north star metric|vanity metric|cohort analysis",
        [
            "Retention rate is the share of users who come back after a set time.",
            "A vanity metric looks good but does not help anyone decide what to do.",
            "Cohort analysis compares groups of users who started at the same time.",
        ],
        [
            (1, "retention rate", 0, "200 people joined and 50 came back a month later. What is the retention rate?", "25%", "50%", "75%", "4%"),
            (2, "vanity metric", 1, "Which of these is most likely a vanity metric?", "Total downloads ever", "Weekly active users", "Paid renewals", "Users who finish a task"),
            (3, "cohort analysis", 2, "Did the March redesign make new users stay longer? What answers this best?", "Compare users who joined before and after March", "Count all users today", "Ask one user", "Look at total downloads"),
        ],
    ),
    "ab_testing": (
        "control group|random assignment|statistical power|sample size|peeking",
        [
            "Random assignment makes the two groups alike apart from the change being tested.",
            "Stopping a test as soon as it looks good makes false wins more likely.",
            "Finding a smaller effect needs a larger sample size.",
        ],
        [
            (1, "random assignment", 0, "Why are users placed in groups at random?", "So the groups differ only in the change", "To save storage", "To make the page load faster", "So everyone sees both versions"),
            (2, "peeking", 1, "You check a test every hour and stop at the first good result. What is the risk?", "A false win", "A slower page", "Too much data", "No risk at all"),
            (3, "sample size", 2, "You want to detect half as large an effect. What do you need?", "More users in the test", "Fewer users in the test", "One group only", "A new colour"),
        ],
    ),
    "etl_pipelines": (
        "data warehouse|batch job|data validation|schema change|backfill|upsert",
        [
            "ETL extracts data from sources, transforms it and loads it into a target.",
            "A job that can be run again without adding duplicates is safe to retry.",
            "Data validation at the start stops bad rows from reaching every later step.",
        ],
        [
            (1, "data warehouse", 0, "What do the letters in ETL stand for?", "Extract, transform, load", "Edit, test, launch", "Encrypt, transfer, lock", "Enter, type, leave"),
            (2, "upsert", 1, "A nightly load failed halfway and must run again. What avoids duplicate rows?", "An upsert on the row's key", "Plain inserts", "A second table with the same rows", "Running it three times"),
            (3, "data validation", 2, "Where is the cheapest place to catch negative ages?", "At the start of the pipeline", "In the final report", "In the users' complaints", "Nowhere"),
        ],
    ),
    "ux_research": (
        "wireframe|usability test|user interview|leading question|information architecture",
        [
            "A wireframe shows structure and content before colours and detail.",
            "In a usability test, people try real tasks while you watch without helping.",
            "A leading question pushes people towards the answer you hope for.",
        ],
        [
            (1, "wireframe", 0, "What is a wireframe for?", "Planning structure before visual detail", "Final colours", "Writing the database", "Measuring server speed"),
            (2, "usability test", 1, "Someone gets stuck during a usability test. What do you do?", "Watch and note where they are stuck", "Tell them where to click", "End the session at once", "Say it is their fault"),
            (3, "leading question", 2, "Which question avoids leading people?", "How did you find that task?", "You liked it, right?", "How great was the new menu?", "Don't you prefer the new page?"),
        ],
    ),
    "technical_writing": (
        "active voice|quick start|api reference|changelog|audience analysis",
        [
            "Good documentation starts from what the reader wants to do.",
            "Steps are easier to follow when each one holds a single action.",
            "A changelog tells readers what changed in each version.",
        ],
        [
            (1, "changelog", 2, "Where should readers find what changed in version 2?", "In the changelog", "In the logo", "In the licence", "In a private chat"),
            (2, "quick start", 1, "Which instruction is easiest to follow?", "One action in each numbered step", "Five actions in one sentence", "A paragraph with no order", "A picture of the office"),
            (3, "audience analysis", 0, "New users keep asking how to begin, though every function is documented. What is missing?", "A guide built around their first task", "A longer list of functions", "More version numbers", "Smaller text"),
        ],
    ),
    "agile_delivery": (
        "sprint|user story|pull request|retrospective|definition of done|product backlog",
        [
            "A small pull request is easier to review well than a large one.",
            "A retrospective is where the team decides how to work better next time.",
            "The definition of done lists what must be true before work counts as finished.",
        ],
        [
            (1, "retrospective", 1, "What is a retrospective for?", "Deciding how to work better next time", "Showing the product to customers", "Hiring new people", "Writing the budget"),
            (2, "pull request", 0, "Reviews keep missing bugs in 2,000-line pull requests. What helps most?", "Smaller pull requests", "Fewer reviewers", "Longer pull requests", "No reviews"),
            (3, "definition of done", 2, "A story is 'finished' but has no tests, and people disagree about it. What was missing?", "A shared definition of done", "A longer sprint", "A bigger backlog", "Another meeting room"),
        ],
    ),
}

# Python tasks: the student writes a function, and each try is compared with the one before.
_CODE_TASKS: list[dict[str, Any]] = [
    {"id": "code_python_1", "skill_id": "python", "difficulty": 1, "function": "count_passed", "focus": "len()",
     "text": "Write count_passed(marks). It returns how many marks in the list are 50 or more.",
     "starter": "def count_passed(marks):\n    ", "tests": [([[50, 49, 90]], 2), ([[]], 0), ([[10, 20]], 0), ([[50]], 1)],
     "steps": ["Start a counter at 0 before the loop.", "Add 1 to the counter when a mark is 50 or more.", "Return the counter after the loop ends."]},
    {"id": "code_python_2", "skill_id": "python", "difficulty": 2, "function": "word_counts", "focus": "dictionary",
     "text": "Write word_counts(words). It returns a dictionary with how many times each word appears.",
     "starter": "def word_counts(words):\n    ", "tests": [([["a", "b", "a"]], {"a": 2, "b": 1}), ([[]], {}), ([["x"]], {"x": 1})],
     "steps": ["Start with an empty dictionary.", "Use each word as a key.", "counts.get(word, 0) gives the count so far, or 0 for a new word."]},
    {"id": "code_python_3", "skill_id": "python", "difficulty": 3, "function": "top_student", "focus": "dictionary",
     "text": "Write top_student(marks). marks maps each name to a list of marks. Return the name with the highest average, and skip anyone with no marks.",
     "starter": "def top_student(marks):\n    ", "tests": [([{"Asha": [80, 90], "Ravi": [95]}], "Ravi"), ([{"Asha": [70], "Ravi": []}], "Asha"), ([{"A": [100, 0], "B": [60, 60]}], "B")],
     "steps": ["Keep the best name and the best average seen so far.", "Skip a name when its list is empty.", "The average is sum(values) / len(values)."]},
    {"id": "code_dsa_1", "skill_id": "dsa", "difficulty": 1, "function": "reverse_list", "focus": "stack",
     "text": "Write reverse_list(items). It returns a new list in the opposite order, without using reversed().",
     "starter": "def reverse_list(items):\n    ", "tests": [([[1, 2, 3]], [3, 2, 1]), ([[]], []), ([[7]], [7])],
     "steps": ["Start with an empty result list.", "Take the items from the end towards the start.", "Return the result after the loop ends."]},
    {"id": "code_dsa_2", "skill_id": "dsa", "difficulty": 2, "function": "is_balanced", "focus": "stack",
     "text": "Write is_balanced(text). It returns True when every ( has a matching ) in the right order.",
     "starter": "def is_balanced(text):\n    ", "tests": [(["(a)(b)"], True), (["(()"], False), ([")("], False), ([""], True)],
     "steps": ["Count how many brackets are open.", "The count must never go below 0.", "The count must be 0 at the end."]},
    {"id": "code_dsa_3", "skill_id": "dsa", "difficulty": 3, "function": "find_index", "focus": "binary search",
     "text": "Write find_index(items, target) using binary search on a sorted list. Return the position of target, or -1 if it is not there.",
     "starter": "def find_index(items, target):\n    ", "tests": [([[1, 3, 5, 7], 7], 3), ([[1, 3, 5, 7], 1], 0), ([[1, 3, 5], 4], -1), ([[], 1], -1)],
     "steps": ["Keep a low position and a high position.", "Look at the middle item and drop the half that cannot hold the target.", "Return -1 when low passes high."]},
]

# Seconds a prepared student needs, by difficulty. Response speed is judged against these.
BENCHMARK_SECONDS = {"choice": {1: 25, 2: 40, 3: 60}, "code": {1: 180, 2: 300, 3: 480}}


def _questions() -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for skill_id, (_, facts, items) in _NODES.items():
        for difficulty, focus, fact, text, right, *wrong in items:
            qid = f"q_{skill_id}_{difficulty}"
            out[qid] = {
                "id": qid, "kind": "choice", "skill_id": skill_id, "difficulty": difficulty, "focus": focus,
                "facts": [facts[fact]], "text": text, "answer": right, "wrong": wrong,
                "benchmark": BENCHMARK_SECONDS["choice"][difficulty],
            }
    for task in _CODE_TASKS:
        out[task["id"]] = {**task, "kind": "code", "facts": task["steps"], "wrong": [], "benchmark": BENCHMARK_SECONDS["code"][task["difficulty"]]}
    return out


QUESTIONS = _questions()
TERMS: dict[str, list[str]] = {sid: terms.split("|") for sid, (terms, _, _) in _NODES.items()}
FACTS: dict[str, list[str]] = {
    sid: facts + [step for task in _CODE_TASKS if task["skill_id"] == sid for step in task["steps"]]
    for sid, (_, facts, _) in _NODES.items()
}
