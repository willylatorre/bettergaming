# Processing limits

Model-backed background jobs use database-serialized admission, including
across multiple app replicas. Moderation-only proposals are not counted
because they do not invoke an LLM.

| Environment variable | Default |
| --- | ---: |
| JOB_DAILY_INGESTION | 20 |
| JOB_DAILY_MEMORY | 100 |
| JOB_DAILY_GAP | 100 |
| JOB_MAX_PENDING_PER_PLAYER | 15 |
| JOB_MAX_PENDING_GLOBAL | 200 |
| JOB_MAX_ATTEMPTS | 3 |

Daily admission is a rolling 24-hour new-job count per account and job kind.
A retry consumes another attempt on the existing ingestion job, not another
new-job quota. Manual ingestion or retry returns HTTP 429 when capacity is
exhausted. Chat background memory and gap extraction are best effort: a queue
limit does not turn a successful model reply into a failed request. Automatic
source proposals remain available even when ingestion is skipped.

Workers use a 30-minute claim deadline based on database time. Each lane
marks expired model jobs failed when the database is available. They are not
automatically retried (avoiding repeat charges). Every result (including
memory extraction, gap counts, proposal assessment and ingestion) checks
its claim attempt, status and deadline, and commits its side effects in the
same transaction as job completion. A human can retry failed ingestion up
to the attempt cap.

PostgreSQL pool acquisition times out after 10 seconds. Idle or checked-out
connection errors and background timer rejections are handled with redacted,
rate-limited logs; a failed failure-status write does not hold the local
worker lane. After reconnect, normal polling resumes and interrupted jobs
expire rather than being automatically run again.

These controls bound the number of jobs, not total provider spend. Direct
chat, search, transcription, review-only proposals, storage retention, and
subscription entitlements need separate launch controls.

## Authorized audio transcription

Audio uploads require the explicit source permission checkbox (enforced by
the server) and multipart content, limited to 25 MB. The configured
transcription provider is optional. TRANSCRIPTION_DAILY_LIMIT defaults to 3
attempts per account per rolling 24 hours; TRANSCRIPTION_MAX_ACTIVE defaults
to 3 simultaneous requests globally, with one per account. A database
reservation is released when the call returns, fails or disconnects. Old
reservations expire from concurrency accounting after ten minutes. Uploads
that fail still count against the daily attempt limit. No audio or
transcript text is stored in the quota table.
