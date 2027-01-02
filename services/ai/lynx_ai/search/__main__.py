"""Candidate index command line, run by the jobs workflow (ADR 0014).

    python -m lynx_ai.search index --requested  # candidates whose profile or CV changed
    python -m lynx_ai.search index --all        # every visible candidate, and delete
                                                # searches over 30 days old (daily)

Needs DATABASE_URL and the embedding provider's key (config/models.yaml).
Prints counts only (workflow logs are public).
"""

import argparse
import sys

from ..db import get_engine
from ..embeddings import embedding_key, key_name


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m lynx_ai.search")
    sub = parser.add_subparsers(dest="command", required=True)
    index = sub.add_parser("index", help="build the recruiter search index")
    who = index.add_mutually_exclusive_group(required=True)
    who.add_argument("--all", action="store_true", help="every visible candidate")
    who.add_argument("--requested", action="store_true", help="candidates whose inputs changed")
    index.add_argument("--minutes", type=float, default=15, help="time budget (default 15)")
    args = parser.parse_args(argv)

    from .indexer import CandidateIndexer

    if args.all:
        deleted = CandidateIndexer(get_engine()).forget_old_searches()
        print(f"Deleted {deleted} recruiter searches over 30 days old.")
    if not embedding_key():
        # Not set up yet (repository secret): skip rather than fail the workflow.
        print(f"Skipped index: {key_name()} is not set.")
        return 0
    indexer = CandidateIndexer(get_engine())
    s = indexer.run(requested_only=args.requested, budget_s=args.minutes * 60)
    totals = indexer.counts()
    print(
        f"Indexed {s.candidates} candidates: {s.listed} listed ({s.embedded} embedded),"
        f" {s.without_cv} without a CV, {s.failed} failed."
        f" Index: {totals['listed']} listed, {totals['waiting']} waiting,"
        f" {totals['without_cv']} without a CV."
    )
    return 1 if s.failed and not s.listed and not s.without_cv else 0


if __name__ == "__main__":
    sys.exit(main())
