import sqlite3
import tempfile
import unittest
from pathlib import Path

from trace import report


class TraceTest(unittest.TestCase):
    def test_direction_and_orphan(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "fixture.qea"
            with sqlite3.connect(path) as db:
                db.executescript("""
                    CREATE TABLE t_object(Object_ID,Name,Object_Type,Package_ID);
                    CREATE TABLE t_diagram(Diagram_ID,Name);
                    CREATE TABLE t_diagramobjects(Diagram_ID,Object_ID,RectLeft,RectTop,RectRight,RectBottom,Sequence);
                    INSERT INTO t_diagram VALUES(1,'구조');
                    INSERT INTO t_diagramobjects VALUES(1,1,0,0,100,-80,0);
                    CREATE TABLE t_package(Package_ID,Name);
                    CREATE TABLE t_connector(Connector_ID,Start_Object_ID,End_Object_ID,Connector_Type);
                    INSERT INTO t_package VALUES(1,'설계');
                    INSERT INTO t_object VALUES(1,'<sensor>','Class',1),(2,'측정','Requirement',1),
                        (3,'경보','Requirement',1);
                    INSERT INTO t_connector VALUES(1,1,2,'Realisation'),(2,1,4,'Dependency');
                """)
            original = path.read_bytes()
            page = report(path)
            for term in ('viewBox=', '구조 · 요소 1개', '→ Realisation <a href="#e2"', '← Realisation <a href="#e1"',
                         '누락된 요소 #4', '연결 없는 요구사항 1개', '&lt;sensor&gt;'):
                self.assertIn(term, page)
            self.assertEqual(original, path.read_bytes())
