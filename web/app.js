const el=id=>document.getElementById(id);
const engine=initSqlJs();
let db,filename;
function query(sql,args=[]){
  const s=db.prepare(sql);
  try{s.bind(args);const rows=[];while(s.step())rows.push(s.getAsObject());return rows}finally{s.free()}
}
function details(){
  updateTrace();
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

// EA가 저장한 요소 번호와 연결 종류를 사용한다. 표시 이름과 층 이름은 키로 쓰지 않는다.
function readTrace(){
  const nodes = new Map(query('SELECT Object_ID AS id, Name AS name FROM t_object ORDER BY Object_ID')
    .map(({id,name}) => [id,{id,name:name || String(id)}]));
  const hasDirection = query('PRAGMA table_info(t_connector)').some(col => col.name.toLowerCase() === 'direction');
  const fields = hasDirection ? ', Direction AS direction' : '';
  const links = [];
  let missing = 0, unclear = 0;
  for (const row of query('SELECT Start_Object_ID AS fromID, End_Object_ID AS toID, Connector_Type AS kind'+fields+' FROM t_connector')){
    let {fromID, toID} = row;
    if (!nodes.has(fromID) || !nodes.has(toID)){missing++;continue}
    if (hasDirection){
      if (row.direction === 'Destination -> Source') [fromID, toID] = [toID, fromID];
      else if (row.direction !== 'Source -> Destination'){unclear++;continue}
    }
    links.push({fromID,toID,kind:row.kind || '종류 없음'});
  }
  return {nodes,links,missing,unclear,hasDirection};
}

function tracePaths(start,links){
  const out = new Map();
  for (const edge of links){
    if (!out.has(edge.fromID)) out.set(edge.fromID,[]);
    out.get(edge.fromID).push(edge);
  }
  // 너비 우선 탐색으로 가장 적은 연결 수를 표시한다. 순환과 합류에서도 한 번만 방문한다.
  const steps = new Map([[start,0]]);
  for (const [id,depth] of steps){
    for (const edge of out.get(id) || []){
      if (!steps.has(edge.toID)) steps.set(edge.toID,depth+1);
    }
  }
  return steps;
}

const trace = document.createElement('details');
trace.id = 'trace';
trace.innerHTML = `
  <summary>입체 연결 보기</summary>
  <div class="trace-head">
    <strong id="traceCount" role="status"></strong>
    <label>연결 종류 <select id="traceKind"></select></label>
  </div>
  <p id="traceRule"></p>
  <div class="trace-layout">
    <div>
      <div id="traceStage" role="img" aria-label="기준 요소와 이어지는 요소의 입체 그림"></div>
      <div id="traceTools" role="group" aria-label="그림 조작">
        <button type="button" data-turn="-1">왼쪽 회전</button>
        <button type="button" data-turn="1">오른쪽 회전</button>
        <button type="button" data-zoom="0.8">확대</button>
        <button type="button" data-zoom="1.25">축소</button>
        <button type="button" id="traceFit">전체 보기</button>
      </div>
      <p id="traceHelp"></p>
    </div>
    <div><h3>이어지는 요소</h3><div id="traceList"></div></div>
  </div>
  <p class="trace-about"><a href="https://github.com/vasturiano/3d-force-graph" target="_blank" rel="noopener noreferrer">3D Force Graph 1.82.0</a> · Vasco Asturiano · <a href="vendor/LICENSE" download="LICENSE.txt">MIT 라이선스와 출처</a></p>`;
el('details').after(trace);
const stage = el('traceStage'), kinds = el('traceKind');
let traceDB, model, graph, active = new Map(), renderedKind, renderPending = 0;
const labels = document.createElement('div');
labels.id = 'traceLabels';
let labelFrame;
function positionLabels(){
  cancelAnimationFrame(labelFrame);
  labelFrame = requestAnimationFrame(() => {
    if (!graph || !stage.clientWidth) return;
    graph.camera().updateMatrixWorld();
    const placed = graph.graphData().nodes.map(node => {
      const {x,y} = graph.graph2ScreenCoords(node.x,node.y,node.z);
      return {left:x-9,top:y-9,right:x+9,bottom:y+9};
    });
    for (const tag of labels.children){
      const node = model.nodes.get(Number(tag.dataset.id));
      if (!node) continue;
      const {x,y} = graph.graph2ScreenCoords(node.x,node.y,node.z);
      tag.style.visibility = 'hidden';
      if (!Number.isFinite(x+y) || x<0 || y<0 || x>stage.clientWidth || y>stage.clientHeight) continue;
      const w = tag.offsetWidth, h = tag.offsetHeight;
      const gap = model.nodes.size <= 3 ? 39 : 16;
      const center = Math.min(stage.clientWidth-w-4,Math.max(4,x-w/2));
      for (const [left,top] of [[center,y-gap-h],[center,y+gap],[x+gap,y-h/2],[x-w-gap,y-h/2]]){
        const right = left+w, bottom = top+h;
        if (left<0 || top<0 || right>stage.clientWidth || bottom>stage.clientHeight) continue;
        if (placed.some(rect => left<rect.right && right>rect.left && top<rect.bottom && bottom>rect.top)) continue;
        tag.style.visibility = 'visible';
        tag.style.transform = 'translate('+Math.round(left)+'px,'+Math.round(top)+'px)';
        placed.push({left,top,right,bottom});
        break;
      }
    }
  });
}
const chooseElement = id => {el('query').value=''; list(id)};
const nodeText = node => node.name+' · #'+node.id;

function fitTrace(){
  if (!graph || !stage.clientWidth || stage.hidden) return;
  graph.width(stage.clientWidth).height(stage.clientHeight).zoomToFit(0,model.nodes.size <= 3 ? 68 : 34);
  positionLabels();
}

function drawTrace(links){
  const limit = model.nodes.size > 500 || links.length > 1500;
  const enabled = !limit && typeof ForceGraph3D === 'function' && (graph || document.createElement('canvas').getContext('webgl2'));
  stage.hidden = el('traceTools').hidden = !enabled;
  if (!enabled){
    graph?.pauseAnimation();
    el('traceHelp').textContent = limit ? '요소 500개 또는 연결 1,500개를 넘으면 목록으로 표시합니다.' : '이 기기에서는 입체 그림 대신 목록으로 연결을 확인할 수 있습니다.';
    return;
  }
  el('traceHelp').textContent = '그림을 끌어 돌리고 점이나 목록에서 기준 요소를 고르세요. 주황색은 기준, 청록색은 이어지는 요소, 회색은 나머지입니다.';
  if (!graph){
    graph = new ForceGraph3D(stage,{controlType:'orbit'})
      .width(stage.clientWidth || 300).height(stage.clientHeight || 300)
      .backgroundColor('#102e37').showNavInfo(false).enableNodeDrag(false)
      .warmupTicks(55).cooldownTicks(1).onEngineStop(fitTrace)
      .nodeOpacity(1).linkOpacity(1).nodeRelSize(4.5)
      .enablePointerInteraction(false)
      .linkCurvature(link => link.fromID === link.toID ? 0.6 : 0.08)
      .linkDirectionalArrowLength(3.8).linkDirectionalArrowRelPos(0.78);
    // 연결이 없는 요소도 그림 안에 남도록 중심 쪽으로 약하게 당긴다.
    graph.d3Force('contain',alpha => {
      for (const node of graph.graphData().nodes){
        node.vx -= node.x*alpha*0.045;
        node.vy -= node.y*alpha*0.045;
        node.vz -= node.z*alpha*0.045;
      }
    });
    graph.controls().enableDamping = false;
    // 작은 점도 누를 수 있게 44px 영역 안의 가장 가까운 점을 고른다. 끌기와 두 손가락 확대는 제외한다.
    let press;
    stage.addEventListener('pointerdown', event => {
      press = event.isPrimary && event.button === 0 ? event : null;
    });
    stage.addEventListener('pointercancel', () => {press = null});
    stage.addEventListener('pointermove', event => {
      if (press && Math.hypot(event.clientX-press.clientX,event.clientY-press.clientY)>6) press = null;
    });
    stage.addEventListener('pointerup', event => {
      if (!press || event.pointerId !== press.pointerId) return;
      press = null;
      graph.camera().updateMatrixWorld();
      const box = stage.getBoundingClientRect();
      let closest, distance = 22;
      for (const n of graph.graphData().nodes){
        const point = graph.graph2ScreenCoords(n.x,n.y,n.z);
        const d = Math.hypot(point.x+box.left-event.clientX,point.y+box.top-event.clientY);
        if (d < distance){closest=n;distance=d}
      }
      if (closest) chooseElement(closest.id);
    });
    stage.append(labels);
    graph.controls().addEventListener('change',positionLabels);
    new ResizeObserver(fitTrace).observe(stage);
    new IntersectionObserver(([entry]) => entry.isIntersecting ? graph.resumeAnimation() : graph.pauseAnimation()).observe(stage);
  }
  if (renderedKind !== kinds.value){
    renderedKind = kinds.value;
    graph.graphData({nodes:[...model.nodes.values()], links:links.map(edge => ({...edge,source:edge.fromID,target:edge.toID}))});
    requestAnimationFrame(fitTrace);
  }
  labels.replaceChildren();
  for (const id of active.keys()){
    if (labels.childElementCount >= 12) break;
    const tag = document.createElement('span');
    tag.dataset.id = id;
    tag.textContent = nodeText(model.nodes.get(id));
    labels.append(tag);
  }
  positionLabels();
  graph.nodeColor(n => active.get(n.id) === 0 ? '#ffb552' : active.has(n.id) ? '#42ebc2' : '#82979f')
    .nodeVal(n => active.get(n.id) === 0 ? 2.4 : active.has(n.id) ? 1 : 0.55)
    .linkWidth(e => active.has(e.fromID) ? 1.35 : 0.65)
    .linkColor(e => active.has(e.fromID) ? '#62e4c3' : '#627c87');
}

function updateTrace(){
  trace.hidden = el('elements').selectedIndex < 0;
  if (trace.hidden || !trace.open) {traceDB = null;return}
  const id = Number(el('elements').value);
  if (traceDB !== db){
    model = readTrace();
    traceDB = db;
    renderedKind = undefined;
    kinds.replaceChildren(new Option('전체',''));
    for (const kind of new Set(model.links.map(e => e.kind))) kinds.add(new Option(kind,kind));
  }
  const node = model.nodes.get(id);
  node.name = el('elements').selectedOptions[0].textContent;
  const links = kinds.value ? model.links.filter(e => e.kind === kinds.value) : model.links;
  active = tracePaths(id,links);
  el('traceCount').textContent = '기준 '+nodeText(node)+' · 이어지는 요소 '+(active.size-1)+'개';
  el('traceRule').textContent = (model.hasDirection ? '파일에 한 방향으로 표시된 연결만 따릅니다. 양방향이거나 방향이 불분명한 연결 '+model.unclear+'개를 제외했습니다.' : '파일에 적힌 시작 요소에서 끝 요소로 따라갑니다. 연결의 의미는 종류에 따라 다릅니다.') +
    (model.missing ? ' 대상이 없는 연결 '+model.missing+'개를 제외했습니다.' : '');
  const target = el('traceList');
  target.replaceChildren();
  if (active.size === 1) target.textContent = '여기서 이어지는 요소가 없습니다.';
  for (const [next,depth] of active){
    if (depth === 0) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = depth+'단계 · '+nodeText(model.nodes.get(next));
    button.onclick = () => {chooseElement(next);trace.querySelector('summary').focus({preventScroll:true})};
    target.append(button);
  }
  cancelAnimationFrame(renderPending);
  renderPending = requestAnimationFrame(() => {if (trace.open && !trace.hidden) drawTrace(links)});
}
trace.ontoggle = updateTrace;
kinds.onchange = updateTrace;
el('traceTools').onclick = event => {
  const button = event.target.closest('button');
  if (!graph || !button) return;
  if (button.id === 'traceFit') return fitTrace();
  const center = graph.controls().target;
  const offset = graph.camera().position.clone().sub(center);
  if (button.dataset.turn) offset.applyAxisAngle(graph.camera().up, Number(button.dataset.turn)*Math.PI/6);
  else offset.multiplyScalar(Number(button.dataset.zoom));
  graph.cameraPosition(offset.add(center), center);
};
