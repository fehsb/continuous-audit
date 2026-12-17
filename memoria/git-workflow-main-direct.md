---
name: git-workflow-main-direct
description: "For the Continuous Audit V2 project, commit directly to main — no feature branches, no PRs"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: d6c8c123-320d-41f2-af23-d37fc9f82115
---

For the Continuous Audit V2 repo (github.com/fehsb/continuous-audit), commit changes **directly to `main`**. Do not create feature branches or pull requests.

**Why:** The user works solo on this project and does not want to approve PRs — a PR flow just adds friction with no reviewer.

**How to apply:** After making approved changes, stage and commit straight to `main` and push. Skip the "branch first" default. Only deviate if the user explicitly asks for a PR on a specific change. This applies ONLY to the app repo — the job lives in cerccom/data-platform, which requires branch+PR (see [[cerccom-data-platform-regras]]).
