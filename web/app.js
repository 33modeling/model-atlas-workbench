const el=id=>document.getElementById(id);
const engine=initSqlJs();
let db,filename;
function query(sql,args=[]){
  const s=db.prepare(sql);
  try{s.bind(args);const rows=[];while(s.step())rows.push(s.getAsObject());return rows}finally{s.free()}
}
function details(){
  const key=Number(el('elements').value),record=query('SELECT Name,Object_Type FROM t_object WHERE Object_ID=?',[key])[0];
  el('form').hidden=!record;el('edges').replaceChildren();el('details').textContent=record?.Object_Type||'검색 결과가 없습니다.';
  if(!record)return;
  el('titleField').value=record.Name||'';
  for(const edge of query('SELECT Start_Object_ID AS src,End_Object_ID AS dst,Connector_Type AS kind FROM t_connector WHERE Start_Object_ID=? OR End_Object_ID=?',[key,key])){
    const next=edge.src===key?edge.dst:edge.src, target=query('SELECT Name FROM t_object WHERE Object_ID=?',[next])[0];
    const li=document.createElement('li');li.append((edge.src===key?'→ ':'← ')+edge.kind+' ');
    if(target){const b=document.createElement('button');b.textContent=target.Name||String(next);b.onclick=()=>{el('query').value='';list(next)};li.append(b)}else li.append('누락된 요소 '+next);
    el('edges').append(li)
  }
}
function list(selected){
  const rows=query("SELECT Object_ID AS id,Name FROM t_object WHERE instr(lower(coalesce(Name,'')),lower(?))>0 ORDER BY Name,Object_ID",[el('query').value]);
  el('elements').replaceChildren(...rows.map(r=>new Option(r.Name||String(r.id),r.id)));
  if(selected!=null)el('elements').value=String(selected);
  details()
}
async function openModel(file){
  let candidate;
  try{
    const SQL=await engine;
    candidate=file?new SQL.Database(new Uint8Array(await file.arrayBuffer())):new SQL.Database();
    if(!file)candidate.run("CREATE TABLE t_object(Object_ID INTEGER PRIMARY KEY,Name TEXT,Object_Type TEXT);CREATE TABLE t_connector(Start_Object_ID INTEGER,End_Object_ID INTEGER,Connector_Type TEXT);INSERT INTO t_object VALUES(1,'온도 측정','Requirement'),(2,'온도 센서','Class');INSERT INTO t_connector VALUES(2,1,'Realisation')");
    candidate.exec('SELECT Object_ID,Name,Object_Type FROM t_object LIMIT 1; SELECT Start_Object_ID,End_Object_ID,Connector_Type FROM t_connector LIMIT 1');
    db?.close();db=candidate;candidate=null;filename=file?.name||'example.qea';el('query').value='';list();el('editor').hidden=false;el('status').textContent=filename
  }catch(e){candidate?.close();el('status').textContent='열기 실패 · '+e.message}
}
el('file').onchange=e=>e.target.files[0]&&openModel(e.target.files[0]);el('sample').onclick=()=>openModel(null);
el('query').oninput=()=>list();el('elements').onchange=details;
el('form').onsubmit=e=>{e.preventDefault();const id=Number(el('elements').value);try{db.run('UPDATE t_object SET Name=? WHERE Object_ID=?',[el('titleField').value,id]);el('query').value='';list(id);el('status').textContent='이름을 적용했습니다. 사본을 다운로드하세요.'}catch(err){el('status').textContent=err.message}};
el('save').onclick=()=>{const url=URL.createObjectURL(new Blob([db.export()]));const a=document.createElement('a');a.href=url;a.download='edited-'+filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
