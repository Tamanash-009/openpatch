import type { ChecklistItem, ParseResult, ReviewPrompt } from './types';

/**
 * The checklist mixes two kinds of item:
 *  - derived items, which exist because OpenPatch noticed something in the diff
 *  - standing items, which are the same for every review
 *
 * Ids are stable for the same diff so a tick survives a re-parse.
 */
export function buildChecklist(result: ParseResult, prompts: ReviewPrompt[]): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const secretPrompts = prompts.filter((p) => p.kind === 'secret');
  const patternPrompts = secretPrompts.filter((p) => p.confidence === 'pattern');
  const heuristicPrompts = secretPrompts.filter((p) => p.confidence === 'heuristic');
  const ruleIds = new Set(prompts.map((p) => p.ruleId));

  items.push({
    id: 'standing-read-prompts',
    label: 'Read every review prompt and decide it yourself',
    rationale:
      'Each prompt is a pattern match over text. It is a prompt to look, not a finding: some are harmless strings and the list is not exhaustive.',
    derived: false,
    promptIds: [],
    category: 'secrets',
  });

  if (patternPrompts.length > 0) {
    items.push({
      id: 'derived-secret-shapes',
      label: `Check ${patternPrompts.length} credential-pattern match${patternPrompts.length === 1 ? '' : 'es'}`,
      rationale: `${patternPrompts.length} credential-pattern match${patternPrompts.length === 1 ? '' : 'es'} on added lines. If any is real, rotate it: deleting it in a later commit does not revoke it.`,
      derived: true,
      promptIds: patternPrompts.map((p) => p.id),
      category: 'secrets',
    });
  }

  if (heuristicPrompts.length > 0) {
    items.push({
      id: 'derived-secret-heuristics',
      label: `Triage ${heuristicPrompts.length} high-entropy string${heuristicPrompts.length === 1 ? '' : 's'}`,
      rationale:
        'High-entropy strings are the noisiest rule here. Expect base64 blobs, hashes and minified data alongside anything real.',
      derived: true,
      promptIds: heuristicPrompts.map((p) => p.id),
      category: 'secrets',
    });
  }

  if (ruleIds.has('env-file')) {
    items.push({
      id: 'derived-env-file',
      label: 'Read the environment file change value by value',
      rationale:
        'Environment files mix placeholders and live configuration. Check each changed value and whether the file should be in the repository at all.',
      derived: true,
      promptIds: prompts.filter((p) => p.ruleId === 'env-file').map((p) => p.id),
      category: 'secrets',
    });
  }

  if (ruleIds.has('dependency-manifest') || ruleIds.has('dependency-lockfile')) {
    items.push({
      id: 'derived-dependencies',
      label: 'Check every dependency change and its lockfile',
      rationale:
        'A new package is code you will run. Check the name, the version, the maintainer and whether the lockfile moved with the manifest.',
      derived: true,
      promptIds: prompts.filter((p) => p.ruleId.startsWith('dependency')).map((p) => p.id),
      category: 'dependencies',
    });
  }

  if (ruleIds.has('ci-config')) {
    items.push({
      id: 'derived-ci',
      label: 'Check CI triggers, permissions and secret references',
      rationale:
        'A workflow change can run arbitrary code with repository credentials on the next push.',
      derived: true,
      promptIds: prompts.filter((p) => p.ruleId === 'ci-config').map((p) => p.id),
      category: 'process',
    });
  }

  if (ruleIds.has('infrastructure')) {
    items.push({
      id: 'derived-infra',
      label: 'Check what the infrastructure change exposes',
      rationale: 'Ports, images, volumes and IAM rules change blast radius. Read the diff as a deployment, not as code.',
      derived: true,
      promptIds: prompts.filter((p) => p.ruleId === 'infrastructure').map((p) => p.id),
      category: 'process',
    });
  }

  if (ruleIds.has('auth-code')) {
    items.push({
      id: 'derived-auth',
      label: 'Walk the authentication change through a failing case',
      rationale:
        'Permission code is mostly about what happens when the check fails. Confirm the deny path and the tests that cover it.',
      derived: true,
      promptIds: prompts.filter((p) => p.ruleId === 'auth-code').map((p) => p.id),
      category: 'behaviour',
    });
  }

  if (ruleIds.has('migration')) {
    items.push({
      id: 'derived-migration',
      label: 'Confirm the migration is reversible and safe on real data',
      rationale: 'Schema changes run once against production. Check the down path and whether the change locks a large table.',
      derived: true,
      promptIds: prompts.filter((p) => p.ruleId === 'migration').map((p) => p.id),
      category: 'data',
    });
  }

  if (ruleIds.has('tests-reduced')) {
    items.push({
      id: 'derived-tests',
      label: 'Find where the removed test coverage went',
      rationale: 'More test lines were removed than added. Check whether the behaviour they covered still exists.',
      derived: true,
      promptIds: prompts.filter((p) => p.ruleId === 'tests-reduced').map((p) => p.id),
      category: 'process',
    });
  }

  const deleted = result.files.filter((f) => f.status === 'deleted');
  if (deleted.length > 0) {
    items.push({
      id: 'derived-deleted-files',
      label: `Confirm nothing still references ${deleted.length} deleted file${deleted.length === 1 ? '' : 's'}`,
      rationale: `Deleted: ${deleted
        .slice(0, 6)
        .map((f) => f.path)
        .join(', ')}${deleted.length > 6 ? ` and ${deleted.length - 6} more` : ''}.`,
      derived: true,
      promptIds: [],
      category: 'behaviour',
    });
  }

  const renamed = result.files.filter((f) => f.status === 'renamed' || f.status === 'copied');
  if (renamed.length > 0) {
    items.push({
      id: 'derived-renamed',
      label: 'Check imports and build paths after the rename',
      rationale: `${renamed.length} file${renamed.length === 1 ? '' : 's'} moved. A unified diff will not show the references that broke.`,
      derived: true,
      promptIds: [],
      category: 'behaviour',
    });
  }

  const changed = result.stats.additions + result.stats.deletions;
  if (changed > 400) {
    items.push({
      id: 'derived-large-change',
      label: `Review the ${changed} changed lines in chunks`,
      rationale:
        'Above roughly 400 changed lines, review quality drops sharply. Filter by file, or split the change before reviewing it.',
      derived: true,
      promptIds: [],
      category: 'process',
    });
  }

  if (result.files.some((f) => f.isBinary)) {
    items.push({
      id: 'derived-binary',
      label: 'Open the changed binary files outside this view',
      rationale: 'A unified diff shows that a binary changed, never what changed inside it.',
      derived: true,
      promptIds: [],
      category: 'behaviour',
    });
  }

  items.push({
    id: 'standing-intent',
    label: 'Check the change against what it says it does',
    rationale:
      'The diff shows the change, not the intent. Compare it with the description, the ticket or the commit message before approving.',
    derived: false,
    promptIds: [],
    category: 'behaviour',
  });

  items.push({
    id: 'standing-reproduce',
    label: 'Confirm the change builds and the tests pass elsewhere',
    rationale: 'OpenPatch never runs anything, so a green review here says nothing about whether the change works.',
    derived: false,
    promptIds: [],
    category: 'process',
  });

  return items;
}
