import type { FileDiff, ParseResult, ReviewPrompt } from './types';

/**
 * Review prompts, not secret detection.
 *
 * Every rule here is a pattern or a heuristic over text. It will miss real
 * secrets and it will flag harmless strings. The UI and the README say so, and
 * the exported note says so, because a reviewer who trusts this list instead of
 * reading the diff is worse off than one who never ran it.
 */

export interface SecretRule {
  id: string;
  label: string;
  detail: string;
  confidence: 'pattern' | 'heuristic';
  /** Global regex; group 1 (or group 0) holds the text to mask. */
  pattern: RegExp;
  /** Which capture group holds the sensitive value. */
  group: number;
}

const ASSIGNMENT_KEYS =
  'password|passwd|pwd|secret|api[_-]?key|apikey|access[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|token|credentials?';

const ENV_KEY =
  '[A-Za-z0-9_.-]*(?:secret|token|password|passwd|pwd|api[_-]?key|access[_-]?key|private[_-]?key|credentials?)[A-Za-z0-9_.-]*';

export const SECRET_RULES: SecretRule[] = [
  {
    id: 'private-key-block',
    label: 'Private key block',
    detail: 'A PEM private key header was added. This is a pattern match: confirm what the key is for and whether it belongs in the repository at all.',
    confidence: 'pattern',
    pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g,
    group: 0,
  },
  {
    id: 'aws-access-key-id',
    label: 'AWS access key id shape',
    detail: 'Matches the shape of an AWS access key id. The shape is shared with other identifiers, so check the line yourself.',
    confidence: 'pattern',
    pattern: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA)[0-9A-Z]{16}\b/g,
    group: 0,
  },
  {
    id: 'github-token',
    label: 'GitHub token shape',
    detail: 'Matches a GitHub personal access or app token prefix. If real, it should be revoked rather than deleted in a later commit.',
    confidence: 'pattern',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/g,
    group: 0,
  },
  {
    id: 'slack-token',
    label: 'Slack token shape',
    detail: 'Matches a Slack bot, user or app token prefix.',
    confidence: 'pattern',
    pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g,
    group: 0,
  },
  {
    id: 'google-api-key',
    label: 'Google API key shape',
    detail: 'Matches the 39-character Google API key shape. Check whether the key is restricted to a referrer or IP.',
    confidence: 'pattern',
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    group: 0,
  },
  {
    id: 'stripe-live-key',
    label: 'Stripe live key shape',
    detail: 'Matches a Stripe live secret or restricted key. A live key in a diff is worth stopping the review for.',
    confidence: 'pattern',
    pattern: /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/g,
    group: 0,
  },
  {
    id: 'jwt',
    label: 'JSON Web Token shape',
    detail: 'Three base64url segments. Often a test fixture, sometimes a live session token. Check the expiry and the audience.',
    confidence: 'pattern',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g,
    group: 0,
  },
  {
    id: 'credential-url',
    label: 'URL with credentials',
    detail: 'A URL carries a username and password. Check whether it is a placeholder and whether the host still accepts it.',
    confidence: 'pattern',
    pattern: /\b[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s:@/'"`]+:[^\s@/'"`]{3,}@[^\s/'"`]+/g,
    group: 0,
  },
  {
    id: 'bearer-token',
    label: 'Bearer token in a header',
    detail: 'An Authorization header with a long bearer value was added.',
    confidence: 'pattern',
    pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/g,
    group: 0,
  },
  {
    id: 'connection-string',
    label: 'Database connection string with credentials',
    detail: 'A database or broker URI with an inline password. Check whether it points at a shared or production host.',
    confidence: 'pattern',
    pattern: /\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|mariadb|redis|amqp|amqps|sqlserver):\/\/[^\s:@/]+:[^@\s/]+@[^\s'"`]+/g,
    group: 0,
  },
  {
    id: 'secret-assignment',
    label: 'Value assigned to a secret-looking name',
    detail: 'A name such as password, token or api_key is assigned a quoted literal. Placeholders and test values look the same, so read the line.',
    confidence: 'pattern',
    pattern: new RegExp(`\\b(?:${ASSIGNMENT_KEYS})\\b\\s*[:=]\\s*['"\`]([^'"\`\\s]{6,})['"\`]`, 'gi'),
    group: 1,
  },
  {
    id: 'secret-assignment-unquoted',
    label: 'Unquoted value on a secret-looking key',
    detail: 'An environment-style KEY=value line where the key reads like a credential. Placeholders, local defaults and real values look identical here.',
    confidence: 'pattern',
    pattern: new RegExp(`^\\s*(${ENV_KEY})\\s*=\\s*([^\\s#\'"]{8,})`, 'gi'),
    group: 2,
  },
  {
    id: 'entropy-token',
    label: 'Long random-looking string',
    detail: 'A long mixed-character token with high character entropy. This is the weakest rule here: it flags base64 blobs, hashes, minified data and ids as often as it flags secrets.',
    confidence: 'heuristic',
    pattern: /[A-Za-z0-9+/_-]{24,}/g,
    group: 0,
  },
];

export function shannonEntropy(value: string): number {
  if (value.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

const HEX_HASH = /^[0-9a-f]{32}$|^[0-9a-f]{40}$|^[0-9a-f]{64}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function looksHighEntropy(token: string): boolean {
  if (token.length < 24) return false;
  if (HEX_HASH.test(token) || UUID.test(token)) return false;
  if (!/[A-Za-z]/.test(token) || !/[0-9]/.test(token)) return false;
  return shannonEntropy(token) >= 4.3;
}

/** Replace the sensitive span with a short prefix and dots. Never returns the raw value. */
export function maskValue(value: string): string {
  if (value.length === 0) return '•••';
  const keep = value.length >= 8 ? 4 : Math.min(2, value.length);
  const dots = Math.max(3, Math.min(value.length - keep, 20));
  return `${value.slice(0, keep)}${'•'.repeat(dots)}`;
}

interface FileRule {
  id: string;
  label: string;
  detail: string;
  category: 'dependencies' | 'data' | 'behaviour' | 'process' | 'secrets';
  test: (file: FileDiff) => boolean;
}

export const FILE_RULES: FileRule[] = [
  {
    id: 'env-file',
    label: 'Environment file changed',
    detail: 'Environment files hold live configuration. Check every value here and whether the file belongs in version control at all.',
    category: 'secrets',
    test: (f) => /(^|\/)\.env(\.[\w-]+)?$/.test(f.path) || /\.env\.(local|production|prod|staging|dev)$/.test(f.path),
  },
  {
    id: 'dependency-lockfile',
    label: 'Dependency lockfile changed',
    detail: 'Lockfiles are generated. The review value is in the manifest and in what changed at the top of the tree, not in the diff noise.',
    category: 'dependencies',
    test: (f) =>
      /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|npm-shrinkwrap\.json|go\.sum|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|Pipfile\.lock)$/.test(
        f.path,
      ),
  },
  {
    id: 'dependency-manifest',
    label: 'Dependency manifest changed',
    detail: 'A dependency was added, removed or re-pinned. Check the version, the licence and whether the package name is the one intended.',
    category: 'dependencies',
    test: (f) =>
      /(^|\/)(package\.json|requirements[\w.-]*\.txt|pyproject\.toml|Pipfile|go\.mod|Cargo\.toml|Gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?|\.csproj)$/.test(
        f.path,
      ),
  },
  {
    id: 'ci-config',
    label: 'CI configuration changed',
    detail: 'Workflow files decide what runs with which credentials. Check triggers, permissions and every secret reference.',
    category: 'process',
    test: (f) =>
      /(^|\/)\.github\/workflows\//.test(f.path) ||
      /(^|\/)(\.gitlab-ci\.yml|Jenkinsfile|\.circleci\/config\.yml|azure-pipelines\.yml|\.travis\.yml|bitbucket-pipelines\.yml)$/.test(f.path),
  },
  {
    id: 'infrastructure',
    label: 'Infrastructure or container change',
    detail: 'This touches deployment configuration. Check whether it changes what is exposed or what runs as root.',
    category: 'process',
    test: (f) =>
      /\.tf$|\.tfvars$/.test(f.path) ||
      /(^|\/)(Dockerfile|docker-compose[\w.-]*\.ya?ml)$/.test(f.path) ||
      /(^|\/)(k8s|kubernetes|helm|charts|terraform)\//.test(f.path),
  },
  {
    id: 'auth-code',
    label: 'Authentication or authorisation code changed',
    detail: 'Login, session, token and permission code is where small changes cause large incidents. Read it slowly and check the tests.',
    category: 'behaviour',
    test: (f) =>
      !/(^|\/)(tests?|__tests__|spec)\//i.test(f.path) &&
      !/\.(test|spec)\.[a-z]+$/i.test(f.path) &&
      (/(^|\/)(auth|oauth|oauth2|login|session|sessions|permissions?|rbac|acl|aclz)(\/|\.|_|-)/i.test(f.path) ||
      /(^|\/)(middleware|guards?)\.(ts|js|py|go|rb|php)$/.test(f.path)),
  },
  {
    id: 'migration',
    label: 'Database schema or migration change',
    detail: 'Migrations are hard to undo once run against real data. Check reversibility and whether the change locks a large table.',
    category: 'data',
    test: (f) => /(^|\/)(migrations?|migrate|schema)\//.test(f.path) || /\.sql$/.test(f.path),
  },
  {
    id: 'tests-reduced',
    label: 'Tests removed or weakened',
    detail: 'More test lines were removed than added. Check that coverage did not quietly disappear with the behaviour it covered.',
    category: 'process',
    test: (f) => /(^|\/)(tests?|spec|__tests__)\/|\.(test|spec)\.[a-z]+$/i.test(f.path) && f.deletions > f.additions && f.deletions > 0,
  },
];

type SensitiveMatch = { rule: SecretRule; start: number; end: number };
type Span = { start: number; end: number };

/** Collect every occurrence first. Deduplicating prompts must never leave adjacent values unmasked. */
function findSensitiveMatches(text: string): SensitiveMatch[] {
  const matches: SensitiveMatch[] = [];
  for (const rule of SECRET_RULES) {
    const flags = [...new Set(rule.pattern.flags + 'gd')].join('');
    const re = new RegExp(rule.pattern.source, flags);
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      if (!match[0].length) { re.lastIndex++; continue; }
      const value = match[rule.group] ?? match[0];
      const span = match.indices?.[rule.group] ?? match.indices?.[0];
      if (!span || !value.length) continue;
      if (rule.id === 'entropy-token' && !looksHighEntropy(value)) continue;
      if (rule.id === 'secret-assignment-unquoted' && (/^[$<{(]|[();]/.test(value) || /^(?:changeme|placeholder|example|dummy|xxxx|todo|null|undefined|redacted)$/i.test(value))) continue;
      matches.push({ rule, start: span[0], end: span[1] });
    }
  }
  return matches;
}

function mergeSpans(matches: Span[]): Span[] {
  const spans: Span[] = [];
  for (const match of [...matches].sort((a,b)=>a.start-b.start || b.end-a.end)) {
    const last = spans.at(-1);
    if (last && match.start < last.end) last.end = Math.max(last.end,match.end);
    else spans.push({start:match.start,end:match.end});
  }
  return spans;
}

function renderMasked(text: string, spans: Span[], from=0, to=text.length, full=false): string {
  let result='', cursor=from;
  for(const span of spans) {
    if(span.end<=from || span.start>=to) continue;
    result += text.slice(cursor,Math.max(cursor,span.start));
    result += full ? '[redacted]' : maskValue(text.slice(span.start,span.end));
    cursor = Math.min(to,span.end);
  }
  return result+text.slice(cursor,to);
}

/** Redact recognized values in exported metadata too, including repeated or overlapping matches.
 * This is intentionally not a general secret scanner; callers must still review the result.
 */
export function redactKnown(text: string, full=false): string {
  return text.split(/\r?\n/).map(line=>renderMasked(line,mergeSpans(findSensitiveMatches(line)),0,line.length,full)).join('\n');
}

function truncateSnippet(text: string, start: number, end: number, spans: Span[]): { snippet: string; maskedChars: number } {
  const window = 40;
  const from = Math.max(0, start - window);
  const to = Math.min(text.length, end + window);
  return {
    snippet: `${from>0?'…':''}${renderMasked(text,spans,from,to)}${to<text.length?'…':''}`,
    maskedChars: Math.max(0,end-start),
  };
}

export interface ScanOptions {
  maxPrompts?: number;
}

export interface ScanResult {
  prompts: ReviewPrompt[];
  /** Prompts found beyond the display cap. Counted, not silently dropped. */
  omitted: number;
}

export function scanPrompts(result: ParseResult, options: ScanOptions = {}): ScanResult {
  const maxPrompts = options.maxPrompts ?? 400;
  const prompts: ReviewPrompt[] = [];
  let omitted = 0;

  const add = (prompt: ReviewPrompt) => {
    if (prompts.length >= maxPrompts) {
      omitted++;
      return;
    }
    prompts.push(prompt);
  };

  for (const file of result.files) {
    for (const rule of FILE_RULES) {
      let matches = false;
      try {
        matches = rule.test(file);
      } catch {
        matches = false;
      }
      if (!matches) continue;
      add({
        id: `${rule.id}::${file.path}`,
        ruleId: rule.id,
        kind: 'risk',
        confidence: 'heuristic',
        label: rule.label,
        detail: rule.detail,
        file: file.path,
        line: null,
        newLine: null,
        maskedSnippet: '',
        maskedChars: 0,
      });
    }

    if (file.isBinary) {
      add({
        id: `binary-file::${file.path}`,
        ruleId: 'binary-file',
        kind: 'risk',
        confidence: 'heuristic',
        label: 'Binary file changed',
        detail: 'A unified diff cannot show what changed inside a binary file. Open it yourself if it matters.',
        file: file.path,
        line: null,
        newLine: null,
        maskedSnippet: '',
        maskedChars: 0,
      });
    }

    if (file.status === 'mode-change' && file.oldMode && file.newMode) {
      add({
        id: `mode-change::${file.path}`,
        ruleId: 'mode-change',
        kind: 'risk',
        confidence: 'heuristic',
        label: `File mode changed ${file.oldMode} to ${file.newMode}`,
        detail: 'Mode changes can make a script executable or drop a permission bit. Check whether that was intended.',
        file: file.path,
        line: null,
        newLine: null,
        maskedSnippet: '',
        maskedChars: 0,
      });
    }

    if (file.isSubmodule) {
      add({
        id: `submodule::${file.path}`,
        ruleId: 'submodule',
        kind: 'risk',
        confidence: 'heuristic',
        label: 'Submodule pointer moved',
        detail: 'The diff shows a commit id, not the code inside the submodule. Review the submodule separately.',
        file: file.path,
        line: null,
        newLine: null,
        maskedSnippet: '',
        maskedChars: 0,
      });
    }

    for (const hunk of file.hunks) {
      for (const line of hunk.lines) {
        if (line.kind !== 'add') continue;
        const text = line.text;
        if (text.length === 0) continue;
        const matches = findSensitiveMatches(text);
        const spans = mergeSpans(matches);
        const takenSpans: Span[] = [];
        for(const {rule,start,end} of matches) {
          if (takenSpans.some(span=>start<span.end && end>span.start)) continue;
          takenSpans.push({start,end});
          const { snippet, maskedChars } = truncateSnippet(text,start,end,spans);
          add({
            id: `${rule.id}::${file.path}::${line.newNo ?? 0}::${start}`,
            ruleId: rule.id,
            kind: 'secret',
            confidence: rule.confidence,
            label: rule.label,
            detail: rule.detail,
            file: file.path,
            line: line.newNo,
            newLine: line.newNo,
            maskedSnippet: snippet,
            maskedChars,
          });
        }
      }
    }
  }

  return { prompts, omitted };
}

export function promptCounts(prompts: ReviewPrompt[]): { secrets: number; risks: number; heuristic: number } {
  let secrets = 0;
  let risks = 0;
  let heuristic = 0;
  for (const p of prompts) {
    if (p.kind === 'secret') secrets++;
    else risks++;
    if (p.confidence === 'heuristic') heuristic++;
  }
  return { secrets, risks, heuristic };
}
