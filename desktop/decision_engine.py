"""Verdict decision governance engine (Python mirror of lib/engine.js).

Pure, offline, deterministic. Gemini only explains and challenges;
the engine decides. Same structure with or without a key.
"""
from __future__ import annotations

import copy
import json
import os
import urllib.request
from datetime import datetime, timedelta, timezone

DEFAULT_CRITERIA = [
    {"name": "Impact on goal", "weight": 30},
    {"name": "Cost efficiency", "weight": 20},
    {"name": "Speed", "weight": 15},
    {"name": "Risk safety", "weight": 20},
    {"name": "Reversibility", "weight": 15},
]


def _clamp(v, lo, hi):
    try:
        v = float(v)
    except (TypeError, ValueError):
        v = 0.0
    return min(hi, max(lo, v))


def validate_decision(data):
    errors = []
    if not isinstance(data, dict):
        return ["Decision input is missing."]
    if not str(data.get("title", "")).strip():
        errors.append("Give the decision a clear title.")
    if not str(data.get("question", "")).strip():
        errors.append("State the decision as one clear question.")
    if not str(data.get("goal", "")).strip():
        errors.append("State the goal this decision must serve.")
    options = data.get("options") or []
    if len(options) < 2:
        errors.append("Add at least two options, including doing nothing.")
    for i, o in enumerate(options):
        if not str(o.get("name", "")).strip():
            errors.append(f"Option {i + 1} needs a name.")
        p = o.get("probability")
        if p is not None and not 0 <= float(p) <= 1:
            errors.append(f'Option "{o.get("name")}" probability must be between 0 and 1.')
    return errors


def normalize_weights(criteria):
    total = sum(max(0.0, float(c.get("weight", 0) or 0)) for c in criteria) or 1.0
    return [
        {"name": c["name"], "weight": max(0.0, float(c.get("weight", 0) or 0)),
         "share": max(0.0, float(c.get("weight", 0) or 0)) / total}
        for c in criteria
    ]


def score_option(option, criteria):
    scores = option.get("scores") or {}
    weighted = 0.0
    breakdown = []
    for c in criteria:
        raw = _clamp(scores.get(c["name"], 5), 0, 10)
        weighted += raw * c["share"]
        breakdown.append({"criterion": c["name"], "score": raw,
                          "weightShare": round(c["share"] * 100, 2),
                          "contribution": round(raw * c["share"], 2)})
    cost = max(0.0, float(option.get("cost", 0) or 0))
    benefit = max(0.0, float(option.get("benefit", 0) or 0))
    probability = _clamp(option.get("probability", 0.7), 0, 1)
    downside = max(0.0, float(option.get("downside", 0) or 0))
    expected_value = probability * benefit - cost - (1 - probability) * downside
    return {
        "name": str(option["name"]).strip(),
        "description": str(option.get("description", "")),
        "isDoNothing": bool(option.get("isDoNothing")),
        "pros": [p for p in (option.get("pros") or []) if p],
        "cons": [c for c in (option.get("cons") or []) if c],
        "cost": cost, "benefit": benefit, "probability": probability,
        "risk": _clamp(option.get("risk", 5), 0, 10), "downside": downside,
        "effortHours": max(0.0, float(option.get("effortHours", 0) or 0)),
        "reversible": option.get("reversible", True) is not False,
        "weightedScore": round(weighted, 2), "breakdown": breakdown,
        "expectedValue": round(expected_value, 2),
        "worstCase": round(-cost - downside, 2),
        "bestCase": round(benefit - cost, 2),
        "costBenefitRatio": round(probability * benefit / cost, 2) if cost > 0 else None,
    }


def rank_options(scored):
    max_ev = max([o["expectedValue"] for o in scored] + [0])
    min_ev = min([o["expectedValue"] for o in scored] + [0])
    span = (max_ev - min_ev) or 1
    ranked = []
    for o in scored:
        ev_scaled = round(((o["expectedValue"] - min_ev) / span) * 10, 2)
        ranked.append({**o, "evScaled": ev_scaled,
                       "finalScore": round(0.6 * o["weightedScore"] + 0.4 * ev_scaled, 2)})
    return sorted(ranked, key=lambda o: o["finalScore"], reverse=True)


def sensitivity_test(data, criteria, base_winner):
    flips, scenarios = [], []

    def run(label, mutate):
        copy_data = copy.deepcopy(data)
        mutate(copy_data)
        crit = normalize_weights(copy_data.get("criteria") or DEFAULT_CRITERIA)
        ranked = rank_options([score_option(o, crit) for o in copy_data["options"]])
        winner = ranked[0]["name"]
        scenarios.append({"label": label, "winner": winner, "flipped": winner != base_winner})
        if winner != base_winner:
            flips.append(label)

    for i, c in enumerate(criteria):
        run(f'Weight of "{c["name"]}" up 25 percent',
            lambda d, i=i: d["criteria"][i].__setitem__("weight", float(d["criteria"][i].get("weight", 0) or 0) * 1.25))
        run(f'Weight of "{c["name"]}" down 25 percent',
            lambda d, i=i: d["criteria"][i].__setitem__("weight", float(d["criteria"][i].get("weight", 0) or 0) * 0.75))
    run("All success probabilities down 15 points",
        lambda d: [o.__setitem__("probability", _clamp(float(o.get("probability", 0.7)) - 0.15, 0, 1)) for o in d["options"]])
    run("All costs up 30 percent",
        lambda d: [o.__setitem__("cost", float(o.get("cost", 0) or 0) * 1.3) for o in d["options"]])
    run("All benefits down 30 percent",
        lambda d: [o.__setitem__("benefit", float(o.get("benefit", 0) or 0) * 0.7) for o in d["options"]])
    stability = round((len(scenarios) - len(flips)) / len(scenarios) * 100, 2) if scenarios else 100
    return {"scenarios": scenarios, "flips": flips, "stabilityPercent": stability}


def bias_checks(data, ranked):
    text = " ".join([str(data.get("title", "")), str(data.get("question", "")), str(data.get("goal", ""))]
                    + [f'{o.get("name", "")} {o.get("description", "")}' for o in data.get("options") or []]).lower()
    winner = ranked[0]
    flags = []

    def add(name, why, test):
        flags.append({"name": name, "why": why, "test": test})

    if any(k in text for k in ("already spent", "already paid", "already invested", "sunk")):
        add("Sunk cost fallacy", "Your wording mentions money or time already spent.",
            "Are you favouring an option only because you already spent money or time on it?")
    if all(not (o.get("cons") or []) for o in data.get("options") or []):
        add("Confirmation bias", "No option lists any cons, so the downside has not been argued yet.",
            "Did you look for evidence against your favourite option?")
    if winner["isDoNothing"]:
        add("Status quo bias", "Doing nothing won. That can be right, but it is also the most comfortable answer.",
            "Would you still pick doing nothing if it were presented as a brand new option?")
    if any(float(o.get("probability", 0) or 0) > 0.9 for o in data.get("options") or []):
        add("Overconfidence", "At least one option claims over 90 percent success odds.",
            "What base rate from similar decisions supports those odds?")
    if any(k in text for k in ("recently", "last week", "yesterday", "trending")):
        add("Recency bias", "Your wording leans on a recent event.",
            "Is a recent event weighing more than the longer track record?")
    if any(not float(o.get("effortHours", 0) or 0) > 0 and not o.get("isDoNothing") for o in data.get("options") or []):
        add("Planning fallacy", "At least one active option has no effort estimate.",
            "Did you add buffer for delays and unknowns?")
    if not flags:
        add("No bias flags raised", "The wording and numbers did not trip any check.",
            "Still ask one person who disagrees with you before committing.")
    return flags


def evidence_check(data):
    checked = []
    for a in data.get("assumptions") or []:
        if not str(a.get("text", "")).strip():
            continue
        confidence = _clamp(a.get("confidence", 50), 0, 100)
        evidence = str(a.get("evidence", "")).strip()
        verdict = ("No evidence recorded. Treat as a guess." if not evidence
                   else "Supported and fairly confident." if confidence >= 70
                   else "Some evidence, low confidence. Verify before committing.")
        checked.append({"text": str(a["text"]).strip(), "confidence": confidence,
                        "evidence": evidence, "verdict": verdict})
    avg = round(sum(a["confidence"] for a in checked) / len(checked), 2) if checked else None
    return {"assumptions": checked, "averageConfidence": avg,
            "unsupportedCount": sum(1 for a in checked if not a["evidence"])}


def action_plan(data, winner, start=None):
    owner = str(data.get("owner") or "You").strip() or "You"
    start = start or datetime.now(timezone.utc)
    day = lambda n: (start + timedelta(days=n)).date().isoformat()
    if winner["isDoNothing"]:
        return [
            {"step": "Write down why doing nothing is the decision, and what would change it", "owner": owner, "due": day(1)},
            {"step": "Set a trigger: the signal that reopens this decision", "owner": owner, "due": day(2)},
            {"step": "Review the trigger and the numbers again", "owner": owner, "due": day(14)},
        ]
    return [
        {"step": f'Commit: confirm "{winner["name"]}" is the chosen option and tell anyone affected', "owner": owner, "due": day(1)},
        {"step": "First concrete step toward the chosen option (smallest useful action)", "owner": owner, "due": day(2)},
        {"step": "Check the riskiest assumption against real evidence", "owner": owner, "due": day(5)},
        {"step": "Midpoint check: cost, benefit and probability still match the model?", "owner": owner, "due": day(14)},
        {"step": "Outcome review: compare result with expected value and record the lesson", "owner": owner, "due": day(30)},
    ]


def analyze_decision(data, now=None):
    errors = validate_decision(data)
    if errors:
        return {"ok": False, "errors": errors}
    now = now or datetime.now(timezone.utc)
    criteria = normalize_weights(data.get("criteria") or DEFAULT_CRITERIA)
    ranked = rank_options([score_option(o, criteria) for o in data["options"]])
    winner, runner_up = ranked[0], ranked[1] if len(ranked) > 1 else None
    margin = round(winner["finalScore"] - runner_up["finalScore"], 2) if runner_up else winner["finalScore"]
    sensitivity = sensitivity_test(data, criteria, winner["name"])
    evidence = evidence_check(data)
    best_possible = max(o["bestCase"] for o in ranked)
    regret = [{"name": o["name"], "worstCase": o["worstCase"],
               "maxRegret": round(best_possible - o["worstCase"], 2)} for o in ranked]
    confidence = 40 + min(25, margin * 8) + (sensitivity["stabilityPercent"] - 50) * 0.3
    if evidence["averageConfidence"] is not None:
        confidence += (evidence["averageConfidence"] - 50) * 0.2
    confidence -= evidence["unsupportedCount"] * 4
    confidence = int(round(_clamp(confidence, 5, 97)))
    label = "High" if confidence >= 75 else "Medium" if confidence >= 55 else "Low"
    stamp = now.isoformat()
    review = (now + timedelta(days=30)).date().isoformat()
    reasons = [
        f'Highest final score ({winner["finalScore"]} of 10), blending weighted criteria '
        f'({winner["weightedScore"]}) and expected value ({winner["expectedValue"]}).',
    ]
    if runner_up:
        reasons.append(f'Beats "{runner_up["name"]}" by {margin} points.')
    reasons.append(f'Expected value {winner["expectedValue"]} in your units, worst case '
                   f'{winner["worstCase"]}, best case {winner["bestCase"]}.')
    reasons.append("The move is reversible, so a wrong call is recoverable." if winner["reversible"]
                   else "The move is hard to reverse, so the bar for evidence should be higher.")
    reasons.append(f'Winner stays the same in {sensitivity["stabilityPercent"]} percent of sensitivity scenarios.')
    return {
        "ok": True, "id": f"decision-{int(now.timestamp() * 1000)}", "createdAt": stamp,
        "title": str(data["title"]).strip(), "question": str(data["question"]).strip(),
        "goal": str(data["goal"]).strip(),
        "constraints": [c for c in (data.get("constraints") or []) if c],
        "deadline": data.get("deadline"), "criteria": criteria, "ranked": ranked,
        "winner": winner["name"], "runnerUp": runner_up["name"] if runner_up else None,
        "margin": margin, "regret": regret, "sensitivity": sensitivity,
        "evidence": evidence, "biases": bias_checks(data, ranked),
        "recommendation": {
            "option": winner["name"], "confidence": confidence, "confidenceLabel": label,
            "reasons": reasons,
            "whatWouldChangeIt": ("The answer flips when: " + "; ".join(sensitivity["flips"][:3]) + "."
                                  if sensitivity["flips"] else
                                  "No tested change in weights, costs, benefits or odds flips the answer."),
        },
        "actionPlan": action_plan(data, winner, now), "reviewDate": review,
        "auditTrail": [
            {"at": stamp, "event": "Decision defined", "detail": str(data["question"]).strip()},
            {"at": stamp, "event": "Options scored",
             "detail": f'{len(ranked)} options across {len(criteria)} weighted criteria'},
            {"at": stamp, "event": "Recommendation issued",
             "detail": f'{winner["name"]} at {confidence} percent confidence'},
            {"at": stamp, "event": "Review scheduled", "detail": review},
        ],
    }


def sample_decision():
    return {
        "title": "Take the contract role or keep building products?",
        "question": "Should I take a 6 month contract role, keep building my own products, or do nothing for now?",
        "goal": "Grow income and career proof over the next 12 months without burning out",
        "constraints": ["Keep evenings free for family", "No relocation"],
        "owner": "Aryan",
        "criteria": [dict(c) for c in DEFAULT_CRITERIA],
        "options": [
            {"name": "Take the contract role", "cost": 20, "benefit": 90, "downside": 30,
             "probability": 0.8, "risk": 4, "effortHours": 960, "reversible": True,
             "pros": ["Steady income", "Strong resume proof"], "cons": ["Less product time"],
             "scores": {"Impact on goal": 8, "Cost efficiency": 7, "Speed": 6, "Risk safety": 8, "Reversibility": 7}},
            {"name": "Build products full time", "cost": 45, "benefit": 140, "downside": 60,
             "probability": 0.45, "risk": 8, "effortHours": 1200, "reversible": True,
             "pros": ["Full ownership", "Uncapped upside"], "cons": ["Income uncertain"],
             "scores": {"Impact on goal": 9, "Cost efficiency": 5, "Speed": 5, "Risk safety": 4, "Reversibility": 8}},
            {"name": "Do nothing for now", "isDoNothing": True, "cost": 5, "benefit": 15, "downside": 10,
             "probability": 0.9, "risk": 3, "effortHours": 0, "reversible": True,
             "pros": ["No commitment"], "cons": ["Momentum stalls"],
             "scores": {"Impact on goal": 3, "Cost efficiency": 8, "Speed": 9, "Risk safety": 9, "Reversibility": 10}},
        ],
        "assumptions": [
            {"text": "The contract allows side projects", "confidence": 70, "evidence": "Recruiter confirmed in writing"},
            {"text": "Products can reach steady revenue in 6 months", "confidence": 40, "evidence": ""},
        ],
    }


def gemini_challenge(report, api_key=None, model="gemini-2.5-flash"):
    """Ask Gemini to explain and challenge a finished report.

    The key comes only from the GEMINI_API_KEY environment variable
    (or an explicit argument from the user's own settings). Without a
    key this returns a clearly labelled demo response.
    """
    key = api_key or os.environ.get("GEMINI_API_KEY", "").strip()
    summary = {
        "title": report.get("title"), "question": report.get("question"),
        "goal": report.get("goal"), "winner": report.get("winner"),
        "confidence": (report.get("recommendation") or {}).get("confidence"),
        "ranked": [{"name": o["name"], "finalScore": o["finalScore"],
                    "expectedValue": o["expectedValue"]} for o in report.get("ranked", [])],
        "biases": [b["name"] for b in report.get("biases", [])],
    }
    if not key:
        return {"mode": "demo",
                "text": ("Demo mode: no GEMINI_API_KEY is set, so this is the offline challenge. "
                         f'The engine picked "{summary["winner"]}". Before you commit, argue the '
                         "opposite side out loud for two minutes, name the evidence that would "
                         "change your mind, and check the riskiest assumption against a real source. "
                         "Set GEMINI_API_KEY to get a live Gemini challenge instead.")}
    prompt = (
        "You are a decision coach. Explain this governed decision in plain words, then challenge "
        "the thinking hard: weakest assumption, missing option, bias risk, and what evidence would "
        "flip the answer. Do not just agree. Keep it under 300 words.\n\n"
        + json.dumps(summary, indent=2)
    )
    body = json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode()
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=body, headers={"Content-Type": "application/json", "x-goog-api-key": key},
        method="POST")
    with urllib.request.urlopen(req, timeout=60) as resp:
        payload = json.loads(resp.read().decode())
    text = payload["candidates"][0]["content"]["parts"][0]["text"]
    return {"mode": "live", "text": text}
