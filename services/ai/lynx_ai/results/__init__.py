"""The results of the Core Program (roadmap 9.4, ADR 0017): three CVs, a LinkedIn
document and a 90-day roadmap, drafted at night and checked sentence by sentence.
The prompts are about Dubai, the only place on offer: another one needs its own.

    facts.py      what we know about a customer, as numbered lines
    documents.py  the documents (mirror: packages/shared/src/results.ts)
    cv.py, linkedin.py, roadmap.py   one writer each
    check.py      every sentence against the lines
    write.py      write, check, write again
    run.py        the nightly run: python -m lynx_ai.results
"""
