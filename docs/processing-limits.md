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

Workers mark jobs left running longer than 30 minutes failed. They are not
automatically retried (avoiding uncontrolled repeat charges). Each lane expires its own stale claims. All model job results and database
side effects (memory, gaps, assessments and ingestion) commit atomically
under the locked, current attempt, preventing stale writes and duplicate
counts. Inference runs outside the transaction. A failed failure-write
leaves the claim to expire rather than repeating paid work. Pool acquisition
is limited to five seconds; idle connection errors and timer failures are
non-fatal and logged using rate-limited static labels. A human can retry failed
ingestion up to the attempt cap.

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
