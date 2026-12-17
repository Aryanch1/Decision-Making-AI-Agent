"""Verdict desktop app for Windows (also runs anywhere Python runs).

A complete decision governance workspace: define the decision, set the
goal and constraints, score every option including doing nothing, then
read the recommendation with confidence, bias checks, sensitivity,
action plan and audit trail. History is saved locally as JSON.

Gemini is optional. Set the GEMINI_API_KEY environment variable to get
a live explain and challenge pass; without it the app runs the full
offline engine and labels the challenge as demo mode.
"""
from __future__ import annotations

import json
import os
import sys
import tkinter as tk
from tkinter import messagebox, ttk

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from decision_engine import analyze_decision, gemini_challenge, sample_decision  # noqa: E402

HISTORY_FILE = os.path.join(os.path.expanduser("~"), ".verdict-history.json")
INK = "#10131f"
GOLD = "#d9a441"
PAPER = "#f6f1e7"


def load_history():
    try:
        with open(HISTORY_FILE, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return []


def save_history(items):
    with open(HISTORY_FILE, "w", encoding="utf-8") as fh:
        json.dump(items[-100:], fh, indent=2)


def format_report(report):
    lines = []
    rec = report["recommendation"]
    lines.append(f"VERDICT: {rec['option']}")
    lines.append(f"Confidence: {rec['confidence']} percent ({rec['confidenceLabel']})")
    lines.append("")
    lines.append("Why:")
    lines += [f"  - {r}" for r in rec["reasons"]]
    lines.append(f"What would change it: {rec['whatWouldChangeIt']}")
    lines.append("")
    lines.append("Ranking (final score blends weighted criteria and expected value):")
    for i, o in enumerate(report["ranked"], 1):
        lines.append(
            f"  {i}. {o['name']}  score {o['finalScore']}/10  criteria {o['weightedScore']}  "
            f"expected value {o['expectedValue']}  worst {o['worstCase']}  best {o['bestCase']}")
        if o["pros"]:
            lines.append(f"     Pros: {'; '.join(o['pros'])}")
        if o["cons"]:
            lines.append(f"     Cons: {'; '.join(o['cons'])}")
    lines.append("")
    lines.append("Regret check (worst case distance from the best possible outcome):")
    lines += [f"  - {r['name']}: worst {r['worstCase']}, max regret {r['maxRegret']}" for r in report["regret"]]
    lines.append("")
    lines.append(f"Sensitivity: winner stable in {report['sensitivity']['stabilityPercent']} percent of scenarios.")
    lines.append("")
    lines.append("Bias checks:")
    lines += [f"  - {b['name']}: {b['why']} Test: {b['test']}" for b in report["biases"]]
    lines.append("")
    lines.append("Evidence and assumptions:")
    if report["evidence"]["assumptions"]:
        lines += [f"  - {a['text']} ({a['confidence']} percent) {a['verdict']}"
                  for a in report["evidence"]["assumptions"]]
    else:
        lines.append("  - None recorded. Add assumptions to strengthen confidence.")
    lines.append("")
    lines.append("Action plan:")
    lines += [f"  - [{s['due']}] {s['step']} (owner: {s['owner']})" for s in report["actionPlan"]]
    lines.append("")
    lines.append(f"Review date: {report['reviewDate']}")
    lines.append("")
    lines.append("Audit trail:")
    lines += [f"  - {a['at']} {a['event']}: {a['detail']}" for a in report["auditTrail"]]
    return "\n".join(lines)


class VerdictApp(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Verdict - Decision Making AI Agent")
        self.geometry("1080x760")
        self.configure(bg=INK)
        self.report = None
        self._build()

    def _field(self, parent, label, row, height=1):
        tk.Label(parent, text=label, bg=INK, fg=GOLD, font=("Segoe UI", 10, "bold")).grid(
            row=row, column=0, sticky="w", pady=(8, 2))
        if height == 1:
            widget = tk.Entry(parent, font=("Segoe UI", 11), bg=PAPER, fg=INK)
        else:
            widget = tk.Text(parent, height=height, font=("Segoe UI", 10), bg=PAPER, fg=INK, wrap="word")
        widget.grid(row=row + 1, column=0, sticky="ew")
        return widget

    def _build(self):
        left = tk.Frame(self, bg=INK, padx=18, pady=14)
        left.pack(side="left", fill="y")
        left.columnconfigure(0, weight=1)
        tk.Label(left, text="VERDICT", bg=INK, fg=GOLD, font=("Georgia", 26, "bold")).grid(row=0, column=0, sticky="w")
        tk.Label(left, text="Decision Making AI Agent", bg=INK, fg=PAPER, font=("Segoe UI", 11)).grid(row=1, column=0, sticky="w")
        mode = "Gemini live (key found in environment)" if os.environ.get("GEMINI_API_KEY") else "Demo mode: offline engine, no Gemini key set"
        tk.Label(left, text=mode, bg=INK, fg="#9aa3b8", font=("Segoe UI", 9)).grid(row=2, column=0, sticky="w", pady=(2, 6))

        self.title_in = self._field(left, "Decision title", 3)
        self.question_in = self._field(left, "Decision question", 5, height=2)
        self.goal_in = self._field(left, "Goal it must serve", 7, height=2)
        self.constraints_in = self._field(left, "Constraints (one per line)", 9, height=2)
        tk.Label(left, text="Options as JSON (edit names, costs, benefits, odds, scores)",
                 bg=INK, fg=GOLD, font=("Segoe UI", 10, "bold")).grid(row=11, column=0, sticky="w", pady=(8, 2))
        self.options_in = tk.Text(left, height=12, width=52, font=("Consolas", 9), bg=PAPER, fg=INK, wrap="none")
        self.options_in.grid(row=12, column=0, sticky="ew")

        buttons = tk.Frame(left, bg=INK)
        buttons.grid(row=13, column=0, sticky="ew", pady=12)
        ttk.Button(buttons, text="Load sample", command=self.load_sample).pack(side="left", padx=(0, 8))
        ttk.Button(buttons, text="Govern this decision", command=self.analyze).pack(side="left", padx=(0, 8))
        ttk.Button(buttons, text="Gemini challenge", command=self.challenge).pack(side="left")

        right = tk.Frame(self, bg=INK, padx=10, pady=14)
        right.pack(side="right", fill="both", expand=True)
        tk.Label(right, text="Governed report", bg=INK, fg=GOLD, font=("Segoe UI", 11, "bold")).pack(anchor="w")
        self.output = tk.Text(right, font=("Consolas", 10), bg=PAPER, fg=INK, wrap="word")
        self.output.pack(fill="both", expand=True, pady=(6, 8))
        tk.Label(right, text="History (saved on this computer)", bg=INK, fg=GOLD, font=("Segoe UI", 11, "bold")).pack(anchor="w")
        self.history_box = tk.Listbox(right, height=6, font=("Segoe UI", 10), bg=PAPER, fg=INK)
        self.history_box.pack(fill="x", pady=(6, 0))
        self.history_box.bind("<<ListboxSelect>>", self.open_history)
        self.refresh_history()
        self.load_sample()

    def _get(self, widget):
        if isinstance(widget, tk.Text):
            return widget.get("1.0", "end").strip()
        return widget.get().strip()

    def load_sample(self):
        sample = sample_decision()
        for widget, value in ((self.title_in, sample["title"]),):
            widget.delete(0, "end")
            widget.insert(0, value)
        for widget, value in ((self.question_in, sample["question"]), (self.goal_in, sample["goal"]),
                              (self.constraints_in, "\n".join(sample["constraints"]))):
            widget.delete("1.0", "end")
            widget.insert("1.0", value)
        self.options_in.delete("1.0", "end")
        self.options_in.insert("1.0", json.dumps(
            {"criteria": sample["criteria"], "options": sample["options"],
             "assumptions": sample["assumptions"]}, indent=1))

    def analyze(self):
        try:
            extra = json.loads(self._get(self.options_in))
        except ValueError as exc:
            messagebox.showerror("Options JSON", f"The options box is not valid JSON: {exc}")
            return
        data = {
            "title": self._get(self.title_in), "question": self._get(self.question_in),
            "goal": self._get(self.goal_in),
            "constraints": [c.strip() for c in self._get(self.constraints_in).splitlines() if c.strip()],
            "criteria": extra.get("criteria"), "options": extra.get("options"),
            "assumptions": extra.get("assumptions"),
        }
        report = analyze_decision(data)
        if not report["ok"]:
            messagebox.showerror("Not ready to govern", "\n".join(report["errors"]))
            return
        self.report = report
        self.output.delete("1.0", "end")
        self.output.insert("1.0", format_report(report))
        history = load_history()
        history.append(report)
        save_history(history)
        self.refresh_history()

    def challenge(self):
        if not self.report:
            messagebox.showinfo("Govern first", "Run Govern this decision first, then ask Gemini to challenge it.")
            return
        try:
            result = gemini_challenge(self.report)
        except Exception as exc:  # network or API error: report plainly, keep offline report
            messagebox.showerror("Gemini challenge failed", str(exc))
            return
        self.output.insert("end", f"\n\nGemini challenge ({result['mode']} mode):\n{result['text']}\n")
        self.output.see("end")

    def refresh_history(self):
        self.history = load_history()
        self.history_box.delete(0, "end")
        for item in reversed(self.history):
            self.history_box.insert("end", f"{item.get('createdAt', '')[:10]}  {item.get('title', '')}  ->  {item.get('winner', '')}")

    def open_history(self, _event):
        selection = self.history_box.curselection()
        if not selection:
            return
        item = list(reversed(self.history))[selection[0]]
        self.report = item
        self.output.delete("1.0", "end")
        self.output.insert("1.0", format_report(item))


if __name__ == "__main__":
    VerdictApp().mainloop()
