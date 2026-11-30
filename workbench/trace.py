"""Read an EA SQLite repository and render a standalone relationship explorer."""
import argparse
import html
import sqlite3
from collections import defaultdict
from pathlib import Path


def diagram_views(db, nodes, edges):
    views = []
    for diagram_id, title in db.execute("SELECT Diagram_ID, Name FROM t_diagram ORDER BY Diagram_ID"):
        positions = {}
        for key, left, top, right, bottom in db.execute(
                "SELECT Object_ID,RectLeft,RectTop,RectRight,RectBottom FROM t_diagramobjects "
                "WHERE Diagram_ID=? ORDER BY Sequence", (diagram_id,)):
            if key in nodes and all(isinstance(n, (int, float)) for n in (left, top, right, bottom)):
                positions[key] = (min(left,right), min(-top,-bottom), max(1,abs(right-left)), max(1,abs(top-bottom)))
        if not positions:
            continue
        x = min(a for a,b,w,h in positions.values()) - 10
        y = min(b for a,b,w,h in positions.values()) - 10
        width = max(a+w for a,b,w,h in positions.values()) - x + 10
        height = max(b+h for a,b,w,h in positions.values()) - y + 10
        shapes = []
        for src, dst, _ in edges:
            if src in positions and dst in positions:
                a,b,w,h = positions[src]
                c,d,u,v = positions[dst]
                shapes.append(f'<line x1="{a+w/2}" y1="{b+h/2}" x2="{c+u/2}" y2="{d+v/2}" stroke="#597184"/>')
        for key,(a,b,w,h) in positions.items():
            name = html.escape(nodes[key][0])
            shapes.append(f'<a href="#e{int(key)}"><title>{name}</title><rect x="{a}" y="{b}" width="{w}" '
                          f'height="{h}" rx="4" fill="#e6f4fa" stroke="#376071"/><text x="{a+3}" '
                          f'y="{b+min(15,h)}" font-size="12">{name}</text></a>')
        views.append(f'<details><summary>{html.escape(title or "다이어그램")} · 요소 {len(positions)}개</summary>'
                     f'<svg width="100%" viewBox="{x} {y} {width} {height}">' + "".join(shapes) + '</svg></details>')
    return "".join(views)


def report(path):
    links = defaultdict(list)
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.execute("PRAGMA query_only=ON")
        nodes = {key: (name or "(이름 없음)", kind or "", package or "")
                 for key, name, kind, package in db.execute(
                     "SELECT o.Object_ID,o.Name,o.Object_Type,p.Name FROM t_object o "
                     "LEFT JOIN t_package p ON p.Package_ID=o.Package_ID ORDER BY o.Name,o.Object_ID")}
        edges = list(db.execute("SELECT Start_Object_ID,End_Object_ID,Connector_Type "
                                "FROM t_connector ORDER BY Connector_ID"))
        diagrams = diagram_views(db, nodes, edges)
    def anchor(key):
        if key not in nodes:
            return f"누락된 요소 #{int(key)}" if key is not None else "미지정"
        return f'<a href="#e{int(key)}">{html.escape(nodes[key][0])}</a>'
    for source, target, kind in edges:
        label = html.escape(kind or "")
        links[source].append(f'→ {label} {anchor(target)}')
        links[target].append(f'← {label} {anchor(source)}')
    rows = []
    for key, (name, kind, package) in nodes.items():
        items = "".join(f"<li>{line}</li>" for line in links[key])
        rows.append(f'<tr id="e{int(key)}"><th>{html.escape(name)}</th><td>{html.escape(kind)}</td>'
                    f'<td>{html.escape(package)}</td><td><ul>{items}</ul></td></tr>')
    return ('<!doctype html><html lang="ko"><meta charset="utf-8"><title>모델 추적표</title>'
            '<style>body{font:16px system-ui;margin:4%}table{border-collapse:collapse;width:100%}'
            'th,td{padding:.65rem;border-bottom:1px solid #aaa;text-align:left}tr:target{background:#fff2aa}'
            'ul{margin:0;padding-left:1em}</style><h1>모델 추적표</h1>'
            f'<p>요소 {len(nodes)}개 · 연결 {len(edges)}개 · 연결 없는 요구사항 '
            f'{sum(k.lower()=="requirement" and not links[i] for i,(_,k,_) in nodes.items())}개</p>'
            + diagrams + '<table><thead><tr><th>요소</th><th>유형</th><th>패키지</th><th>연결 방향과 대상</th>'
            '</tr></thead><tbody>' + ''.join(rows) + '</tbody></table></html>')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repository", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    page = report(args.repository)
    with args.output.open("x", encoding="utf-8") as out:
        out.write(page)
