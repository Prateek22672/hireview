/**
 * STT auto-correct for tech vocabulary.
 *
 * The browser's SpeechRecognition is general-purpose. It badly mishears tech terms:
 *   "containerizing"  -> "contamination"
 *   "Kubernetes"      -> "communities" / "Cube fern eight"
 *   "PostgreSQL"      -> "post-grass equal"
 *   "FastAPI"         -> "fast happy"
 *
 * This pass runs over the recognized transcript before submit and replaces common
 * mishearings with the correct tech vocabulary using a hand-curated map plus a
 * fuzzy fallback. No external service / library needed.
 *
 * Recruiter / candidate can toggle it on/off — once we're confident we'll default
 * it to ON.
 */

// Hand-curated mishearing -> canonical-term map. Bidirectional NOT needed —
// we only replace recognized junk with intended tech terms.
// Patterns are case-insensitive whole-word matches.
//
// HOW TO READ: comments document the literal thing the browser transcribes
// (e.g. "monster" for MERN). When you spot a new mishearing in a real
// transcript, add it here.
const MISHEARING_MAP: Array<[RegExp, string]> = [
  // Stack acronyms — these are the worst offenders for STT
  [/\b(monster|mister|mountain)(\s+stack)?\b/gi, 'MERN stack'],
  [/\bmern\b/gi, 'MERN'],
  [/\bmean\s+stack\b/gi, 'MEAN stack'],
  [/\blamp\s+stack\b/gi, 'LAMP stack'],
  [/\bfull\s+stack\b/gi, 'full-stack'],
  [/\b(?:fool|full)\s+(?:tag|tech|stuck)\s+(?:developer|engineer)\b/gi, 'full-stack engineer'],
  [/\bback\s+end\b/gi, 'backend'],
  [/\bfront\s+end\b/gi, 'frontend'],

  // Common verb mishearings around dev work
  [/\b(?:i'?ve|i\s+have)\s+(?:been\s+)?(?:bridge|bridged|bridging|bridge\s+in)\b/gi, "I've worked on"],
  [/\b(?:doctor|dock\s+her|docker?)\s+contain(?:s|ers)?\b/gi, 'Docker containers'],
  [/\bdoctor\b(?=\s+(?:image|file|container|hub|compose|swarm))/gi, 'Docker'],
  [/\bdoctor\s+development\b/gi, 'Docker development'],
  [/\b(?:i\s+am|i'?m)\s+good\s+(?:in|at|with)\b/gi, "I'm experienced with"],
  [/\b(?:i\s+am|i'?m)\s+going\b(?=\s+(?:to|doctor|develop|dev))/gi, 'I am working'],
  [/\bdevelopment\s+container\b/gi, 'dev container'],


  // Container / orchestration
  [/\bcontamination(s|ed|ing)?\b/gi, 'containerization'],
  [/\bcontain (?:a|er) (?:rising|izing)\b/gi, 'containerizing'],
  [/\bcommunities\b/gi, 'Kubernetes'],
  [/\bcube (?:ern|er)?net(?:es|ies)?\b/gi, 'Kubernetes'],
  [/\bdocker (?:contain|contains)\b/gi, 'docker containers'],
  [/\bhell em\b/gi, 'helm'],

  // Databases
  [/\bpost\s*gres?\s*equal\b/gi, 'PostgreSQL'],
  [/\bpost\s*gress\b/gi, 'Postgres'],
  [/\bmaria the be\b/gi, 'MariaDB'],
  [/\bmongo\s*the\s*be\b/gi, 'MongoDB'],
  [/\bm\s*y\s*sequel\b/gi, 'MySQL'],
  [/\bsequel\s+server\b/gi, 'SQL Server'],
  [/\bse\s*key\s*well\b/gi, 'SQL'],
  [/\bno\s*sequel\b/gi, 'NoSQL'],
  [/\bdyna\s*mo\s*be\b/gi, 'DynamoDB'],
  [/\bredis(es)?\b/gi, 'Redis'],

  // Cloud
  [/\bess three\b/gi, 'S3'],
  [/\bee see two\b/gi, 'EC2'],
  [/\bee\s*kay\s*s\b/gi, 'EKS'],
  [/\bjeep e\b/gi, 'GCP'],
  [/\bcloud the\b/gi, 'cloud'],

  // Frameworks
  [/\bfast (api|happy)\b/gi, 'FastAPI'],
  [/\bdee\s*jango\b/gi, 'Django'],
  [/\breact (jay ess|js)\b/gi, 'React.js'],
  [/\b(express|expressed) j s\b/gi, 'Express.js'],
  [/\bnode\s*j\s*s\b/gi, 'Node.js'],
  [/\bnext j s\b/gi, 'Next.js'],
  [/\btype script\b/gi, 'TypeScript'],
  [/\bjava script\b/gi, 'JavaScript'],
  [/\bsprink boot\b/gi, 'Spring Boot'],

  // Languages
  [/\bsea (sharp|hash)\b/gi, 'C#'],
  [/\bsea plus plus\b/gi, 'C++'],
  [/\bgo\s*lang\b/gi, 'Go'],
  [/\brust language\b/gi, 'Rust'],
  [/\bcot\s*lin\b/gi, 'Kotlin'],

  // Patterns / arch
  [/\bmicro services\b/gi, 'microservices'],
  [/\bay pi i\b/gi, 'API'],
  [/\bgraph q l\b/gi, 'GraphQL'],
  [/\brest a p i s?\b/gi, 'REST APIs'],
  [/\bweb sockets?\b/gi, 'WebSockets'],
  [/\bo (?:auth|off)(?:[\s\-]?two)?\b/gi, 'OAuth2'],
  [/\bj w t (token)?\b/gi, 'JWT'],

  // CI / CD
  [/\bgit hub action(s)?\b/gi, 'GitHub Actions'],
  [/\bsea i sea d\b/gi, 'CI/CD'],
  [/\bbuild kite\b/gi, 'Buildkite'],

  // ML / AI
  [/\bpie torch\b/gi, 'PyTorch'],
  [/\btensor flow\b/gi, 'TensorFlow'],
  [/\bsigh kit learn\b/gi, 'scikit-learn'],
  [/\blink chain\b/gi, 'LangChain'],
  [/\blama index\b/gi, 'LlamaIndex'],
  [/\bee m beddings\b/gi, 'embeddings'],
  [/\bvector store(s)?\b/gi, 'vector store'],

  // Misc engineering
  [/\b(de|day)\s*v\s*ops\b/gi, 'DevOps'],
  [/\bessar e\b/gi, 'SRE'],
  [/\bload balance (er|ing)\b/gi, 'load balancer'],
  [/\b(sea|see) the en\b/gi, 'CDN'],
  [/\bjson web token\b/gi, 'JWT'],

  // Spelling normalisation (browser sometimes inserts spaces)
  [/\b(?:k\s*u\s*b\s*e\s*r\s*netes)\b/gi, 'Kubernetes'],
  [/\bf\s*ast\s*a\s*p\s*i\b/gi, 'FastAPI'],
]

// Sentence-boundary fixes — purely cosmetic. Replacements are strings except the
// last one, which captures groups and uppercases the leading letter.
const SENTENCE_FIX_MAP: Array<[RegExp, string]> = [
  [/\bi\b/g, 'I'],
  [/\s+([,.!?])/g, '$1'],
]
const CAPITALIZE_AFTER_PUNCT = /([.!?])\s*([a-z])/g

/**
 * Apply tech vocabulary corrections + light cosmetic fixes.
 * Returns the corrected text. If the toggle is off, just trims and returns the input.
 */
export function autocorrectTranscript(raw: string, enabled: boolean): string {
  if (!enabled) return raw.trim()
  let txt = raw.trim()
  for (const [pattern, replacement] of MISHEARING_MAP) {
    txt = txt.replace(pattern, replacement)
  }
  for (const [pattern, replacement] of SENTENCE_FIX_MAP) {
    txt = txt.replace(pattern, replacement)
  }
  txt = txt.replace(CAPITALIZE_AFTER_PUNCT, (_m, p: string, c: string) => `${p} ${c.toUpperCase()}`)
  if (txt && txt[0].match(/[a-z]/)) txt = txt[0].toUpperCase() + txt.slice(1)
  return txt
}
