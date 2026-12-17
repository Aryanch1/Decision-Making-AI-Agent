"""Verdict command line: govern a decision from a JSON file or the sample.

Usage:
  python cli.py --sample
  python cli.py --file examples/sample-decision.json
  python cli.py --sample --challenge   (uses GEMINI_API_KEY if set)
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from app import format_report  # noqa: E402
from decision_engine import analyze_decision, gemini_challenge, sample_decision  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description="Verdict decision governance CLI")
    parser.add_argument("--sample", action="store_true", help="govern the built in sample decision")
    parser.add_argument("--file", help="path to a decision JSON file")
    parser.add_argument("--challenge", action="store_true", help="add a Gemini explain and challenge pass")
    parser.add_argument("--json", action="store_true", help="print the full report as JSON")
    args = parser.parse_args()

    if args.file:
        with open(args.file, encoding="utf-8") as fh:
            data = json.load(fh)
    else:
        data = sample_decision()
    report = analyze_decision(data)
    if not report["ok"]:
        print("Not ready to govern:")
        for error in report["errors"]:
            print(f"  - {error}")
        return 1
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(format_report(report))
    if args.challenge:
        result = gemini_challenge(report)
        print(f"\nGemini challenge ({result['mode']} mode):\n{result['text']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
