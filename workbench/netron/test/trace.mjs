// SITE에는 원본 web 또는 허브의 model-atlas-workbench 폴더를 준다.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {launch,visit} from './browser.mjs';

const width = Number(process.env.WIDTH || 390);
const browser = await launch();
try {
  const {page,context,problems} = await visit(browser,width);
  page.setDefaultTimeout(20000);
  const choose = async id => page.locator('#elements').selectOption(String(id));
  const click = selector => width < 600 ? page.tap(selector) : page.click(selector);
  const check = async name => {
    assert.deepEqual(await page.evaluate(() => {
      const errors = [];
      if (document.documentElement.scrollWidth > innerWidth) errors.push('가로 넘침');
      for (const el of document.querySelectorAll('#editor :is(button,select,summary,input), #trace a')){
        const rect = el.getBoundingClientRect();
        if (rect.width && (rect.height < 43.9 || rect.right>innerWidth+1)) errors.push(el.id || el.textContent);
      }
      return errors;
    }),[]);
    assert.deepEqual(problems,[]);
    await page.locator('#trace').scrollIntoViewIfNeeded();
    if (process.env.SHOTS) await page.locator('#trace').screenshot({path:join(process.env.SHOTS,'atlas-'+name+'-'+width+'.png')});
  };
  const drawn = async count => {
    await page.locator('#traceStage').scrollIntoViewIfNeeded();
    await page.waitForFunction(n => graph && graph.graphData().nodes.length===n &&
      graph.camera().position.length()<900 && document.querySelector('#traceLabels span')?.style.visibility==='visible',count);
  };
  await click('#sample');
  await click('#trace summary');
  await drawn(2);
  assert.equal(await page.textContent('#traceList'),'1단계 · 온도 측정 · #1');
  await check('sample');
  const angle = () => page.evaluate(() => graph.camera().position.x);
  const before = await angle();
  await click('[data-turn="1"]');
  assert.ok(Math.abs(await angle()-before)>1);
  await click('[data-zoom="0.8"]');
  await click('#traceFit');
  await page.locator('#traceStage').scrollIntoViewIfNeeded();
  const point = await page.evaluate(() => {
    graph.camera().updateMatrixWorld();
    const n = graph.graphData().nodes.find(n => n.id===1);
    const {x,y} = graph.graph2ScreenCoords(n.x,n.y,n.z);
    const rect = document.querySelector('#traceStage canvas').getBoundingClientRect();
    if (document.elementFromPoint(rect.x+x,rect.y+y)?.tagName !== 'CANVAS') throw new Error('가려진 점 '+JSON.stringify({x,y,rect}));
    return [rect.x+x,rect.y+y];
  });
  if (width<600) await page.touchscreen.tap(...point);
  else await page.mouse.click(...point);
  assert.deepEqual(problems,[]);
  await page.waitForFunction(() => document.querySelector('#elements').value==='1',null,{timeout:3000});
  assert.match(await page.textContent('#traceList'),/없습니다/);
  await page.fill('#query','일치하는 요소가 없음');
  assert.ok(!await page.locator('#trace').isVisible());
  await page.fill('#query','');
  // 같은 이름, 분기, 합류, 순환, 자기 참조, 반대 방향, 방향 미지정, 누락된 대상.
  await page.evaluate(async () => {
    const SQL = await initSqlJs();
    const sample = new SQL.Database();
    sample.run(`CREATE TABLE t_object(Object_ID INTEGER PRIMARY KEY,Name TEXT,Object_Type TEXT);
      CREATE TABLE t_connector(Start_Object_ID INTEGER,End_Object_ID INTEGER,Connector_Type TEXT,Direction TEXT);
      INSERT INTO t_object VALUES(1,'가','A'),(2,'중복','B'),(3,'중복','B'),(4,'합류','B'),(5,'끝','C');
      INSERT INTO t_connector VALUES(1,2,'갈래','Source -> Destination'),(3,1,'갈래','Destination -> Source'),
      (2,4,'갈래','Source -> Destination'),(3,4,'갈래','Source -> Destination'),
      (4,1,'갈래','Source -> Destination'),(2,2,'갈래','Source -> Destination'),
      (2,5,'별도','Source -> Destination'),(1,8,'갈래','Source -> Destination'),
      (1,5,'갈래','Unspecified'),(1,5,'갈래','Bi-Directional')`);
    const file = new File([sample.export()],'branch.qea');
    sample.close();
    await openModel(file);
  });
  await choose(1);
  await drawn(5);
  assert.match(await page.textContent('#traceRule'),/2개.*1개/);
  assert.equal(await page.locator('#traceList button').count(),4);
  await page.selectOption('#traceKind',{label:'갈래'});
  assert.deepEqual(await page.locator('#traceList button').allTextContents(),
    ['1단계 · 중복 · #2','1단계 · 중복 · #3','2단계 · 합류 · #4']);
  await page.waitForFunction(() => graph.graphData().links.length===6);
  await check('branch');
  await click('#traceList button:nth-child(2)');
  assert.equal(await page.inputValue('#elements'),'3');
  await page.fill('#titleField','<img src=x>안전');
  await click('#form button');
  assert.match(await page.textContent('#traceCount'),/<img src=x>안전/);
  assert.equal(await page.locator('#trace img').count(),0);
  await click('#views a[href="#network"]');
  await click('[data-example="attention-6heads.onnx"]');
  await click('#net-send');
  await page.waitForFunction(() => document.querySelector('#elements').options.length===18);
  await page.selectOption('#elements',{label:'scores'});
  await drawn(18);
  assert.match(await page.textContent('#traceList'),/1단계 · scale/);
  assert.equal(await page.inputValue('#traceKind'),'');
  await check('network');
  console.log(width,'예제, 회전, 그림 선택, 분기와 순환, 방향, 이름 편집, ONNX 전송 통과');
  await context.close();
}finally{await browser.close()}
