# Revision history and restoration

In Knowledge Studio, choose a document to inspect its history and compare older
content to the currently selected revision. Community administrators may restore
previously approved content; local game owners can do the same for their private
documents. Other users, including administrators of unrelated local libraries,
cannot inspect or restore private history. History is intentionally excluded
from anonymous exports and MCP responses: a removed version may contain
incorrect or sensitive information.

Every document write snapshots the content and revision in the same database
transaction. Ingestion additionally records contribution, reviewer or local
owner, source provenance, and summary. A restoration requires a reason and the
expected current revision, creates a monotonically increasing version, and
records the restored version and actor. Old versions are preserved. Pending
proposals using an older base revision must be regenerated.

Existing installations backfill their current documents as baseline snapshots;
pre-migration versions cannot be guaranteed and are not reconstructed. Database
backups must include the revision table. The app does not provide hard deletion
of historical snapshots; administrators need a separate restricted retention
and erasure procedure before public signup.
