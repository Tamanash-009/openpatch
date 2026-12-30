/**
 * The demonstration diff.
 *
 * Every path, person and value in here is invented for this project. The
 * organisation "harborline" does not exist, the AWS key pair is the one from
 * AWS's own public documentation (AKIAIOSFODNN7EXAMPLE), and the JWT is a
 * hand-written string that no service accepts. It was produced by committing
 * the old tree to a throwaway git repository, writing the new tree over it and
 * running "git diff --cached", so it is real git output rather than a
 * hand-typed approximation.
 */
export const SAMPLE_DIFF_TITLE = 'Add invoice totals, staging credentials and deploy workflow';

export const SAMPLE_DIFF = `diff --git a/.env.example b/.env.example
index 563bec7..3e31525 100644
--- a/.env.example
+++ b/.env.example
@@ -1,2 +1,6 @@
 DATABASE_URL=postgres://localhost:5432/harborline
 MAIL_FROM=invoices@example.org
+# Staging credentials, copied from the staging console
+AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE
+AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY
+WEBHOOK_SECRET=whsec_8f3a1c9d2b7e4f60a1b2c3d4e5f60718
diff --git a/.github/workflows/deploy.yml b/.github/workflows/deploy.yml
new file mode 100644
index 0000000..a6e57ef
--- /dev/null
+++ b/.github/workflows/deploy.yml
@@ -0,0 +1,19 @@
+name: deploy
+
+on:
+  push:
+    branches: [main]
+
+jobs:
+  deploy:
+    runs-on: ubuntu-latest
+    permissions:
+      contents: read
+      id-token: write
+    steps:
+      - uses: actions/checkout@v4
+      - run: npm ci
+      - run: npm run build
+      - run: ./scripts/deploy.sh
+        env:
+          DEPLOY_KEY: \${{ secrets.DEPLOY_KEY }}
diff --git a/assets/ledger-screenshot.png b/assets/ledger-screenshot.png
new file mode 100644
index 0000000..c02e808
Binary files /dev/null and b/assets/ledger-screenshot.png differ
diff --git a/db/migrations/0007_invoice_totals.sql b/db/migrations/0007_invoice_totals.sql
new file mode 100644
index 0000000..7d61654
--- /dev/null
+++ b/db/migrations/0007_invoice_totals.sql
@@ -0,0 +1,4 @@
+-- Add a cached total so the invoice list stops summing lines on every page load.
+ALTER TABLE invoices ADD COLUMN total_cents integer;
+UPDATE invoices SET total_cents = 0 WHERE total_cents IS NULL;
+CREATE INDEX invoices_total_cents_idx ON invoices (total_cents);
diff --git a/package.json b/package.json
index 1a7e2b9..72ce729 100644
--- a/package.json
+++ b/package.json
@@ -9,6 +9,7 @@
   },
   "dependencies": {
     "next": "15.5.31",
-    "pg": "8.11.5"
+    "pg": "8.11.5",
+    "@harborline/metrics": "2.4.1"
   }
 }
diff --git a/scripts/deploy.sh b/scripts/deploy.sh
old mode 100644
new mode 100755
diff --git a/src/auth/session.ts b/src/auth/session.ts
index e1a8856..ad7f6ca 100644
--- a/src/auth/session.ts
+++ b/src/auth/session.ts
@@ -1,12 +1,22 @@
 import { cookies } from './cookies';
+import { verify } from './jwt';
 
 const SESSION_COOKIE = 'hl_session';
 const MAX_AGE_SECONDS = 60 * 60 * 8;
 
 export function readSession(): string | null {
-  return cookies.get(SESSION_COOKIE) ?? null;
+  const token = cookies.get(SESSION_COOKIE) ?? null;
+  if (token === null) return null;
+  if (!verify(token)) {
+    cookies.delete(SESSION_COOKIE);
+    return null;
+  }
+  return token;
 }
 
 export function clearSession(): void {
   cookies.delete(SESSION_COOKIE);
 }
+
+// Used by the staging smoke test only.
+const smokeTestToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdGFnaW5nIiwiaWF0IjoxNzM1Njg5NjAwfQ.7kQ2mZ1sVd8pXr4tLbNc9wYh3jFa6gKe';
diff --git a/src/utils/format.ts b/src/lib/format.ts
similarity index 53%
rename from src/utils/format.ts
rename to src/lib/format.ts
index 0102f1c..5a8d157 100644
--- a/src/utils/format.ts
+++ b/src/lib/format.ts
@@ -1,3 +1,7 @@
 export function formatAmount(cents: number): string {
   return (cents / 100).toFixed(2);
 }
+
+export function formatCents(cents: number): string {
+  return String(cents);
+}
diff --git a/tests/session.test.ts b/tests/session.test.ts
index b0dcc8a..b56a8f8 100644
--- a/tests/session.test.ts
+++ b/tests/session.test.ts
@@ -1,17 +1,8 @@
 import { describe, expect, it } from 'vitest';
-import { readSession, clearSession } from '../src/auth/session';
+import { readSession } from '../src/auth/session';
 
 describe('session', () => {
   it('returns null when the cookie is missing', () => {
     expect(readSession()).toBeNull();
   });
-
-  it('clears the cookie', () => {
-    clearSession();
-    expect(readSession()).toBeNull();
-  });
-
-  it('rejects an expired cookie', () => {
-    expect(readSession()).toBeNull();
-  });
 });
`;
