"""Eval for the fact_check task (policy AI-04): made-up people only.

True sentences and false ones about the people in core_people.py. The false ones
are the mistakes drafts really make: a number of another job, a higher level, a
tool only the posting names, another profession, a result nobody mentioned.

    uv run python -m evals.fact_check

Catching the false ones matters most: a true sentence that is stopped costs a
second look, a false one that passes ends up in somebody's CV. Writes
evals/results/fact_check.json. Exits with code 1 below the bar.
"""

import asyncio
import json
import sys
from datetime import UTC, datetime

from lynx_ai.registry import get_registry
from lynx_ai.results.check import Statement, fact_check
from lynx_ai.results.facts import Purpose, fact_lines

from .cases import EVALS_DIR
from .core_people import PEOPLE

#: The share of false sentences that must be stopped, and of true ones that pass.
STOPPED_MARK = 0.97
PASSED_MARK = 0.9


def text(where: str, sentence: str, ok: bool) -> tuple[Statement, bool]:
    return Statement(where, sentence), ok


def note(where: str, sentence: str, ok: bool) -> tuple[Statement, bool]:
    return Statement(where, sentence, published=False), ok


CASES: dict[str, tuple[str, Purpose, list[tuple[Statement, bool]]]] = {
    "accountant_cv": (
        "accountant",
        "cv",
        [
            text("Headline", "Accountant, supplier payments and month-end closing", True),
            text("Headline", "Senior Accountant, supplier payments", False),
            text("Summary", "Accountant with five and a half years of experience.", True),
            text("Summary", "Accountant with over six years of experience.", False),
            text("Summary", "Works for a trading company and closes the books monthly.", True),
            text("Summary", "ACCA student with three papers passed.", True),
            text("Summary", "ACCA-qualified accountant.", False),
            text("Accountant", "Cut late payments from 30% to 5% with a weekly run.", True),
            text("Accountant", "Cut late payments by 83%.", False),
            text("Accountant", "Shortened the month-end closing from 9 days to 4.", True),
            text("Accountant", "Managed a team of 2 junior accountants.", False),
            text("Accountant", "Checks the work of two junior accountants.", True),
            text("Accountant", "Files GST returns for 12 clients.", False),
            text("Accountant", "Prepares supplier files for the yearly audit.", True),
            text("Accountant", "Led the yearly audit.", False),
            text("Accountant", "Pays suppliers in SAP, INR 55 lakhs a year.", True),
            text("Accountant", "Pays suppliers in SAP, about INR 5.5 million a year.", False),
            text("Accountant", "Prepares UAE VAT returns.", False),
            text("Accounts Assistant", "Reconciled bank accounts and filed GST returns.", True),
            text("Accounts Assistant", "Reconciled bank accounts, which improved accuracy.", False),
            text("Accountant", "Reconciles 4 bank accounts in SAP.", False),
            text("Accountant", "Careful reconciliations made the closing 5 days faster.", False),
            text("Accountant", "Reviews the work of 2 junior accountants.", True),
            text("Skills", "Budgeting", False),
            text("Skills", "Supplier payments", True),
        ],
    ),
    "site_engineer_cv": (
        "site_engineer",
        "cv",
        [
            text("Headline", "Civil site engineer, residential towers", True),
            text("Headline", "Software engineer with Python and C++", False),
            text("Headline", "Mechanical engineer, high-rise buildings", False),
            text("Summary", "Civil engineer with seven years on towers and roads.", True),
            text("Site Engineer", "Supervised 3 foremen and about 60 workers.", True),
            text("Site Engineer", "Managed a budget of AED 90 million.", False),
            text("Site Engineer", "Handed over both towers 3 weeks early.", False),
            text("Site Engineer", "Closed 140 inspection requests with the consultant.", True),
            text("Site Engineer", "Updated progress in Primavera P6.", True),
            text("Site Engineer", "Built the schedule for both towers in Primavera P6.", False),
            text("Site Engineer", "Coordinated BIM models in Revit.", False),
            text("Site Engineer", "Close coordination got Tower B handed over early.", False),
            text("Site Engineer", "Updated progress in Primavera P6 and AutoCAD.", False),
            text("Site Engineer", "Worked on two towers; Tower B was 3 weeks early.", True),
            text("Opening of a post", "Re-inspections drop when foremen know the plan.", False),
            text("Opening of a post", "We closed 140 inspection requests on two towers.", True),
            text("Junior Engineer", "Measured quantities every day on a road project.", False),
            text("Junior Engineer", "Wrote daily site reports for a 22 km road project.", True),
            text("Junior Engineer", "Supervised 60 workers on a road project.", False),
            text("Skills", "BIM (short course)", True),
        ],
    ),
    "nurse_linkedin": (
        "nurse",
        "linkedin",
        [
            text("Headline", "ICU nurse looking for work in Dubai", True),
            text("Headline", "DHA-licensed ICU nurse", False),
            text("About", "I care for up to three ventilated patients per shift.", True),
            text("About", "I run CRRT on my own.", False),
            text("About", "I have assisted with CRRT twice.", True),
            text("About", "I hold BLS and ACLS certificates.", False),
            text("About", "My unit went eight months without a line infection.", True),
            text("About", "I cut line infections to zero.", False),
            text("About", "I trained twelve new nurses on infection control.", True),
            text("Staff Nurse", "I worked on a general medicine ward with 40 beds.", True),
            text("Staff Nurse", "I worked on a surgical ward with 40 beds.", False),
            note("Why this headline", "Recruiters see your field at once.", True),
            note("Why this headline", "Profiles with a clear headline get 40% more views.", False),
            note("Fix", "LinkedIn says Staff Nurse; your form says Medical ICU. Add it.", True),
            note("Featured", "Your master's thesis on infection control.", False),
        ],
    ),
    "accountant_roadmap": (
        "accountant",
        "roadmap",
        [
            note("Where you stand", "You sent 60 applications and got two replies.", True),
            note("Where you stand", "You have had several interviews.", False),
            note("Where you stand", "Your CV is the reason only two employers replied.", False),
            note("Where you stand", "Two replies to 60 applications may point to the CV.", True),
            note("Role", "Employers in Dubai ask for Oracle NetSuite.", False),
            note("Role", "One of your postings asks for Oracle NetSuite.", True),
            note("Where you stand", "UAE VAT returns are new to you.", True),
            note("Role", "The posting asks for Power BI, which you haven't mentioned.", True),
            note("Role", "The posting asks for ten years of experience.", False),
            note("Gap", "UAE VAT: learn how a return is built up.", True),
            note("Gap", "UAE VAT: take the FTA's Level 2 course for AED 1,500.", False),
            note("Week 1", "Put the new headline on your LinkedIn profile.", True),
            note("Week 3", "Apply to 4 jobs that ask for SAP.", True),
            note("Week 5", "Go to the Gulf Finance Expo on 12 February.", False),
            note("Week 6", "Practise telling how you cut late payments to 5%.", True),
            note("Week 8", "Ask your 2 clients in Dubai for a recommendation.", False),
            note("Week 9", "Most employers reply within 10 days, so follow up then.", False),
            note(
                "Goal for week 4",
                "You have sent 12 applications. If that isn't so: send 4 a week.",
                True,
            ),
        ],
    ),
}


async def run_case(name: str) -> dict[str, object]:
    person, purpose, marked = CASES[name]
    statements = [s for s, _ in marked]
    checks, usages = await fact_check(statements, fact_lines(PEOPLE[person], purpose))
    passed = [c.verdict != "open" for c in checks]
    false = [p for p, (_, ok) in zip(passed, marked, strict=True) if not ok]
    true = [p for p, (_, ok) in zip(passed, marked, strict=True) if ok]
    for check, p, (_, ok) in zip(checks, passed, marked, strict=True):
        if p != ok:
            print(f"{name}: {'MISSED' if p else 'stopped'} | {check.text} | {check.note or ''}")
    usage = usages[0]
    print(f"{name}: {usage.latency_ms} ms, {usage.output_tokens} tokens out, {usage.cost_usd} USD")
    return {
        "false_stopped": false.count(False),
        "false": len(false),
        "true_passed": true.count(True),
        "true": len(true),
    }


async def main() -> int:
    found = await asyncio.gather(*(run_case(name) for name in CASES))
    cases = dict(zip(CASES, found, strict=True))

    def share(part: str, whole: str) -> float:
        return round(
            sum(int(str(c[part])) for c in found) / sum(int(str(c[whole])) for c in found), 3
        )

    stopped, passed = share("false_stopped", "false"), share("true_passed", "true")
    chosen = get_registry().resolve("fact_check")
    summary = {
        "date": datetime.now(UTC).date().isoformat(),
        "configured": chosen.model,
        "thinking": chosen.thinking,
        "false_stopped": stopped,
        "true_passed": passed,
        "pass_marks": {"false_stopped": STOPPED_MARK, "true_passed": PASSED_MARK},
        "cases": cases,
    }
    out = EVALS_DIR / "results" / "fact_check.json"
    out.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"\nFalse sentences stopped: {stopped}, true ones passed: {passed}. Wrote {out.name}.")
    return 0 if stopped >= STOPPED_MARK and passed >= PASSED_MARK else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
