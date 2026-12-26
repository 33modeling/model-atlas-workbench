const el=id=>document.getElementById(id);
const engine=initSqlJs();
let db,filename,openRevision=0;
function query(sql,args=[]){
  const s=db.prepare(sql);
  try{s.bind(args);const rows=[];while(s.step())rows.push(s.getAsObject());return rows}finally{s.free()}
}
// 선택한 요소 기준으로 방향을 좁힌다. 이름 편집 중에는 입력 필드를 갱신하지 않는다.
const filter = document.createElement('select');
filter.id = 'edgeDirection';
for (const [key, name] of [['all', '전체'], ['out', '나가는 연결'], ['in', '들어오는 연결'], ['missing', '누락된 요소']]) {
  filter.add(new Option(name, key));
}
const label = document.createElement('label');
label.append('연결 방향 ', filter);
const total = document.createElement('output');
total.setAttribute('aria-live', 'polite');
el('edges').before(label, total);
filter.onchange = connections;

function connections(){
  el('edges').replaceChildren();
  total.textContent = '';
  if (!db || el('elements').selectedIndex < 0) return;
  const key = Number(el('elements').value);
  // 한 번의 조인으로 연결 끝점과 이름을 확인한다. 자기 참조는 한 번만 센다.
  const rows = query(`SELECT c.Start_Object_ID AS src, c.End_Object_ID AS dst,
      c.Connector_Type AS kind, o.Object_ID AS targetID, o.Name AS name
    FROM t_connector c LEFT JOIN t_object o
      ON o.Object_ID = CASE WHEN c.Start_Object_ID = ? THEN c.End_Object_ID ELSE c.Start_Object_ID END
    WHERE c.Start_Object_ID = ? OR c.End_Object_ID = ?
    ORDER BY kind, name, src, dst`, [key, key, key]);
  for (const edge of rows) {
    if (filter.value === 'out' && edge.src !== key || filter.value === 'in' && edge.dst !== key ||
        filter.value === 'missing' && edge.targetID != null) continue;
    const next = edge.src === key ? edge.dst : edge.src;
    const item = document.createElement('li');
    const arrow = edge.src === edge.dst ? '↺' : edge.src === key ? '→' : '←';
    item.append(arrow + ' ' + (edge.kind || '연결') + ' ');
    if (edge.targetID == null) item.append('누락된 요소 ' + (next ?? '번호 없음'));
    else {
      const button = document.createElement('button');
      button.textContent = edge.name || String(next);
      button.onclick = () => { el('query').value = ''; list(next); };
      item.append(button);
    }
    el('edges').append(item);
  }
  total.textContent = '연결 ' + rows.length.toLocaleString() + '개 중 ' +
    el('edges').childElementCount.toLocaleString() + '개 표시';
}

function details(){
  const key=Number(el('elements').value),record=query('SELECT Name,Object_Type FROM t_object WHERE Object_ID=?',[key])[0];
  el('form').hidden=!record;el('edges').replaceChildren();el('details').textContent=record?.Object_Type||'검색 결과가 없습니다.';
  if(el('elements').selectedIndex < 0 || !record){
    el('form').hidden=true;
    el('details').textContent='검색 결과가 없습니다.';
    total.textContent='';
    return;
  }
  el('titleField').value=record.Name||'';
  connections();
}
function list(selected){
  const rows=query("SELECT Object_ID AS id,Name FROM t_object WHERE instr(lower(coalesce(Name,'')),lower(?))>0 ORDER BY Name,Object_ID",[el('query').value]);
  el('elements').replaceChildren(...rows.map(r=>new Option(r.Name||String(r.id),r.id)));
  if(selected!=null)el('elements').value=String(selected);
  details()
}
async function openModel(file){
  const revision=++openRevision;
  let candidate;
  try{
    const SQL=await engine;
    candidate=file?new SQL.Database(new Uint8Array(await file.arrayBuffer())):new SQL.Database();
    if(!file)candidate.run("CREATE TABLE t_object(Object_ID INTEGER PRIMARY KEY,Name TEXT,Object_Type TEXT);CREATE TABLE t_connector(Start_Object_ID INTEGER,End_Object_ID INTEGER,Connector_Type TEXT);INSERT INTO t_object VALUES(1,'온도 측정','Requirement'),(2,'온도 센서','Class');INSERT INTO t_connector VALUES(2,1,'Realisation')");
    candidate.exec('SELECT Object_ID,Name,Object_Type FROM t_object LIMIT 1; SELECT Start_Object_ID,End_Object_ID,Connector_Type FROM t_connector LIMIT 1');
    if(revision!==openRevision){candidate.close();return;}
    filter.value='all';db?.close();db=candidate;candidate=null;filename=file?.name||'example.qea';el('query').value='';list();el('editor').hidden=false;el('status').textContent=filename
  }catch(e){candidate?.close();if(revision===openRevision)el('status').textContent='열기 실패 · '+e.message}
}
el('file').onchange=e=>e.target.files[0]&&openModel(e.target.files[0]);el('sample').onclick=()=>openModel(null);
el('query').oninput=()=>list();el('elements').onchange=details;
el('form').onsubmit=e=>{e.preventDefault();const id=Number(el('elements').value);try{db.run('UPDATE t_object SET Name=? WHERE Object_ID=?',[el('titleField').value,id]);el('query').value='';list(id);el('status').textContent='이름을 적용했습니다. 사본을 다운로드하세요.'}catch(err){el('status').textContent=err.message}};
el('save').onclick=()=>{const url=URL.createObjectURL(new Blob([db.export()]));const a=document.createElement('a');a.href=url;a.download='edited-'+filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
