# Turns the arena-content/*.json drafts into SQL inserts (all as drafts). Usage: python3 to_sql.py > out.sql
import json, glob, os, sys
here = os.path.dirname(os.path.abspath(__file__))
ORDER = ["sat-math","sat-reading-writing","ap-calculus-ab","ap-calculus-bc","apush","ap-biology","ap-chemistry","ap-world-history",
         "ap-english-language","ap-psychology","ap-statistics","ap-physics-1","algebra-2","geometry","precalculus","chemistry","biology","algebra-1"]
def lit(v):
    if v is None: return "null"
    return "'" + str(v).replace("'", "''") + "'"
def j(v): return lit(json.dumps(v, ensure_ascii=False)) + "::jsonb"
out = ["begin;"]
for i, slug in enumerate(ORDER):
    d = json.load(open(os.path.join(here, slug + ".json")))
    out.append(f"insert into public.arena_classes (slug, name, sort) values ({lit(slug)}, {lit(d['class'])}, {i*10}) on conflict (slug) do update set name = excluded.name, sort = excluded.sort;")
    out.append(f"delete from public.arena_questions where class_slug = {lit(slug)} and status = 'draft'; delete from public.arena_words where class_slug = {lit(slug)} and status = 'draft'; delete from public.arena_links where class_slug = {lit(slug)} and status = 'draft';")
    rows = []
    for l in d["thinkrillion"]:
        for q in l["questions"]:
            rows.append(f"({lit(slug)},{l['ladder']},{q['rung']},{lit(q['q'])},{j(q['options'])},{q['answer']},{lit(q.get('why'))},{lit(q.get('hint'))},{lit(q.get('unit'))},{lit(q.get('source'))},{lit(q.get('flag'))})")
    out.append("insert into public.arena_questions (class_slug, ladder, rung, q, options, answer, why, hint, unit, source, flag) values\n" + ",\n".join(rows) + ";")
    rows = [f"({lit(slug)},{lit(w['word'].upper())},{lit(w['clue'])},{lit(w.get('unit'))},{lit(w.get('flag'))})" for w in d["terminal"]]
    out.append("insert into public.arena_words (class_slug, word, clue, unit, flag) values\n" + ",\n".join(rows) + ";")
    rows = [f"({lit(slug)},{j([{'name':g['name'],'words':g['words'],'why':g.get('why','')} for g in p['groups']])},{lit(p.get('flag'))})" for p in d["links"]]
    out.append("insert into public.arena_links (class_slug, groups, flag) values\n" + ",\n".join(rows) + ";")
out.append("commit;")
print("\n".join(out))
