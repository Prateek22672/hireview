"""
Resume parser — extracts text + structured fields from PDF / DOCX.

NO LLM calls by default. Cost: 0. Latency: ~50-300ms per resume.

Extraction strategy:
 1. Text extraction cascade: pdfplumber → PyPDF2 → docx (best-quality wins)
 2. Regex pass for unambiguous fields: email, phone, LinkedIn, GitHub, years
 3. Heuristic name detection from first ~10 lines
 4. Section-aware parsing: split on "Skills", "Experience", "Education" headers
    and only scan the relevant section for each field type
 5. Skill detection: ~250-keyword bank, matched against the Skills section
    plus full text. Case-insensitive, word-boundary anchored.

Used by:
 - Bulk-import flow (auto-fill name/email/phone instead of asking recruiter to type)
 - Interview question generation (resume_text fed to LLM for personalized questions)
"""
from __future__ import annotations
import io
import re
from dataclasses import dataclass, field, asdict
from typing import Optional, List


# ── Regexes ────────────────────────────────────────────────────────────────────
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(
    r"(?:\+?\d{1,3}[\s\-]?)?(?:\(?\d{3,5}\)?[\s\-]?)?\d{3,5}[\s\-]?\d{3,5}"
)
LINKEDIN_RE = re.compile(
    r"(?:https?://)?(?:www\.)?linkedin\.com/(?:in|pub)/[A-Za-z0-9\-_/]+",
    re.IGNORECASE,
)
GITHUB_RE = re.compile(
    r"(?:https?://)?(?:www\.)?github\.com/[A-Za-z0-9\-_]+",
    re.IGNORECASE,
)
URL_RE = re.compile(r"https?://[^\s)]+", re.IGNORECASE)
YEAR_RE = re.compile(r"\b(19|20)\d{2}\b")
DATE_RANGE_RE = re.compile(
    r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}",
    re.IGNORECASE,
)


# ── Skill keyword bank (extended ~250 items) ──────────────────────────────────
# Grouped logically; the parser does not use the groups directly — they're just
# for readability. Skills are matched case-insensitive with word boundaries.
COMMON_SKILLS = {
    # Languages
    "python", "java", "javascript", "typescript", "go", "golang", "rust", "c++", "c#", "kotlin", "swift",
    "ruby", "php", "scala", "r", "matlab", "sql", "bash", "shell", "perl", "haskell", "elixir", "clojure",
    "dart", "lua", "groovy", "f#", "objective-c", "vba",

    # Frontend
    "react", "vue", "angular", "next.js", "nextjs", "nuxt", "svelte", "sveltekit", "redux", "mobx", "zustand",
    "tailwind", "html", "css", "sass", "scss", "less", "bootstrap", "material-ui", "mui", "chakra",
    "styled-components", "emotion", "webpack", "vite", "rollup", "esbuild", "babel", "storybook",

    # Backend frameworks
    "node.js", "nodejs", "express", "nestjs", "fastapi", "django", "flask", "spring", "spring boot", ".net",
    "asp.net", "rails", "graphql", "rest", "grpc", "apollo", "prisma", "sequelize", "typeorm", "drizzle",
    "celery", "fastify", "koa", "hapi", "phoenix", "gin", "echo", "fiber",

    # Mobile
    "react native", "flutter", "swiftui", "jetpack compose", "android", "ios", "xamarin", "ionic", "cordova",

    # Data / ML
    "pandas", "numpy", "scipy", "pytorch", "tensorflow", "keras", "scikit-learn", "sklearn", "jax",
    "huggingface", "transformers", "langchain", "llamaindex", "openai", "anthropic", "spacy", "nltk",
    "spark", "hadoop", "hive", "presto", "trino", "flink",
    "airflow", "dagster", "prefect", "dbt", "tableau", "powerbi", "looker", "metabase", "superset",
    "jupyter", "databricks", "mlflow", "kubeflow", "ray", "polars",

    # Cloud / infra / DevOps
    "aws", "azure", "gcp", "google cloud", "alibaba cloud", "digitalocean", "linode", "heroku", "vercel",
    "netlify", "render", "fly.io", "cloudflare",
    "docker", "kubernetes", "k8s", "helm", "istio", "envoy", "consul", "vault", "nomad",
    "terraform", "pulumi", "cloudformation", "cdk", "ansible", "chef", "puppet", "saltstack",
    "jenkins", "github actions", "gitlab ci", "circleci", "travis", "buildkite", "argocd", "tekton",
    "prometheus", "grafana", "datadog", "new relic", "sentry", "splunk", "elk", "logstash", "kibana",
    "nginx", "haproxy", "traefik", "apache",

    # Databases
    "postgres", "postgresql", "mysql", "mariadb", "mongodb", "redis", "elasticsearch", "opensearch",
    "cassandra", "dynamodb", "cosmosdb", "firestore", "couchdb", "neo4j", "arangodb",
    "snowflake", "bigquery", "redshift", "clickhouse", "duckdb", "sqlite", "supabase", "planetscale",
    "vitess", "cockroachdb", "tidb",

    # Streaming / queues
    "kafka", "rabbitmq", "sqs", "sns", "pubsub", "kinesis", "nats", "pulsar",

    # Architecture / patterns
    "microservices", "monolith", "serverless", "event-driven", "cqrs", "ddd", "tdd", "bdd",
    "agile", "scrum", "kanban", "waterfall",

    # Testing
    "jest", "mocha", "chai", "pytest", "unittest", "junit", "selenium", "cypress", "playwright",
    "puppeteer", "k6", "locust", "vitest", "rspec",

    # Security
    "oauth", "oauth2", "jwt", "saml", "openid", "owasp", "tls", "ssl", "penetration testing",
    "pen test", "burpsuite", "metasploit", "wireshark", "nmap",

    # Misc / soft tech
    "git", "github", "gitlab", "bitbucket", "linux", "unix", "macos", "windows",
    "jira", "confluence", "notion", "slack", "figma", "miro",
}


# Common section headers we'll use to slice the resume into named regions.
SECTION_HEADERS = {
    "skills":     re.compile(r"^\s*(technical\s+skills|skills|expertise|technologies|tech\s+stack|core\s+competencies)\s*:?\s*$", re.IGNORECASE),
    "experience": re.compile(r"^\s*(experience|work\s+experience|professional\s+experience|employment(\s+history)?)\s*:?\s*$", re.IGNORECASE),
    "education":  re.compile(r"^\s*(education|academic\s+background|qualifications)\s*:?\s*$", re.IGNORECASE),
    "projects":   re.compile(r"^\s*(projects|personal\s+projects|side\s+projects)\s*:?\s*$", re.IGNORECASE),
    "summary":    re.compile(r"^\s*(summary|profile|objective|about(\s+me)?)\s*:?\s*$", re.IGNORECASE),
}


@dataclass
class ParsedResume:
    text: str = ""
    name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    linkedin: Optional[str] = None
    github: Optional[str] = None
    skills: List[str] = field(default_factory=list)
    experience_years: float = 0.0
    current_title: Optional[str] = None
    companies: List[str] = field(default_factory=list)
    education: Optional[str] = None
    char_count: int = 0
    parse_method: str = ""  # 'pdfplumber' | 'pypdf2' | 'docx' | 'text'

    def to_dict(self):
        return asdict(self)


# ── Text extraction cascade ────────────────────────────────────────────────────
# Why cascade? PyPDF2 ships in our requirements and is fast, but it's notoriously
# bad at multi-column / table layouts (which most modern resumes use). pdfplumber
# is dramatically better at those, but is optional — we try it first and fall back.
def _extract_pdf(data: bytes) -> tuple[str, str]:
    best = ""
    method = ""

    # 1) Try pdfplumber (best layout-awareness)
    try:
        import pdfplumber  # type: ignore
        text_parts = []
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            for page in pdf.pages:
                # x_tolerance helps merge nearby characters into proper words
                text_parts.append(page.extract_text(x_tolerance=2) or "")
        candidate = "\n".join(text_parts)
        if len(candidate.strip()) > 100:  # got something real
            best, method = candidate, "pdfplumber"
    except ImportError:
        pass
    except Exception as e:
        print(f"pdfplumber extract error: {e}")

    # 2) PyPDF2 fallback
    if not best:
        try:
            from PyPDF2 import PdfReader
            reader = PdfReader(io.BytesIO(data))
            best = "\n".join((p.extract_text() or "") for p in reader.pages)
            method = "pypdf2"
        except Exception as e:
            print(f"PyPDF2 extract error: {e}")

    return best, method or "pypdf2"


def _extract_docx(data: bytes) -> str:
    try:
        import docx  # type: ignore
        d = docx.Document(io.BytesIO(data))
        # Pull both paragraphs AND tables (resumes often hide skill lists in tables)
        paragraphs = [p.text for p in d.paragraphs]
        table_text = []
        for t in d.tables:
            for row in t.rows:
                for cell in row.cells:
                    if cell.text:
                        table_text.append(cell.text)
        return "\n".join(paragraphs + table_text)
    except ImportError:
        print("python-docx not installed; cannot parse .docx")
        return ""
    except Exception as e:
        print(f"DOCX extract error: {e}")
        return ""


def extract_text(filename: str, data: bytes) -> tuple[str, str]:
    lower = (filename or "").lower()
    if lower.endswith(".pdf"):
        return _extract_pdf(data)
    if lower.endswith(".docx") or lower.endswith(".doc"):
        return _extract_docx(data), "docx"
    try:
        return data.decode("utf-8", errors="ignore"), "text"
    except Exception:
        return "", "text"


# ── Section slicing ────────────────────────────────────────────────────────────
def _slice_sections(text: str) -> dict[str, str]:
    """
    Split the resume into sections keyed by canonical header name.
    Lines that aren't recognized as headers fall into the previous section.
    The implicit first section (before any header) is keyed as '_top'.
    """
    sections: dict[str, list[str]] = {"_top": []}
    current = "_top"
    for raw in text.splitlines():
        line = raw.strip()
        matched = False
        for key, pattern in SECTION_HEADERS.items():
            if pattern.match(line):
                current = key
                sections.setdefault(current, [])
                matched = True
                break
        if not matched:
            sections.setdefault(current, []).append(raw)
    return {k: "\n".join(v).strip() for k, v in sections.items()}


# ── Field extraction ───────────────────────────────────────────────────────────
def _extract_name(text: str, email: Optional[str]) -> Optional[str]:
    """
    Improved name extractor:
     - Scan first 10 non-empty lines (was 8)
     - Allow 2-5 words (Indian/Spanish full names commonly have 4-5)
     - Allow single-letter initials ("J." in "John J. Smith")
     - Filter section header words like "RESUME" / "CV" / "PROFILE"
     - Fallback: derive from email local-part
    """
    HEADER_BLOCKLIST = re.compile(
        r"^(curriculum\s+vitae|resume|cv|profile|contact|personal\s+details?|"
        r"summary|objective|about\s+me)\b",
        re.IGNORECASE,
    )

    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    for ln in lines[:10]:
        if EMAIL_RE.search(ln) or "http" in ln.lower() or "@" in ln:
            continue
        if HEADER_BLOCKLIST.match(ln):
            continue
        # Lines containing pipe / bullet / comma are usually contact lines
        if any(ch in ln for ch in ("|", "•", "·", ",")):
            continue
        words = ln.split()
        if not (2 <= len(words) <= 5):
            continue
        # Each word: starts with a letter, then letters / apostrophes / dots / hyphens
        # The 2+ char minimum was the bug truncating "Pava" — relax to allow initials
        ok = all(re.match(r"^[A-Za-z][A-Za-z'.\-]*$", w) for w in words)
        if not ok:
            continue
        # Skip 100%-uppercase long shouty lines (section headers in caps)
        if ln.isupper() and len(ln) > 25:
            continue
        # Reject if the whole line is one of: a degree, a job title, a city
        if re.search(r"\b(engineer|developer|manager|designer|analyst|consultant|director|"
                     r"university|college|institute|bachelor|master|phd|btech|mtech|mba|"
                     r"india|usa|uk|bangalore|hyderabad|mumbai|chennai|delhi|pune|"
                     r"singapore|london|new york|san francisco|berlin|toronto)\b",
                     ln, re.IGNORECASE):
            continue
        # Capitalize each word but preserve any all-caps initials (J., A.K.)
        return " ".join(
            w if (len(w) <= 2 and w.endswith(".")) else w.capitalize()
            for w in words
        )

    if email:
        local = email.split("@")[0]
        parts = re.split(r"[._\-]+", local)
        alpha_parts = [p for p in parts if p and p.isalpha()]
        if len(alpha_parts) >= 2:
            return " ".join(p.capitalize() for p in alpha_parts)
        if local.isalpha():
            return local.capitalize()
    return None


def _extract_phone(text: str) -> Optional[str]:
    contact_zone = ""
    for m in re.finditer(r"(phone|mobile|tel|contact|cell)\s*[:\-]?\s*([^\n]+)", text, re.IGNORECASE):
        contact_zone += " " + m.group(2)
    candidates = PHONE_RE.findall(contact_zone) + PHONE_RE.findall(text)
    for c in candidates:
        digits = re.sub(r"\D", "", c)
        if 10 <= len(digits) <= 15:
            return c.strip()
    return None


def _extract_experience_years(text: str) -> float:
    # 1) Explicit phrasing
    m = re.search(r"(\d{1,2})\+?\s+years?\s+(?:of\s+)?(?:experience|exp)\b", text, re.IGNORECASE)
    if m:
        return float(m.group(1))
    # 2) Year-range heuristic
    years = [int(y) for y in YEAR_RE.findall(text)]
    if len(years) >= 2:
        span = max(years) - min(years)
        if 0 < span < 50:
            return float(span)
    return 0.0


def _extract_skills(text: str, sections: dict[str, str]) -> List[str]:
    """
    Section-aware skill detection.
     - Match against the dedicated "Skills" section if found (heavier weight)
     - Then match against the full text (catches skills mentioned in experience)
    """
    found = set()
    skills_section = sections.get("skills", "")
    haystacks = [skills_section, text]
    for hay in haystacks:
        lower = hay.lower()
        for skill in COMMON_SKILLS:
            pattern = r"(?<![A-Za-z0-9])" + re.escape(skill) + r"(?![A-Za-z0-9])"
            if re.search(pattern, lower):
                found.add(skill)

    # Display normalisation
    pretty = {
        "javascript": "JavaScript", "typescript": "TypeScript", "nodejs": "Node.js",
        "node.js": "Node.js", "nextjs": "Next.js", "next.js": "Next.js",
        "postgresql": "PostgreSQL", "postgres": "PostgreSQL", "k8s": "Kubernetes",
        "aws": "AWS", "gcp": "GCP", "sql": "SQL", "html": "HTML", "css": "CSS",
        "rest": "REST", "grpc": "gRPC", "graphql": "GraphQL", "ci": "CI",
        ".net": ".NET", "asp.net": "ASP.NET", "react native": "React Native",
        "spring boot": "Spring Boot", "github actions": "GitHub Actions",
        "gitlab ci": "GitLab CI", "google cloud": "GCP", "scikit-learn": "scikit-learn",
        "huggingface": "Hugging Face", "openai": "OpenAI", "langchain": "LangChain",
        "llamaindex": "LlamaIndex", "elasticsearch": "Elasticsearch",
        "opensearch": "OpenSearch", "clickhouse": "ClickHouse", "duckdb": "DuckDB",
        "supabase": "Supabase", "planetscale": "PlanetScale", "vitess": "Vitess",
        "cockroachdb": "CockroachDB", "tidb": "TiDB", "kafka": "Kafka",
        "rabbitmq": "RabbitMQ", "kubernetes": "Kubernetes", "docker": "Docker",
        "terraform": "Terraform", "ansible": "Ansible", "jenkins": "Jenkins",
        "prometheus": "Prometheus", "grafana": "Grafana", "datadog": "Datadog",
        "sentry": "Sentry", "nginx": "Nginx", "redis": "Redis", "mongodb": "MongoDB",
        "mysql": "MySQL", "mariadb": "MariaDB", "dynamodb": "DynamoDB",
        "snowflake": "Snowflake", "bigquery": "BigQuery", "redshift": "Redshift",
        "tableau": "Tableau", "powerbi": "Power BI", "looker": "Looker",
        "metabase": "Metabase", "superset": "Superset", "databricks": "Databricks",
        "mlflow": "MLflow", "kubeflow": "Kubeflow", "pytorch": "PyTorch",
        "tensorflow": "TensorFlow", "scipy": "SciPy", "numpy": "NumPy",
        "pandas": "pandas", "polars": "Polars", "spark": "Spark",
        "hadoop": "Hadoop", "airflow": "Airflow", "dbt": "dbt", "jest": "Jest",
        "pytest": "pytest", "junit": "JUnit", "selenium": "Selenium",
        "cypress": "Cypress", "playwright": "Playwright", "puppeteer": "Puppeteer",
    }
    return sorted({pretty.get(s, s.title()) for s in found})


def _extract_companies(experience_text: str) -> List[str]:
    """
    Heuristic company extraction from the Experience section.
    Looks for lines like "Company Name | Senior Engineer | Jan 2022 - Present"
    or "Senior Engineer at Stripe (2022-2024)".
    """
    if not experience_text:
        return []
    companies = []
    # Pattern 1: "<Company> | <Title> | <Date>"
    for ln in experience_text.splitlines():
        if "|" in ln and len(ln.split("|")) >= 2:
            first = ln.split("|")[0].strip()
            if 2 <= len(first.split()) <= 6 and not EMAIL_RE.search(first):
                # filter section headers + dates
                if not re.search(r"\d{4}", first):
                    companies.append(first)
    # Pattern 2: " at <Company>"
    for m in re.finditer(r"\bat\s+([A-Z][A-Za-z&\.\-\s]{2,40})(?:[,\n\(]|$)", experience_text):
        c = m.group(1).strip().rstrip(",.")
        if 2 <= len(c.split()) <= 5 or len(c) >= 3:
            companies.append(c)
    # Dedupe preserving order
    seen = set()
    out = []
    for c in companies:
        k = c.lower()
        if k not in seen:
            seen.add(k)
            out.append(c)
    return out[:8]


def _extract_current_title(text: str, experience: str) -> Optional[str]:
    """Heuristic: the first job title appearing near the top of Experience."""
    TITLES_RE = re.compile(
        r"\b(senior\s+|sr\.?\s+|lead\s+|principal\s+|staff\s+|junior\s+|jr\.?\s+)?"
        r"(software\s+engineer|backend\s+engineer|frontend\s+engineer|fullstack\s+engineer|"
        r"full[\s\-]stack\s+engineer|data\s+engineer|data\s+scientist|ml\s+engineer|"
        r"machine\s+learning\s+engineer|devops\s+engineer|site\s+reliability\s+engineer|"
        r"product\s+manager|engineering\s+manager|tech\s+lead|architect|developer|"
        r"sde|sre|qa\s+engineer|test\s+engineer|consultant|analyst|designer)\b",
        re.IGNORECASE,
    )
    hay = experience or text[:1500]
    m = TITLES_RE.search(hay)
    if not m:
        return None
    return " ".join(w.capitalize() for w in m.group(0).split())


def _extract_education(education_text: str, full_text: str) -> Optional[str]:
    """Pull the highest-looking degree mentioned in Education."""
    DEGREE_RE = re.compile(
        r"\b(ph\.?d|doctorate|m\.?s\.?c?|master(?:'s)?|m\.?tech|m\.?b\.?a|"
        r"b\.?s\.?c?|bachelor(?:'s)?|b\.?tech|b\.?e\.?|associate|diploma)\b"
        r"(?:[^.\n]{0,80})",
        re.IGNORECASE,
    )
    hay = education_text or full_text
    matches = DEGREE_RE.findall(hay)
    if not matches:
        # Find a full degree line
        m = DEGREE_RE.search(hay)
        if m:
            return m.group(0).strip()
        return None
    # Get the first full match (return the entire match string)
    m = DEGREE_RE.search(hay)
    return m.group(0).strip() if m else None


# ── Public entry point ────────────────────────────────────────────────────────
def parse_resume(filename: str, data: bytes) -> ParsedResume:
    text, method = extract_text(filename, data)
    if not text:
        return ParsedResume(parse_method=method)

    sections = _slice_sections(text)

    email_match = EMAIL_RE.search(text)
    email = email_match.group(0).lower() if email_match else None

    name = _extract_name(text, email)
    phone = _extract_phone(text)
    linkedin_match = LINKEDIN_RE.search(text)
    linkedin = linkedin_match.group(0) if linkedin_match else None
    github_match = GITHUB_RE.search(text)
    github = github_match.group(0) if github_match else None

    skills = _extract_skills(text, sections)
    years = _extract_experience_years(text)
    title = _extract_current_title(text, sections.get("experience", ""))
    companies = _extract_companies(sections.get("experience", ""))
    education = _extract_education(sections.get("education", ""), text)

    return ParsedResume(
        text=text.strip(),
        name=name,
        email=email,
        phone=phone,
        linkedin=linkedin,
        github=github,
        skills=skills,
        experience_years=years,
        current_title=title,
        companies=companies,
        education=education,
        char_count=len(text),
        parse_method=method,
    )
