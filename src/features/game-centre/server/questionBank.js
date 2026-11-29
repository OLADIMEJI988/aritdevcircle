// Built-in rotation of daily challenges. Used whenever an admin has not
// scheduled a custom challenge for a given day.
//
// SERVER-SIDE DATA: `answer` is the index of the correct option. UI code must
// never import this file; it is only read by the backend layer.

const q = (text, options, answer, explanation) => ({ text, options, answer, explanation });

export const QUESTION_BANK = [
  {
    topic: 'Web',
    title: 'Web Fundamentals',
    description: 'How the web actually works: HTTP, HTML, CSS and DNS.',
    questions: [
      q('Which HTTP status code means "Not Found"?', ['200', '301', '404', '500'], 2, '404 means the server could not find the requested resource.'),
      q('What does CSS stand for?', ['Cascading Style Sheets', 'Computer Style Sheets', 'Creative Style System', 'Colorful Style Syntax'], 0, 'CSS = Cascading Style Sheets; it controls how HTML is presented.'),
      q('Which HTML element is intended for a block of main navigation links?', ['<aside>', '<nav>', '<footer>', '<article>'], 1, '<nav> marks a section of major navigation links.'),
      q('What does DNS do?', ['Encrypts web traffic', 'Translates domain names into IP addresses', 'Compresses images', 'Stores browser cookies'], 1, 'The Domain Name System maps names like example.com to IP addresses.'),
      q('Which HTTP method is conventionally used to fetch a resource without changing it?', ['POST', 'DELETE', 'GET', 'PUT'], 2, 'GET is "safe": it should only retrieve data.'),
    ],
  },
  {
    topic: 'JavaScript',
    title: 'JavaScript Essentials',
    description: 'Types, scope and the everyday array and JSON helpers.',
    questions: [
      q('What does `typeof null` return in JavaScript?', ['"null"', '"undefined"', '"object"', '"number"'], 2, 'A long-standing quirk: typeof null is "object".'),
      q('Which keyword declares a block-scoped variable that can be reassigned?', ['var', 'let', 'const', 'def'], 1, '`let` is block-scoped and reassignable; `const` cannot be reassigned.'),
      q('What does Array.prototype.map return?', ['A single combined value', 'The original array, modified in place', 'A new array of the callback results', 'undefined'], 2, 'map builds and returns a new array without mutating the original.'),
      q('What is the result of "5" + 3 in JavaScript?', ['8', '"53"', 'NaN', '"8"'], 1, 'With a string operand, + concatenates, so 3 becomes "3" and the result is "53".'),
      q('Which method turns a JSON string into a JavaScript value?', ['JSON.stringify', 'JSON.decode', 'JSON.object', 'JSON.parse'], 3, 'JSON.parse reads JSON text; JSON.stringify does the reverse.'),
    ],
  },
  {
    topic: 'Dev Tools',
    title: 'Git & Dev Workflow',
    description: 'The Git commands and collaboration habits every developer uses.',
    questions: [
      q('Which command creates a local copy of a remote repository?', ['git clone', 'git copy', 'git fork', 'git fetch-all'], 0, 'git clone downloads a repository and its history.'),
      q('What does `git commit` do?', ['Uploads changes to the remote', 'Records staged changes as a snapshot in local history', 'Discards local changes', 'Merges two branches'], 1, 'A commit saves the staged snapshot locally; push sends it to the remote.'),
      q('What is a pull request mainly used for?', ['Downloading dependencies', 'Deploying straight to production', 'Proposing and reviewing changes before merging', 'Backing up a repository'], 2, 'A pull request opens a discussion and review before code is merged.'),
      q('Which file tells Git which paths not to track?', ['.gitkeep', '.gitignore', '.gitconfig', '.gitmodules'], 1, '.gitignore lists files and patterns Git should ignore.'),
      q('Which command shows modified and staged files in your working directory?', ['git log', 'git remote', 'git stash', 'git status'], 3, 'git status summarises the state of your working tree and index.'),
    ],
  },
  {
    topic: 'Cloud',
    title: 'Cloud & Networking',
    description: 'Core cloud and internet concepts behind modern apps.',
    questions: [
      q('What does IaaS stand for?', ['Infrastructure as a Service', 'Integration as a Server', 'Internet as a Service', 'Interface as a System'], 0, 'IaaS rents virtualised computing resources such as servers and storage.'),
      q('Which protocol is used to browse websites securely?', ['FTP', 'Telnet', 'SMTP', 'HTTPS'], 3, 'HTTPS is HTTP over TLS, encrypting traffic between browser and server.'),
      q('What is an IP address used for?', ['Identifying a device or interface on a network', 'Encrypting passwords', 'Naming a website', 'Measuring internet speed'], 0, 'IP addresses let packets be routed to the right network interface.'),
      q('Which AWS service is designed for object storage?', ['EC2', 'S3', 'RDS', 'Lambda'], 1, 'Amazon S3 stores objects (files) in buckets.'),
      q('What is a CDN primarily used for?', ['Writing database queries', 'Compiling code faster', 'Serving content from servers closer to users', 'Managing passwords'], 2, 'A Content Delivery Network caches content near users to cut latency.'),
    ],
  },
  {
    topic: 'Security',
    title: 'Cybersecurity Basics',
    description: 'Stay safe online: the threats and defences every techie should know.',
    questions: [
      q('What is phishing?', ['Overloading a server with traffic', 'Tricking people into revealing sensitive information', 'Encrypting files for ransom', 'Scanning for open ports'], 1, 'Phishing uses fake messages or sites to steal credentials or data.'),
      q('What does multi-factor authentication (MFA) add?', ['A faster login', 'Automatic password resets', 'More than one proof of identity', 'A longer username'], 2, 'MFA combines factors such as a password plus a code or device.'),
      q('Which is the best password practice?', ['Reuse one memorable password everywhere', 'A long, unique passphrase per account in a password manager', 'Use your birthday', 'Add "123" to the end of a word'], 1, 'Unique, long secrets stored in a manager limit damage from breaches.'),
      q('What is SQL injection?', ['Flooding a site with requests', 'Intercepting Wi-Fi traffic', 'Inserting malicious SQL through input to manipulate a database', 'Guessing passwords'], 2, 'Unsanitised input can alter queries; use parameterised queries to prevent it.'),
      q('What does TLS (the "S" in HTTPS) provide?', ['Encryption of data in transit', 'Faster downloads', 'Free hosting', 'Spam filtering'], 0, 'TLS encrypts and authenticates the connection between client and server.'),
    ],
  },
  {
    topic: 'Data',
    title: 'Data & Databases',
    description: 'SQL, keys, joins and picking the right kind of database.',
    questions: [
      q('What does SQL stand for?', ['Simple Question Language', 'Structured Query Language', 'Sequential Query Logic', 'Standard Queue Library'], 1, 'SQL = Structured Query Language, used to query relational databases.'),
      q('Which SQL clause filters rows?', ['ORDER BY', 'GROUP BY', 'WHERE', 'LIMIT'], 2, 'WHERE keeps only the rows that match a condition.'),
      q('What does a primary key do?', ['Encrypts a table', 'Uniquely identifies each row in a table', 'Sorts rows alphabetically', 'Links two databases'], 1, 'A primary key is a unique, non-null identifier for each row.'),
      q('Which of these is a NoSQL document database?', ['PostgreSQL', 'MySQL', 'SQLite', 'MongoDB'], 3, 'MongoDB stores JSON-like documents rather than relational tables.'),
      q('What does a SQL JOIN do?', ['Deletes duplicate rows', 'Combines rows from tables using a related column', 'Copies a table', 'Creates an index'], 1, 'JOIN merges rows from two or more tables based on matching columns.'),
    ],
  },
  {
    topic: 'AI',
    title: 'AI & Machine Learning',
    description: 'The vocabulary behind today\'s AI tools.',
    questions: [
      q('What does LLM stand for?', ['Large Language Model', 'Linear Learning Method', 'Logical Layer Module', 'Long Loop Memory'], 0, 'LLMs are large neural networks trained on text to generate language.'),
      q('In AI, what is a "prompt"?', ['A model\'s training dataset', 'The input instruction or context given to a model', 'A type of GPU', 'An error message'], 1, 'The prompt is the text you give a model to steer its response.'),
      q('What is training data?', ['Examples a model learns patterns from', 'The model\'s final answers', 'Hardware logs', 'User passwords'], 0, 'Models adjust their parameters by learning from training examples.'),
      q('What is "overfitting"?', ['A model that is too small', 'Training that finishes too quickly', 'A model that memorises training data, including noise, and generalises poorly', 'Using too many GPUs'], 2, 'Overfit models score well on training data but poorly on new data.'),
      q('What is an AI "hallucination"?', ['A slow response', 'Confident-sounding output that is false or unsupported', 'A graphics glitch', 'A security exploit'], 1, 'Generative models can state incorrect things fluently, so verify important claims.'),
    ],
  },
  {
    topic: 'Product',
    title: 'Product & UX',
    description: 'Product thinking and design terms used on every team.',
    questions: [
      q('What does UX stand for?', ['User Experience', 'Universal Exchange', 'Unified Execution', 'User Extension'], 0, 'UX is the overall experience a person has using a product.'),
      q('What is an MVP?', ['Most Valuable Player', 'Maximum Viable Platform', 'Minimum Viable Product', 'Main Visual Prototype'], 2, 'An MVP is the simplest version that delivers core value and lets you learn.'),
      q('What is a wireframe?', ['A finished visual design', 'A low-fidelity layout blueprint of a screen', 'A database diagram', 'A network cable'], 1, 'Wireframes show structure and layout before visual styling.'),
      q('What does A/B testing compare?', ['Two versions to see which performs better', 'Two programming languages', 'Two servers', 'Two team members'], 0, 'A/B tests expose users to variants and measure the difference in outcomes.'),
      q('A user story is typically written as:', ['"Fix bug #42"', '"As a [user], I want [goal] so that [benefit]"', '"Version 2.0 release notes"', '"Monthly revenue report"'], 1, 'The classic format captures who wants what, and why.'),
    ],
  },
  {
    topic: 'Computing',
    title: 'Computing Fundamentals',
    description: 'Hardware, memory and the building blocks of software.',
    questions: [
      q('What does CPU stand for?', ['Central Processing Unit', 'Computer Power Utility', 'Core Program Unit', 'Central Peripheral Usage'], 0, 'The CPU executes program instructions.'),
      q('Which of these is volatile memory (loses its data without power)?', ['SSD', 'HDD', 'RAM', 'USB flash drive'], 2, 'RAM only holds data while powered; SSDs and HDDs persist it.'),
      q('How many bits are in a byte?', ['4', '8', '16', '32'], 1, 'A byte is 8 bits.'),
      q('Which OS kernel was created by Linus Torvalds?', ['Linux', 'Windows NT', 'Darwin', 'FreeBSD'], 0, 'Linux began in 1991 as a personal project by Linus Torvalds.'),
      q('What does API stand for?', ['Applied Program Integration', 'Automated Process Input', 'Application Programming Interface', 'Advanced Protocol Index'], 2, 'An API defines how software components talk to each other.'),
    ],
  },
  {
    topic: 'Engineering',
    title: 'Engineering Practices',
    description: 'How good teams build, test and ship software.',
    questions: [
      q('What does the DRY principle stand for?', ['Do Repeat Yourself', 'Don\'t Repeat Yourself', 'Debug, Run, Yield', 'Data Reuse Yearly'], 1, 'DRY encourages a single source of truth instead of duplicated logic.'),
      q('What is the main purpose of a unit test?', ['Check a small, isolated piece of code behaves as expected', 'Measure server uptime', 'Design the UI', 'Review team performance'], 0, 'Unit tests verify individual functions or modules in isolation.'),
      q('What does CI/CD stand for?', ['Code Inspection / Code Deletion', 'Continuous Integration / Continuous Delivery', 'Central Index / Central Database', 'Client Input / Client Display'], 1, 'CI/CD automates building, testing and releasing software.'),
      q('Which is a key benefit of code review?', ['Removes the need for testing', 'Catches bugs and shares knowledge before merge', 'Makes code run faster automatically', 'Replaces documentation'], 1, 'Reviews improve quality and spread understanding across the team.'),
      q('In Agile, what is a sprint?', ['A race to finish all work', 'A fixed, short time-boxed iteration', 'A type of meeting room', 'A bug-fix release'], 1, 'Sprints are time-boxed cycles, usually one to four weeks.'),
    ],
  },
  {
    topic: 'Frontend',
    title: 'Frontend & React',
    description: 'Components, state and responsive layouts.',
    questions: [
      q('Which React hook adds local state to a function component?', ['useEffect', 'useRef', 'useMemo', 'useState'], 3, 'useState returns the current value and a setter.'),
      q('What does JSX stand for?', ['JavaScript XML', 'Java Syntax Extension', 'JSON Extra', 'JavaScript Index'], 0, 'JSX is a syntax extension that lets you write markup inside JavaScript.'),
      q('What is the virtual DOM?', ['A browser plugin', 'A lightweight in-memory representation used to compute efficient UI updates', 'A CSS framework', 'A database'], 1, 'React diffs virtual trees to update only what changed in the real DOM.'),
      q('What does "responsive design" mean?', ['The site replies to emails', 'Layouts adapt to different screen sizes', 'Pages load instantly', 'Colours change daily'], 1, 'Responsive layouts adjust to phones, tablets and desktops.'),
      q('Which CSS declaration turns an element into a flex container?', ['position: flex', 'display: flex', 'flex: container', 'layout: flex'], 1, '`display: flex` enables Flexbox layout for the element\'s children.'),
    ],
  },
  {
    topic: 'Programming',
    title: 'Programming Concepts',
    description: 'Language-agnostic ideas every programmer should know.',
    questions: [
      q('Which keyword defines a function in Python?', ['func', 'function', 'def', 'fn'], 2, 'Python functions start with `def`.'),
      q('Which data structure follows Last-In, First-Out (LIFO)?', ['Queue', 'Stack', 'Array', 'Graph'], 1, 'In a stack, the most recently added item is removed first.'),
      q('What does O(1) time complexity mean?', ['Runs in constant time regardless of input size', 'Runs once per element', 'Always takes one second', 'Cannot be computed'], 0, 'O(1) means the work does not grow with input size.'),
      q('What is recursion?', ['A loop that never ends', 'A function that calls itself on smaller subproblems', 'Running code on many machines', 'Compiling code twice'], 1, 'Recursive functions solve a problem by reducing it to smaller versions of itself.'),
      q('Which Python type is immutable?', ['list', 'dict', 'set', 'tuple'], 3, 'Tuples cannot be changed after creation; lists, dicts and sets can.'),
    ],
  },
  {
    topic: 'APIs',
    title: 'APIs & Integrations',
    description: 'How apps and services talk to each other.',
    questions: [
      q('What does REST stand for?', ['Representational State Transfer', 'Remote Execution Standard Test', 'Reliable Server Transport', 'Resource Entry Syntax Table'], 0, 'REST is an architectural style for networked APIs built on HTTP.'),
      q('Which format do most web APIs use to exchange data?', ['JSON', 'JPEG', 'MP3', 'EXE'], 0, 'JSON is lightweight, readable and supported everywhere.'),
      q('What does HTTP status 401 indicate?', ['Success', 'Server error', 'Unauthorised: authentication is required or failed', 'Redirect'], 2, '401 means the request lacks valid authentication credentials.'),
      q('What is an API key mainly used for?', ['Styling pages', 'Identifying and authorising the calling application', 'Compressing responses', 'Hosting files'], 1, 'API keys identify callers so providers can authorise and rate-limit them.'),
      q('What is a webhook?', ['A CSS technique', 'A type of database index', 'An HTTP callback a service sends when an event happens', 'A browser extension'], 2, 'Webhooks push event notifications to a URL you provide.'),
    ],
  },
];
