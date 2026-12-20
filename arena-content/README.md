# Thinkr Arena content (drafts)

Draft game content for Thinkr Arena, made overnight starting Dec 20, 2026 (Cami: "work on them all night completing most popular classes").
Nothing here is live. This folder is outside `tutoring-site/`, so Netlify never serves it. Every item starts as `"status": "draft"`
and must be checked by Cami or a tutor who aced the class before it goes into the game.

## The queue (most popular classes first)

Work top to bottom. A class is done when its file exists and passes the checklist below. Mark it `[x]` here when done.

- [ ] sat-math — SAT Math
- [ ] sat-reading-writing — SAT Reading and Writing
- [ ] ap-calculus-ab — AP Calculus AB
- [ ] ap-calculus-bc — AP Calculus BC
- [ ] apush — AP US History
- [ ] ap-biology — AP Biology
- [ ] ap-chemistry — AP Chemistry
- [ ] ap-world-history — AP World History: Modern
- [ ] ap-english-language — AP English Language and Composition
- [ ] ap-psychology — AP Psychology
- [ ] ap-statistics — AP Statistics
- [ ] ap-physics-1 — AP Physics 1
- [ ] algebra-2 — Algebra 2
- [ ] geometry — Geometry
- [ ] precalculus — Precalculus
- [ ] chemistry — Chemistry (high school)
- [ ] biology — Biology (high school)
- [ ] algebra-1 — Algebra 1

## One file per class: `<slug>.json`

```json
{
  "class": "AP Calculus BC",
  "slug": "ap-calculus-bc",
  "made": "2026-12-20",
  "status": "draft",
  "thinkrillion": [
    {
      "ladder": 1,
      "questions": [
        {"rung": 1, "q": "What is the derivative of x³?", "options": ["3x²", "x²", "3x³", "x⁴/4"], "answer": 0,
         "why": "Power rule: bring the 3 down and subtract 1 from the exponent.",
         "hint": "Exponent comes down front.", "unit": "Derivatives", "source": "College Board AP Calculus BC CED, Unit 2", "status": "draft"}
      ]
    }
  ],
  "terminal": [
    {"word": "TANGENT", "clue": "A line that touches a curve at a point and has the same slope there.", "unit": "Derivatives", "status": "draft"}
  ],
  "links": [
    {"groups": [
      {"name": "Convergence tests", "words": ["RATIO", "ROOT", "INTEGRAL", "COMPARISON"], "why": "Ways to check if a series converges."},
      {"name": "Derivative rules", "words": ["PRODUCT", "QUOTIENT", "CHAIN", "POWER"], "why": "Rules for taking derivatives."},
      {"name": "___ value theorem", "words": ["MEAN", "EXTREME", "INTERMEDIATE", "ROLLE'S"], "why": "The value theorems, plus Rolle's Theorem."},
      {"name": "Things you integrate to find", "words": ["AREA", "VOLUME", "ARC LENGTH", "DISPLACEMENT"], "why": "Each is an integral of something."}
    ], "status": "draft"}
  ]
}
```

## How much per class

- **Thinkrillion:** 3 ladders of 15 questions (45 questions). Rungs 1 to 5 easy, 6 to 10 medium, 11 to 12 hard, 13 to 15 niche
  (a real detail from the course that most students miss, still fair and on the official course outline).
- **Terminal:** 14 words (two weeks of Daily Spark). 4 to 10 letters, A to Z only, no spaces or symbols. Real terms from the class.
- **Think Links:** 7 puzzles (one week). 4 groups of 4. At least one word per puzzle should look like it fits two groups.
  Each tile at most 14 characters.

## Rules

1. Follow the official course outline (College Board Course and Exam Description for AP, College Board for the SAT, common
   high school standards otherwise). Put the unit and a source on every Thinkrillion question.
2. Exactly 4 options, exactly one correct. Wrong options should be mistakes students really make. Mix up which slot is right.
3. No teacher names, no school names, no real students, nothing political or mean. School-friendly.
4. Don't copy questions from released exams, textbooks or websites. Write original questions.
5. Keep text short: question under 200 characters, each option under 80, "why" under 220.
6. Don't use the words Wordle or Connections anywhere.

## Checklist before marking a class done

- Re-solve every Thinkrillion question from scratch without looking at the marked answer. If you get a different answer,
  or more than one option could be right, fix or replace it.
- Check that every Terminal word is a real term of that length and the clue doesn't contain the word.
- Check that every Think Links word belongs to exactly one group as written.
- Run `node arena-content/check.mjs <slug>.json` and fix anything it reports.
- Add a line to `LOG.md`: the class, counts, and anything a human should double-check (put a `"flag": "why"` on those items too).
