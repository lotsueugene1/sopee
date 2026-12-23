<h1 align="center">Sopee</h1>

<p align="center"><strong>Decided in chat. Written into the SOP.</strong></p>

<p align="center">
  <a href="https://sopee-landing.amplify.app">Website</a> · <a href="https://sopee.amplify.app">Live demo</a>
</p>

<p align="center">
  <img alt="A change request in Sopee: the Slack conversation where a refund decision was made, beside the current and proposed wording of the refund policy" src="docs/images/review.png" width="900">
</p>

Teams change how they work in conversation: a Slack thread, a Teams channel, the last ten minutes of a call. The written procedure rarely hears about it. A few weeks later the SOP still says 30 days, everyone works to 14, and the first person to notice is a new hire, a customer or an auditor.

That gap is **operational drift**: the growing distance between how an organization says it works and how it actually works as decisions accumulate. The problem is not a lack of meeting notes. It is that decisions stay buried in conversation while procedures, policies, departments and day-to-day execution fall out of step.

Sopee is an AI-powered operational intelligence and change management platform built to close that gap. It turns workplace conversations into structured, evidence-backed decisions, finds the controlled documents those decisions affect, proposes precise revisions and routes them through human approval. Meeting recording, transcription and knowledge search support that lifecycle, but they are not the product's center.

A traditional meeting assistant tells people what happened. Sopee goes further: it works out what changed because of what happened, what that change affects and what must be resolved before the organization can rely on it. The result is a continuous feedback loop between conversations, decisions, documentation, human oversight and operational execution.

For operations leaders, policy owners, compliance teams and distributed organizations, that means less manual work tracing a decision back to its source, finding every affected procedure, coordinating approval and explaining why a rule changed. Sopee's long-term purpose is to become the governed operational memory between what an organization decides and what it actually does.

Sopee is an entry in the [Amplify your Ideas competition](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas-competition) on AWS Builder Center, in the Workplace Efficiency category. It runs on AWS Amplify and was built with the AWS Amplify skill from the AWS Agent Toolkit.

## Try it

The live demo needs no sign-up. Each visitor gets a private copy of VECINTI, a made-up company, and lands in it as the person who looks after its procedures. What is there when you arrive is sample data, marked Sample: changes waiting for approval, decisions that have not reached a document yet, and a library to read through. Home starts with Try it yourself, the whole loop in four steps: add the sample meeting transcript, see Sopee hold Michael Osei's refund decision because no rule lets him make it, confirm it, and send the change through approval until the procedure changes. Only you see what you change. Start over gives you a fresh copy, and each copy is deleted after 14 days. No Slack workspace is connected to the demo; meeting transcripts go through the same pipeline.

- **Start at the website**: [sopee-landing.amplify.app](https://sopee-landing.amplify.app) has a short tour film and a button into the demo.
- **Or go straight in**: [sopee.amplify.app](https://sopee.amplify.app) opens the demo workspace.

## How it works

1. **A conversation becomes evidence.** In the current build, messages from selected Slack channels and meeting transcripts, recorded by the notetaker or added by a member, enter the same conversation model. Sopee keeps the source, speaker, time and exact messages instead of reducing the conversation to an untraceable summary.
2. **Sopee separates talk from change.** Claude on Amazon Bedrock distinguishes ordinary conversation from a suggestion, a concrete proposal and a settled business decision. For each finding it captures what changed, the rationale, the person who settled it, the affected teams, its scope, its effective date and the messages that support it. A conversation with no operational change produces no decision.
3. **Deterministic rules check authority.** The model identifies the speaker and subject, but application logic decides whether that person was authorized to make that kind of decision for those teams. Unauthorized or unclear decisions stop for confirmation by an eligible person.
4. **Impact analysis finds operational drift.** Hybrid search retrieves relevant sections across the document library by meaning and exact wording. Bedrock then judges which sections would become wrong, incomplete or contradictory once the decision takes effect, including repeated rules across several documents.
5. **Sopee drafts the smallest useful change.** Each affected section is revised independently. The current and proposed wording sit side by side, with the original conversation, rationale and impact reasoning attached for review.
6. **People govern the outcome.** Server-side approval rules select the right reviewers in the right order. Approved changes publish as dated document versions. A multi-document change waits until every document is approved, then publishes together so one department cannot move ahead while another still follows the old rule.
7. **The change becomes accountable.** Sopee preserves signatures, revision history, effective dates, audit events, review schedules and version-specific read acknowledgments. Updating the text is one step in the change, not the end of it.

The screenshot at the top shows step 5 for an example from the demo: a refund window going from 30 days to 14.

## What's in it

- **Decision intelligence**: detects operational changes in conversations and records the source, evidence, rationale, scope, decision-maker, effective date, affected teams and confidence. Suggestions and proposals remain distinct from settled decisions.
- **Decision authority**: configurable rules determine who may decide policy, process, contact or wording changes for particular teams. The check is deterministic and can be re-run when authority rules change.
- **Cross-document impact analysis**: searches the library at section level, identifies potentially affected procedures and explains why each section needs attention. One decision can become a governed change request spanning several documents.
- **Change requests**: current and proposed wording, evidence, rationale, effective date, approval chain and status in one review surface. Stale-text checks prevent a draft from publishing over content that changed underneath it.
- **Document library**: native SOPs, policies, checklists and work instructions with permanent document numbers, departments, owners, review dates, archives, controlled PDF and Word exports, version history and read acknowledgments. Existing Word, PDF, Markdown and text documents, Google Docs and Notion pages can be imported into a draft and reviewed before publication.
- **Sopee Agent**: answers questions from the organization's current documents, cites the exact sections it used and keeps drafts or future-effective versions separate from what is in force today. It also finds what was said in the Slack channels and meetings Sopee keeps, citing who said it and when. It can prepare change proposals, but it cannot edit or approve a document by itself.
- **Search**: one panel beside the sidebar finds SOPs, decisions, change requests and what was said in kept Slack threads and meeting transcripts, with a filter for each. Anything typed can be asked of Sopee Agent, which answers above the results with its sources and carries on in a full conversation.
- **Meetings**: an opt-in notetaker joins Google Meet, Zoom and Teams calls, visibly announces recording, accepts a stop request from anyone in the meeting chat and transcribes by speaker. A transcript saved from any meeting app (WebVTT or SubRip captions, a Word file or text with each speaker named) can be uploaded or pasted instead. Either way the transcript enters the decision pipeline, while provider media and retained transcript text follow explicit deletion rules. A recording only knows "Speaker 1" and "Speaker 2", so anyone who can edit names each voice on the meeting's page, and the decisions that voice made are checked against the authority rules again.
- **Approval governance**: ordered approval stages can route by affected team, document, change type, source, keywords or confidence. Self-approval, delegation, requests for changes, rejection and signatures are enforced outside the model.
- **Training and onboarding**: published documents put in order and assigned to everyone, a role, a team or named people, required or optional, with a due date; whoever joins a team or role later is assigned it too. Each person reads the documents under Training and confirms each one at its end, and someone asked to read a new version can see what changed since the one they read. A document can have a quiz, written by hand or drafted by Sopee from the document for a person to check, marked by the server, with a pass mark and limited attempts. Managers see everyone against every training, one person's full record, reports and a CSV export, and remind whoever hasn't finished. A training can award a certificate of completion as a PDF, which anyone can check by its number when the training allows it. Any document can also be read aloud with the device's own voices.
- **Notifications and reminders**: a bell in the top bar tells each person when something needs them: a change waiting for their approval, a request for changes or the outcome of their own change, a decision they can confirm, a new version to read, a document they own coming due for review, or training assigned to them, coming due or a reminder from whoever manages it. Nobody is told about their own action. What's still waiting is told again on weekday mornings, as often as the workspace chooses, and an admin can send reminders at once. The database writes them as the work happens, so no way of approving or publishing can skip one. Each person chooses which kinds also come by email, five minutes later if they haven't read them in Sopee by then, and every email turns its kind off in one click.
- **Audit and analytics**: traceable events for decisions, revisions, approvals and publication, with filtered CSV audit export and analytics for approval cycle time.
- **Workspace security**: multi-tenant organizations, role-based membership and Postgres row-level security keep each workspace's records isolated. OAuth credentials, background jobs and webhook records are server-only.

### Current integration boundary

Slack, the meeting notetaker, uploaded meeting transcripts and meeting recordings (uploaded, or recorded in Sopee from the microphone and, in Chrome, a call's browser tab; transcribed by Amazon Transcribe) feed the decision pipeline today, and existing SOPs come in by uploading a Word, PDF, Markdown or text file, or from a Google Doc or Notion page once an admin connects them. Those imports read a document once, into a draft; Sopee never writes back to Google Docs or Notion. Microsoft Teams channels, Confluence, SharePoint and calendars are not connected yet, so the app doesn't offer them. Meeting summaries and action items, recap delivery, and notifications in Slack are not complete either (notifications and reminders arrive in the app and by email), so this README does not present them as working features.

The current impact analysis detects drift caused by a specific decision. A general-purpose scan for unrelated contradictions across the entire library is a future extension. Background jobs are durable and retryable. Deployed, EventBridge Scheduler and AWS Step Functions run them every few minutes for every workspace, whether or not anyone has Sopee open.

## Built on AWS Amplify

Sopee runs on AWS Amplify Gen 3. One short file, [amplify.jsonc](amplify.jsonc), describes the app, and one command deploys it. Amplify is the application foundation, not just the place where the frontend is hosted:

- **Hosting and server routes** run the Nuxt application, webhooks, Sopee Agent's streamed answers, document exports and governed write operations together.
- **Managed Postgres** stores the operational record: conversations, evidence, decisions, documents, sections, versions, revisions, approval signatures, acknowledgments, trainings, quiz attempts, certificates, audit events and background jobs. Database constraints, transactions and row-level security protect state even when several people act at once.
- **Sign-in** uses Amplify's built-in email and password authentication. A member's requests run with their own session, so row-level security applies, and privileged server logic runs only after a membership and role check. Anything that does not come from a member is verified another way: webhooks by signature, integration callbacks by signed state, scheduled runs by a secret. The one deliberate exception is the public demo, which lets anyone into the shared demo workspace as its owner while it is switched on.
- **EventBridge Scheduler and AWS Step Functions** run Sopee's background work without anyone signed in. Every five minutes a schedule starts a Step Functions workflow that calls the app's job route over HTTPS, a round at a time while work is left: reading new conversations for decisions, indexing published sections for search, telling owners about reviews coming due, sending reminders and emailing notifications nobody has read. An hourly schedule runs transcript retention the same way. The secrets those calls present live in EventBridge connections, stored in AWS Secrets Manager, and the workflow logs failures to CloudWatch Logs. [infra/aws.yaml](infra/aws.yaml) sets it all up with one command.
- **Amazon S3, EventBridge and Amazon Transcribe** turn a meeting recording into a transcript: a file someone has, or one they record in Sopee as the meeting happens (the microphone, mixed in Chrome with the sound of the tab the call is in). The browser uploads the recording straight into an S3 bucket with a presigned form the app signs for that one file, type and size. EventBridge sees it arrive and starts a second Step Functions workflow, which has Transcribe write the transcript and tell the voices apart, waits for it, and calls the app. The app keeps the transcript like any other meeting, queues it to be read for decisions, and deletes the recording and Transcribe's output; the bucket keeps nothing longer than a day. The app reaches the bucket through an Amplify S3 integration, so it needs no other AWS permissions.
- **Amazon SES** sends notification emails through its SMTP interface, so the app needs no AWS permissions for it, only SES SMTP credentials kept as Amplify secrets. When a notification is written, the database queues its email for five minutes later; the background work sends it unless it has been read in Sopee, turned off for its kind or told again since. Each email says why it came and carries a one-click unsubscribe (RFC 8058) for its kind, which needs no sign-in. Mail to made-up addresses at reserved example domains is never sent to a real mail server, so the demo workspace's people don't bounce.
- **Amazon Bedrock** provides two different forms of intelligence without application API keys. Claude interprets conversations, assesses impact and drafts text. Cohere Embed v4 creates 1,024-dimensional vectors for semantic retrieval.

### Retrieval and structured intelligence

Documents are split into overlapping passages that preserve their document and section context. Sopee combines vector similarity in `pgvector` with Postgres full-text search, then fuses both rankings with Reciprocal Rank Fusion. That lets a question such as "What is the refund window?" find a section that only says "within 30 days", while exact names, document numbers and policy terms still rank well.

Before retrieval, the index catches up on demand and uses source checksums to find passages that need re-embedding. Replacement succeeds only if the section did not change during the embedding call, while the full-text half of retrieval always reads the current section text. Sopee Agent and impact analysis search as the signed-in member, so retrieval cannot bypass document visibility rules.

Kept Slack messages and meeting transcript lines are indexed the same way, one message at a time: each vector is made from that message's own text, so a message deleted in Slack or past the workspace's transcript retention leaves nothing behind in another message's entry, and its index entry is deleted with it.

Bedrock responses are not accepted as free-form instructions. Decision detection, impact analysis and drafting use structured tool outputs with bounded fields, then validate them with Zod before anything is stored. Each finding is linked back to real message IDs. Low-confidence findings are ignored, and malformed output is rejected.

### Where AI stops

Probabilistic reasoning handles tasks that require interpretation: deciding whether language is a suggestion, proposal or decision, finding semantically related sections, explaining impact and drafting revised wording.

Deterministic application and database logic controls authority, permissions, approval routing, self-approval, state transitions, stale-draft detection, atomic multi-document publication, retention, audit history and tenant isolation. The model cannot grant itself access, select its own approvers, approve a change or publish directly. This separation lets Sopee use AI for judgment without handing organizational governance to a model.

How often the model's reading is right is measured, not assumed. [`eval/`](eval/README.md) runs the real detection code on 30 labelled conversations and reports misses and false alarms by case. In three runs it took no ordinary talk or suggestion for a decision (0 of 14 each run) and missed no proposal or decision (0 of 16). Where the authority verdict differed from the label, the model had widened a decision's teams and someone allowed was held for confirmation; no decision by someone not allowed was cleared. The runs are committed with the model's raw answers, so anyone can score them again without credentials, and the eval takes a set of cases written by someone else.

### Reliable background work and privacy

Signed Slack and meeting webhooks are verified, deduplicated and reduced to the data Sopee needs. Selected Slack channels are the only ones retained. Decision detection is queued after message bursts, claimed atomically, retried with backoff and recorded without logging conversation content in errors. The scheduled workflow, an open browser tab and an admin's "Check now" can all run the queue at once: each job is claimed by one of them only. Meeting recording requires a consent confirmation, announces itself visibly and in chat, honors "stop recording", deletes the provider's media after transcript import and supports workspace transcript retention. A recording someone uploads or makes in Sopee needs the same consent confirmation (recording can't start without it), and is deleted as soon as its transcript is kept.

It was built with an AI coding agent guided by the AWS Amplify skill from the AWS Agent Toolkit, from the first scaffold through the database, sign-in and deployment. [docs/agent-toolkit-proof.md](docs/agent-toolkit-proof.md) shows the skill installed and how it was used.

Hosting, the database and sign-in run on Amplify's free plan. The parts that cost money as they are used are Bedrock inference, the outside meeting recording service, Amazon Transcribe, which charges by the minute of audio, and Amazon SES, at ten cents per thousand emails; the AWS side of the workflows costs about two dollars a month (Step Functions state transitions every five minutes, and the two secrets the EventBridge connections keep in Secrets Manager). Sopee records token usage by workspace and purpose, without storing prompt or response content in the usage log, so cost remains visible.

## Run it yourself

You need Node 24, Docker and the AWS CLI, which includes the `amplifygen3` commands.

```sh
git clone https://github.com/lotsueugene1/sopee.git
cd sopee
npm install
aws amplifygen3 local run      # the database, sign-in and the app, at http://localhost:3000
```

Then, in a second terminal, fill in the demo company:

```sh
node scripts/seed-demo.ts      # add --reset to start it over
```

Open http://localhost:3000 and you are in. Decision detection, impact analysis, drafting and Sopee Agent all call models on Amazon Bedrock, so they need AWS credentials that can use them. Each external integration needs its own app keys, and the Integrations page tells you which ones are missing. While you develop, Google Docs and Notion connect to stand-ins the dev server serves, with a few sample SOPs, so importing works without their keys; set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or `NOTION_CLIENT_ID` and `NOTION_CLIENT_SECRET`, to use the real services. A deployed Sopee always uses the real ones.

The landing page lives in its own folder:

```sh
cd landing
npm install
npm run dev                    # http://localhost:4321
```

To check your changes and put them online:

```sh
npm test                       # unit tests
npm run test:e2e               # browser tests, against the local stack
EVAL_DRY=1 npm run eval        # detection eval label check; see eval/README.md to run it on Bedrock
npm run typecheck
aws amplifygen3 deploy         # a preview environment; add -e production for the real one
```

Deployed, the background work runs on a schedule and recordings can be transcribed once the AWS side is set up. Give the app two secrets and deploy it; create the schedules, workflows and recordings bucket from [infra/aws.yaml](infra/aws.yaml) with the app's address and the same secrets; then connect the bucket to the app and deploy again:

```sh
CRON_SECRET=$(openssl rand -hex 32) MAINTENANCE_SECRET=$(openssl rand -hex 32)
printf %s "$CRON_SECRET" | aws amplifygen3 var set CRON_SECRET --secret --env production
printf %s "$MAINTENANCE_SECRET" | aws amplifygen3 var set MAINTENANCE_SECRET --secret --env production
aws amplifygen3 deploy -e production
aws cloudformation deploy --stack-name sopee --template-file infra/aws.yaml --capabilities CAPABILITY_IAM \
  --parameter-overrides AppUrl=https://your-app-address CronSecret="$CRON_SECRET" MaintenanceSecret="$MAINTENANCE_SECRET"
BUCKET=$(aws cloudformation describe-stacks --stack-name sopee --query "Stacks[0].Outputs[?OutputKey=='RecordingsBucket'].OutputValue" --output text)
aws amplifygen3 integration connect s3 --name recordings --id "$BUCKET" --env production
aws amplifygen3 deploy -e production
```

Until the bucket is connected, Sopee doesn't offer recordings, and "Add transcript" takes transcripts only.

Notification emails go out through Amazon SES once the app has SMTP credentials. Verify the address Sopee sends from, create SES SMTP credentials (SES console → SMTP settings → Create SMTP credentials), then give them to the app and deploy:

```sh
aws sesv2 create-email-identity --email-identity notifications@your-domain   # SES emails a link to confirm it
printf %s "$SES_SMTP_USERNAME" | aws amplifygen3 var set SMTP_USER --secret --env production
printf %s "$SES_SMTP_PASSWORD" | aws amplifygen3 var set SMTP_PASSWORD --secret --env production
aws amplifygen3 var set SMTP_HOST email-smtp.<region>.amazonaws.com --env production
aws amplifygen3 var set EMAIL_FROM "Sopee <notifications@your-domain>" --env production
aws amplifygen3 var set PUBLIC_APP_URL https://your-app-address --env production
aws amplifygen3 deploy -e production
```

A new SES account sends only to addresses it has verified until AWS grants it production access. Without these settings a deployed Sopee sends no email, and notifications stay under the bell. Locally, email goes to the local stack's Mailpit, whose inbox address is `mail_url` in `amplify.local.json`; if its SMTP port isn't 1025, set `SMTP_PORT` in `.env`.

A deployment that offers the demo to everyone can keep its showcase the same for each visitor:

```sh
aws amplifygen3 var set NUXT_DEMO_LOCKED_DECISIONS "DEC-1028,DEC-1043,DEC-1044" --env production   # nobody can confirm or dismiss these
aws amplifygen3 var set NUXT_DEMO_LOCK_INTEGRATIONS true --env production                         # integrations and channels stay as they are
aws amplifygen3 deploy -e production
aws amplifygen3 db query --env production "update public.organization set members_locked = true where name = 'VECINTI'"   # members (roles, titles, teams), decision authority rules and approval rules stay as they are
```

Locally, the open app runs the background work itself. To call the job route the way the workflow does, put a `CRON_SECRET` of 32 or more characters in `.env`, restart `aws amplifygen3 local run`, and `curl -X POST http://localhost:3000/api/jobs/run -H "Authorization: Bearer $CRON_SECRET" -H 'Content-Type: application/json' -d '{}'`.

## Credits

The mountain photograph on the landing page is by Alessio Soggetti on [Unsplash](https://unsplash.com/photos/PdGBci-4jR8), free to use under the Unsplash License.

Slack, Microsoft Teams, Zoom, Google Meet, Google Docs, Notion, Confluence and SharePoint are names of their owners' products. Sopee is not affiliated with or endorsed by any of them.

## License

Sopee is licensed under the [GNU Affero General Public License v3.0](LICENSE). Copyright © 2026 Eugene Lotsu.
