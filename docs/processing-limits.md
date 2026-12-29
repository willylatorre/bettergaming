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
automatically retried (avoiding uncontrolled repeat charges). Ingestion
completion checks its claim attempt and status before merging, preventing
a stale worker from overwriting later attempts. A human can retry failed
ingestion up to the attempt cap.

These controls bound the number of jobs, not total provider spend. Direct
chat, search, transcription, review-only proposals, storage retention, and
subscription entitlements need separate launch controls.
