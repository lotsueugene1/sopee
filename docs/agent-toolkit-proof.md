# Agent Toolkit Proof: AWS Amplify Skill

Hackathon requirement: *"Proof that the Amplify skill was installed in the AWS Agent Toolkit, and used to build your app."*

## 1. Installation

The Amplify skill was installed with the AWS Agent Toolkit, per the
[Deploy with AI coding agents](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.html)
guide:

```bash
aws agent-toolkit add-skill --skill-name aws-amplify
```

Output:

```
Installed aws-amplify (v3) to Universal (Codex, Devin, Gemini CLI, OpenCode, Windsurf) — ~/.agents/skills.
Installed aws-amplify (v3) to Claude Code — ~/.claude/skills.
Installed aws-amplify (v3) to Cursor — ~/.cursor/skills.
Installed aws-amplify (v3) to Kiro — ~/.kiro/skills.
Installed aws-amplify (v3) to OpenClaw — ~/.openclaw/skills.
```

## 2. Verification

```bash
$ aws --version
aws-cli/2.43.4 Python/3.15.2 Darwin/27.0.0 source/arm64

$ aws agent-toolkit list-installed-skills
{
    "skills": [
        {
            "agent": "Claude Code",
            "name": "aws-amplify",
            "path": "~/.claude/skills/aws-amplify/SKILL.md"
        }
    ]
}

$ aws agent-toolkit get-skill-metadata --skill-name aws-amplify --region us-east-1
{
    "name": "aws-amplify",
    "skillVersion": "v3",
    "categories": ["aws-core"]
}

$ aws agent-toolkit check-skill-updates --region us-east-1
{
    "skills": []
}
```

`check-skill-updates` returning an empty list confirms the installed skill is the
latest published version (v3).

The skill ships `SKILL.md` plus ~99 reference documents under `references/`
(`backend-add.md`, `access-control.md`, `agent-workflows.md`, and others), which is
the Amplify Gen 3 knowledge the agent used throughout this build.

## 3. Agent used

- **Agent:** Claude Code
- **Skill path:** `~/.claude/skills/aws-amplify/SKILL.md`
- **Skill version:** v3
- **AWS CLI:** 2.43.4 (provides `aws amplifygen3` and `aws agent-toolkit`)

## 4. Used to build this app

The agent worked with the skill loaded throughout the build and drove the Amplify Gen 3 CLI.
What that produced is in this repository:

- `amplify.jsonc` at the repository root describes the app, its environments and its sign-in
  settings. It is the file the CLI reads to run the app locally and to deploy it.
- The local backend (Postgres, sign-in and the data API) runs with `aws amplifygen3 local run`.
- Every database change is a file in `migrations/`, in the format the CLI creates and applies.
  The migrations also carry the access rules: grants and row level security policies scoped to
  each member's workspace, as the skill requires.
- Claude on Amazon Bedrock is reached the way the skill's integration guide describes, through
  the app's own role, with no API keys in the code (`server/utils/claude.ts`).
