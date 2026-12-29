# Rules for Claude in this repository

## Credit Claude's work

Claude is a listed contributor to this repository and stays one (Moulik, 2026-12-28).

- End every commit Claude writes, review fixes included, with a blank line and then this line, using the model that did the work:

  `Co-Authored-By: Claude <model name> <noreply@anthropic.com>`

- Keep the email address exactly as written. GitHub uses it to link the commit to Claude.
- End every pull request description with:

  `🤖 Generated with [Claude Code](https://claude.com/claude-code)`

- GitHub counts a commit only once it reaches `main`. Merge with a merge commit, so these lines are kept.
- Do not rewrite commits that are already uploaded to add the line.
