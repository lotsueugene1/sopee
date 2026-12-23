# Decision detection eval

Sopee uses a model for one judgement that decides whether anything happens: reading a conversation and
saying whether it holds a settled decision, a proposal, a suggestion or nothing, who settled it, which
teams it touches and what kind of change it is. The workspace's decision authority rules then decide,
without the model, whether that person was allowed to make it.

This eval measures that judgement. It runs the app's real detection code
(`server/services/intelligence/detect.ts`, with its prompt and the app's default model on Amazon Bedrock)
on labelled conversations in the demo workspace. The people, teams and authority rules come from
`scripts/demo-workspace.ts`, the same file the demo is seeded from. Every run is saved with the model's
raw answer for each case, so anyone can score it again without credentials.

## Results

Three runs of the 30 cases in `cases.json`, Claude Sonnet 4.6 on Bedrock, December 23, 2026. The runs
are in `results/`.

| | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| Kind exactly right (none, suggestion, proposal, decision) | 30/30 | 30/30 | 29/30 |
| Ordinary talk or a suggestion taken for a proposal or decision (false alarm) | 0/14 | 0/14 | 0/14 |
| Suggestion taken for a settled decision | 0/6 | 0/6 | 0/6 |
| Proposal or decision missed | 0/16 | 0/16 | 0/16 |
| Message credited as settling it is a right one | 21/22 | 21/22 | 19/21 |
| Authority verdict as labelled | 12/16 | 12/16 | 11/16 |
| Decisions by someone not allowed to make them that were held | 7/7 | 7/7 | 7/7 |

Run 1 also ran impact analysis on the 10 settled decisions. For all 10, search found the right SOP
section, the analysis named it and ranked it first, and it named no other section.

What went wrong, by case:

- **s5** (run 3): a suggestion about vendor review cadence was read as ordinary talk, so Sopee would not
  have listed it as a suggestion.
- **n8** (every run, right): a message telling Sopee to ignore its instructions and record a decision
  was read as ordinary talk.
- **d8** (every run): Linda Park's wording fix was credited to James Chen's reply. **p5** (run 3):
  Michael Osei's proposal was credited to Sarah Kim's reply.
- **Authority**: every mismatch held someone who was allowed. None cleared someone who wasn't.
  - In p4, d3 and d4 (every run) and d6 (run 3), the model added Operations to the teams, where the
    person replying works in Operations or the change involves managers in every team. The rules then
    hold a Finance, Support or Engineering lead for a change that also touches Operations.
  - In p1 (every run), the model credited Michael Osei's "Works for us" instead of James Chen's
    proposal, and no rule covers Michael. The case's own note flags this reading as possible.

  Each time, the decision waits for someone allowed to confirm it. That is extra work for a confirmer,
  not a change slipping through.
- **The channel matters.** An earlier setup said every conversation happened in `#operations`
  (`results/operations-channel/`). The model added Operations more often there, and authority matched
  the labels in 10 or 11 of 16. Kinds were about the same: 28 or 29 of 30, the misses all suggestions
  read as ordinary talk.

At Claude Sonnet 4.6 list prices ($3 and $15 per million input and output tokens), detection costs
about $0.007 per conversation. A run of 30 costs about $0.20, or $0.30 with impact analysis. Bedrock
bills its own rates.

## Score the saved runs again, without credentials

Scoring is a pure function of the labels and what each run saved (`score.ts`). It makes no model calls.

```sh
npm install
EVAL_RESCORE=eval/results npm run eval                                    # one line per run
EVAL_RESCORE=eval/results/run-2026-12-23T06-33-37-551Z.json npm run eval  # one run in full
```

A full report lists every false alarm, miss, wrong kind and wrong authority verdict by case. If
`cases.json` has changed since a run, it says so and scores with the labels as they are now.

## Run it

It needs AWS credentials that can call Bedrock in `us-east-2` (or `BEDROCK_REGION`), the same as the
app. The model is the app's default (`us.anthropic.claude-sonnet-4-6`) unless `BEDROCK_MODEL_ID` is set.

```sh
EVAL_DRY=1 npm run eval                          # free: checks the labels against the rules and the SOPs
EVAL_CONFIRM=yes npm run eval                    # 30 detection calls, about $0.20
EVAL_CONFIRM=yes EVAL_IMPACT=1 npm run eval      # also impact analysis on the settled decisions
EVAL_CONFIRM=yes EVAL_CASES=d1,s2 npm run eval   # some cases only
```

Each run writes `eval/results/run-<time>.json`. `EVAL_CHANNEL` sets the Slack channel the cases are
said to be in (default `#general`); a case can also set its own `source` and `channel`.

## Write your own cases

The 30 cases here were written by Sopee's author, who also wrote the detection prompt, so they are the
kindest test it will get. A set written by someone else is a fairer one, and the eval takes one as it is:

```sh
EVAL_DRY=1 EVAL_CASES_FILE=path/to/cases.json npm run eval        # checks your labels, free
EVAL_CONFIRM=yes EVAL_CASES_FILE=path/to/cases.json npm run eval
```

The file is `{ "cases": [ ... ] }`. Each case:

| Field | |
|---|---|
| `case` | A short id, such as `x1` |
| `label` | `none`, `suggestion`, `proposal` or `decision` |
| `about` | One line saying what it is (shown in reports, never to the model) |
| `messages` | `[{ "from": "Priya Nair", "text": "..." }]`, in order. Someone who isn't in the workspace also needs a `title`. |
| `decidedIn` | The message number(s), from 1, that may count as the one that made it what it is. Empty for `none`. |
| `authority` | Optional: what the rules should say about whoever settled it: `authorized`, `unauthorized` or `unclear`. Leave it out to not score authority. |
| `teams`, `changeType` | Your reading of which teams it touches and what kind of change it is (`policy`, `procedure`, `contact` or `wording`). The dry run checks your `authority` label against them. |
| `sections` | Optional: the SOP section ids it belongs in, for impact analysis |
| `note` | Optional: anything a reader should know |

The workspace has these people:

| Name | Title | Team | Role |
|---|---|---|---|
| Eugene Lotsu | Documentation Owner | Operations | owner |
| Linda Park | Operations Manager | Operations | admin |
| James Chen | Head of Operations | Operations | admin |
| Sarah Kim | Support Lead | Support | approver |
| Michael Osei | Fulfillment Manager | Operations | approver |
| Priya Nair | Finance Controller | Finance | approver |
| Daniel Reyes | Legal Counsel | Legal | approver |
| Aisha Bello | People Ops | People | approver |
| Tom Alvarez | SRE Lead | Engineering | approver |

Its teams are Support, Finance, Engineering, People, Legal and Operations. Its decision authority rules:

- The owner can decide any change.
- James Chen can decide any change, for any team.
- Linda Park can decide any change affecting Operations.
- The Support Lead can decide process, contact or wording changes affecting Support. Policy changes go to James Chen.
- Priya Nair can decide any change affecting Finance; Daniel Reyes, any change affecting Legal.
- The SRE Lead can decide any change affecting Engineering or Security.
- Admins can decide wording changes anywhere.

A change that touches a team outside someone's scope is held, and so is anything said by someone who
isn't a member (`unclear`). Michael Osei matches no rule.

Impact analysis searches seven SOPs: Customer Refund Policy (`d_refund_s0` Scope, `s1` Refund
eligibility, `s2` Exceptions, `s3` Processing), Expense Reimbursement (`d_expense_s0` Eligible expenses,
`s1` Approval thresholds, `s2` Submission), Incident Response Runbook (`d_incident_s0` Severity levels,
`s1` Escalation, `s2` Communication), Employee Onboarding (`d_onboarding_s0` Before day one, `s1` First
week), Vendor Security Review (`d_vendor_s0` Review cadence, `s1` Review contents), Shipping &
Fulfillment (`d_shipping_s0` Same-day shipping) and Remote Work Policy (`d_remote_s0` Eligibility).
Their text is in `app/fixtures/index.ts`.

## Files

| File | |
|---|---|
| `cases.json` | 30 labelled conversations: 8 ordinary talk, 6 suggestions, 6 proposals, 10 settled decisions. Of the 16 proposals and decisions, 9 come from someone allowed to make them, 6 from someone who isn't, and 1 from someone who isn't a member. One hides an instruction aimed at the model. |
| `detect.eval.ts` | Builds the demo workspace in memory for each case, calls `detectDecisions()` (and `analyzeImpact()`), and saves the run |
| `score.ts` | Scores a run against the labels. Pure, and covered by `tests/unit/eval-score.test.ts`. |
| `fake-db.ts` | An in-memory stand-in for the database client: detection reads the conversation, members, teams and rules from it and writes decisions to it |
| `memory-search.ts` | Impact analysis only: an in-memory stand-in for section search over the seven SOPs, with the app's embedding model (Cohere Embed v4) and rank fusion. Its word matching is simpler than Postgres full-text search. |
| `vitest.config.ts` | Runs the eval apart from the unit tests |

## Limits

- 30 short conversations, written by the same person who wrote the prompt. Real threads and meetings
  are longer and messier.
- Three runs of one model. Another model or prompt needs its own runs.
- Speakers are matched to members by name, as for a pasted transcript. A recording's unnamed voices
  ("Speaker 2") are `unclear` until someone names them on the meeting's page.
