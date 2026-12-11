"""Tests for ticket_layout.py: one named fixture per finding.

Run from the repository root:

    python3 -m unittest discover -s tools/jira -p 'test_*.py'
"""

import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import ticket_layout  # noqa: E402

HERE = Path(__file__).parent
FIXTURES = HERE / "fixtures"

GOOD = """This is part of story PROJ-1 'A story'.

## TL;DR

The page is slow for every admin. This ticket makes the list load in pages. Admins see the first rows at once.

## Why

Plain words.

# Build contract

## Acceptance criteria

- [ ] The list loads 50 rows per page.

## Seams

- The list endpoint.

# Agent brief

- `ListResource` returns everything today.

# Refinement log

- 2026-01-01: first version.
"""


def codes(markdown):
    return [code for code, _ in ticket_layout.check(markdown)[1]]


class GoodTicket(unittest.TestCase):
    def test_a_ticket_in_the_layout_is_clean(self):
        self.assertEqual((ticket_layout.CLEAN, []), ticket_layout.check(GOOD))

    def test_the_published_example_ticket_is_clean(self):
        text = (FIXTURES / "example-ticket.md").read_text(encoding="utf-8")
        self.assertEqual((ticket_layout.CLEAN, []), ticket_layout.check(text))


class Findings(unittest.TestCase):
    def test_a_no_tldr_section(self):
        text = GOOD.replace("## TL;DR", "## Summary")
        self.assertEqual(["no-tldr"], codes(text))

    def test_b_tldr_of_more_than_three_sentences(self):
        text = GOOD.replace("Admins see the first rows at once.", "Admins see the first rows at once. Nothing else changes.")
        self.assertEqual(["tldr-too-long"], codes(text))

    def test_c_backtick_in_the_tldr(self):
        text = GOOD.replace("makes the list load in pages", "makes `ListResource` load in pages")
        self.assertEqual(["tldr-code-name"], codes(text))

    def test_d_two_acceptance_criteria_headings(self):
        text = GOOD + "\n### Acceptance criteria\n\n1. An older list.\n"
        self.assertEqual(["multiple-criteria"], codes(text))

    def test_d_a_bold_line_counts_as_a_second_criteria_heading(self):
        text = GOOD + "\n**Acceptance criteria:**\n\n- [ ] A second list.\n"
        self.assertEqual(["multiple-criteria"], codes(text))

    def test_e_two_seams_headings(self):
        text = GOOD + "\n### Seams\n\n- An older list.\n"
        self.assertEqual(["multiple-seams"], codes(text))

    def test_f_criteria_section_without_a_list_item(self):
        text = GOOD.replace("- [ ] The list loads 50 rows per page.", "The list should load in pages.")
        self.assertEqual(["criteria-no-list"], codes(text))

    def test_no_acceptance_criteria_section_at_all(self):
        text = GOOD.replace("## Acceptance criteria\n\n- [ ] The list loads 50 rows per page.\n\n", "")
        self.assertEqual(["no-criteria"], codes(text))

    def test_criteria_grouped_under_sub_headings_still_have_a_list(self):
        grouped = "## Acceptance criteria\n\n### Backend\n\n- [ ] Limit calls.\n\n### Frontend\n\n- [ ] No run on open.\n"
        text = GOOD.replace("## Acceptance criteria\n\n- [ ] The list loads 50 rows per page.\n", grouped)
        self.assertEqual([], codes(text))

    def test_criteria_grouped_under_bold_lines_still_have_a_list(self):
        grouped = "## Acceptance criteria\n\n**Backend**\n\n- [ ] Limit calls.\n"
        text = GOOD.replace("## Acceptance criteria\n\n- [ ] The list loads 50 rows per page.\n", grouped)
        self.assertEqual([], codes(text))

    def test_a_same_level_heading_still_ends_the_criteria_section(self):
        text = GOOD.replace("- [ ] The list loads 50 rows per page.\n\n## Seams", "## Seams")
        text = text.replace("- The list endpoint.", "- The list endpoint.\n- [ ] Not a criterion.")
        self.assertEqual(["criteria-no-list"], codes(text))

    def test_abbreviations_do_not_end_a_tldr_sentence(self):
        text = GOOD.replace(
            "The page is slow for every admin.",
            "The page is slow for every admin, e.g. on every open, i.e. always (cf. the old list vs. ASR).",
        )
        self.assertEqual([], codes(text))

    def test_headings_inside_a_code_block_are_not_headings(self):
        text = GOOD + "\n```\n## Seams\n## Acceptance criteria\n```\n"
        self.assertEqual([], codes(text))


class CannotEvaluate(unittest.TestCase):
    def test_an_empty_file_is_not_clean(self):
        self.assertEqual(ticket_layout.CANNOT_EVALUATE, ticket_layout.check("  \n")[0])

    def test_an_unclosed_code_block_is_not_clean(self):
        text = GOOD.replace("## Why", "```\n## Why")
        self.assertEqual(ticket_layout.CANNOT_EVALUATE, ticket_layout.check(text)[0])


class CommandLine(unittest.TestCase):
    def run_on(self, name):
        return subprocess.run(
            [sys.executable, str(HERE / "ticket_layout.py"), str(FIXTURES / name)],
            capture_output=True, text=True, check=False,
        )

    def test_clean_file_exits_0_with_an_ok_line(self):
        done = self.run_on("example-ticket.md")
        self.assertEqual(0, done.returncode, done.stdout + done.stderr)
        self.assertTrue(done.stdout.strip().splitlines()[-1].startswith("OK:"))

    def test_findings_exit_1_and_name_each_finding(self):
        done = self.run_on("two-criteria-lists.md")
        self.assertEqual(1, done.returncode, done.stdout + done.stderr)
        self.assertIn("multiple-criteria", done.stdout)
        self.assertIn("multiple-seams", done.stdout)
        self.assertTrue(done.stdout.strip().splitlines()[-1].startswith("FINDINGS:"))

    def test_missing_file_exits_2(self):
        done = self.run_on("no-such-file.md")
        self.assertEqual(2, done.returncode)
        self.assertTrue(done.stdout.strip().splitlines()[-1].startswith("CANNOT EVALUATE:"))


if __name__ == "__main__":
    unittest.main()
