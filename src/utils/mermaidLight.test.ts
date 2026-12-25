import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMermaidLight,
  splitAndWrapMermaidLines,
} from './mermaidLight';

test('parseMermaidLight strips quotes, splits <br/> labels, and never overlaps wide sibling flowchart nodes', () => {
  const diagram = `flowchart TD
    subgraph ThirdParty["第三方应用层"]
      A1["第三方微信小程序 / App"]
      A2["第三方管理后台"]
      A3["空间预约平台 / 门禁系统"]
    end
    subgraph Terminals["终端与开放接口"]
      M1["M1 <br/> 门禁屏端"]
      M2["M2 <br/> 会议预约屏"]
      API1["API1 <br/> 鉴权校验"]
      API2["API2 <br/> 状态同步"]
    end
    A1 & A2 --> Core["Core 核心调度服务"]
    M1 & M2 & API1 & API2 --> Endpoint["/api/app/open/thirdParty/notifyQrInfo<br/>/api/app/open/spaceReservation/verifyCredential"]
    Endpoint --> Core`;

  const model = parseMermaidLight(diagram);
  if (!model || model.kind !== 'flowchart') {
    throw new Error('Expected flowchart model');
  }
  assert.equal(model.subgraphs.length, 2);
  assert.equal(model.subgraphs[0].title, '第三方应用层');

  const a1 = model.nodes.find((n) => n.id === 'A1')!;
  assert.equal(a1.label, '第三方微信小程序 / App');
  assert.ok(!a1.label.startsWith('"'), 'surrounding quotes should be stripped');

  const m1 = model.nodes.find((n) => n.id === 'M1')!;
  assert.deepEqual(m1.lines, ['M1', '门禁屏端']);
  assert.ok(m1.height >= 58, 'multi-line node height expands to fit lines');

  const endpoint = model.nodes.find((n) => n.id === 'Endpoint')!;
  assert.ok(endpoint.lines.length >= 2, 'explicit <br/> and long URL paths wrap into multiple lines');

  const boxesOverlap = (
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number }
  ): boolean =>
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y;

  // Verify zero pairwise bounding-box overlap between all positioned nodes
  for (let i = 0; i < model.nodes.length; i++) {
    for (let j = i + 1; j < model.nodes.length; j++) {
      assert.equal(
        boxesOverlap(model.nodes[i], model.nodes[j]),
        false,
        `Nodes ${model.nodes[i].id} and ${model.nodes[j].id} must not overlap`
      );
    }
  }

  // Verify zero pairwise bounding-box overlap between sibling subgraph containers
  for (let i = 0; i < model.subgraphs.length; i++) {
    for (let j = i + 1; j < model.subgraphs.length; j++) {
      assert.equal(
        boxesOverlap(model.subgraphs[i], model.subgraphs[j]),
        false,
        `Subgraphs ${model.subgraphs[i].id} and ${model.subgraphs[j].id} must not overlap`
      );
    }
  }
});

test('parseMermaidLight wraps ultra-wide parallel layers into balanced bands instead of 2000px single strip', () => {
  const nodes = Array.from({ length: 12 }, (_, i) => `N${i + 1}["模块节点 ${i + 1}"] --> Hub["核心网关"]`).join('\n  ');
  const model = parseMermaidLight(`flowchart TD\n  ${nodes}`);
  assert.ok(model && model.kind === 'flowchart');
  assert.equal(model.nodes.length, 13);
  assert.ok(
    model.width <= 1050,
    `Expected wrapped flowchart width <= 1050px, got ${model.width}px`
  );
});

test('parseMermaidLight supports chained edges, sequence diagrams with dynamic actor spacing, and stateDiagram-v2', () => {
  const chained = parseMermaidLight('graph LR\n  Start(["开始"]) --> Validate{"参数合法?"} -->|是| Persist[("写入数据库")]');
  assert.ok(chained && chained.kind === 'flowchart');
  assert.equal(chained.nodes.length, 3);
  assert.equal(chained.edges.length, 2);
  assert.equal(chained.edges[1].label, '是');

  const seq = parseMermaidLight(`sequenceDiagram
    participant C as "第三方屏端客户端"
    participant S as "空间预约中心服务"
    C->>S: POST /api/app/open/spaceReservation/verifyCredential
    S-->>C: 200 OK (data.content)`);
  assert.ok(seq && seq.kind === 'sequence');
  assert.equal(seq.actors.length, 2);
  assert.equal(seq.actors[0].label, '第三方屏端客户端');
  assert.ok(seq.actors[1].x - seq.actors[0].x >= 180);

  const state = parseMermaidLight(`stateDiagram-v2
    [*] --> 未绑定
    未绑定 --> 已绑定 : 扫码激活`);
  assert.ok(state && state.kind === 'flowchart');
  assert.equal(state.edges.length, 2);
});

test('splitAndWrapMermaidLines wraps long API paths cleanly at slash boundaries', () => {
  const lines = splitAndWrapMermaidLines(
    '"/api/app/open/thirdParty/spaceReservation/verifyCredential"',
    180,
    13
  );
  assert.ok(lines.length >= 2);
  assert.equal(lines.join(''), '/api/app/open/thirdParty/spaceReservation/verifyCredential');
});

test('parseMermaidLight supports classDiagram, pie, gantt, and journey diagrams', () => {
  const cls = parseMermaidLight(`classDiagram
    note "From Duck till Zebra"
    Animal <|-- Duck : inherits
    Animal <|-- Fish
    Animal : +int age
    Animal: +isMammal()
    class Duck{
        <<interface>>
        +String beakColor
        +swim()
        +quack()
    }`);
  assert.ok(cls && cls.kind === 'classDiagram');
  assert.equal(cls.classes.length, 3);
  assert.equal(cls.edges.length, 2);
  const duck = cls.classes.find((c) => c.id === 'Duck')!;
  assert.equal(duck.stereotype, '«interface»');
  assert.deepEqual(duck.fields, ['+String beakColor']);
  assert.deepEqual(duck.methods, ['+swim()', '+quack()']);

  const pie = parseMermaidLight(`pie showData
    title Pets adopted by volunteers
    "Dogs" : 386
    "Cats" : 85
    "Rats" : 15`);
  assert.ok(pie && pie.kind === 'pie');
  assert.equal(pie.title, 'Pets adopted by volunteers');
  assert.equal(pie.showData, true);
  assert.equal(pie.slices.length, 3);
  assert.equal(pie.total, 486);

  const gantt = parseMermaidLight(`gantt
    title A Gantt Diagram
    dateFormat YYYY-MM-DD
    section Section
        A task          :a1, 2026-01-01, 30d
        Another task    :after a1, 20d
    section Another
        Task in Another :2026-01-12, 12d
        another task    :24d`);
  assert.ok(gantt && gantt.kind === 'gantt');
  assert.equal(gantt.title, 'A Gantt Diagram');
  assert.equal(gantt.sections.length, 2);
  assert.equal(gantt.tasks.length, 4);
  // Second task chains cleanly after a1
  assert.equal(gantt.tasks[1].startMs, gantt.tasks[0].endMs);
  // Fourth task chains cleanly after third task
  assert.equal(gantt.tasks[3].startMs, gantt.tasks[2].endMs);

  const journey = parseMermaidLight(`journey
    title My working day
    section Go to work
      Make tea: 5: Me
      Go upstairs: 3: Me
      Do work: 1: Me, Cat
    section Go home
      Go downstairs: 5: Me
      Sit down: 5: Me`);
  assert.ok(journey && journey.kind === 'journey');
  assert.equal(journey.title, 'My working day');
  assert.equal(journey.sections.length, 2);
  assert.equal(journey.tasks.length, 5);
  assert.deepEqual(
    journey.actors.map((a) => a.name),
    ['Me', 'Cat']
  );
});

test('parseMermaidLight supports erDiagram, mindmap, timeline, and gitGraph diagrams', () => {
  const er = parseMermaidLight(`erDiagram
    CUSTOMER ||--o{ ORDER : places
    CUSTOMER {
      string name PK
      string email
    }`);
  assert.ok(er && er.kind === 'erDiagram');
  assert.equal(er.entities.length, 2);
  assert.equal(er.relations.length, 1);
  assert.equal(er.entities[0].attributes.length, 2);

  const mm = parseMermaidLight(`mindmap
  root((MarkLite))
    Editor
      WYSIWYG
      Mermaid
    Formats
      PDF
      DXF`);
  assert.ok(mm && mm.kind === 'mindmap');
  assert.equal(mm.nodes.length, 7);
  assert.equal(mm.nodes[0].label, 'MarkLite');

  const tl = parseMermaidLight(`timeline
    title History of MarkLite
    section 2026
      v0.6 : DXF & Todo
      v0.7 : WYSIWYG : Mermaid Extended`);
  assert.ok(tl && tl.kind === 'timeline');
  assert.equal(tl.columns.length, 2);
  assert.equal(tl.columns[1].events.length, 2);

  const gg = parseMermaidLight(`gitGraph
    commit id: "init"
    branch feature
    commit id: "feat-1"
    checkout main
    merge feature tag: "v1.0.0"`);
  assert.ok(gg && gg.kind === 'gitGraph');
  assert.equal(gg.lanes.length, 2);
  assert.equal(gg.commits.length, 3);
  assert.equal(gg.commits[2].tag, 'v1.0.0');
  assert.equal(gg.commits[2].parents.length, 2);
});

test('compound subgraphs with subgraph-targeted edges lay out in strict non-overlapping hierarchy with orthogonal routing', () => {
  const arch = `flowchart TD
    subgraph Touch["业主触达层（大华统一入口）"]
      A["大华物业自有小程序 / App<br/>（业主统一入口与身份体系）"]
      B["大华专属 SaaS 租户定制小程序 / 标准 H5<br/>（自有 AppID / 品牌门面 / 一键免密拉起）"]
      A -->|跳转定制小程序 / 嵌入 H5（方案一）| B
    end
    subgraph Access["双模式接入层"]
      C["方案二：云云开放接口对接<br/>/api/open/v1/**（S2S 签名鉴权 + 脱敏主体）"]
      D["方案一（推荐）：SaaS 定制小程序 / H5 集成<br/>联合免密登录 (SSO) + 全功能开箱即用"]
    end
    subgraph SaaS["邺廷私享智慧会所 SaaS 平台（核心业务中台）"]
      S1["社群活动与课程场次中心"]
      S2["多租户 / 多项目隔离架构"]
      S3["Web 运营管理后台与数据看板"]
      S4["空间排期与预约规则引擎<br/>（独占型 / 并发限流 / 配额 / 冲突控制）"]
      S5["会所增值服务（餐饮点单 / 反馈）"]
      S6["动态通行码与核销签到中心"]
    end
    subgraph Hardware["现场硬件与外部协同"]
      H1["会所门口电子屏 + 门禁一体<br/>（外网直连云端，免小区本地服务器）"]
      H2["第三方 IoT 平台（如涂鸦）<br/>（按需云云接口协同）"]
    end
    A -->|后端或 IoT 转发调用（方案二）| C
    B --> D
    C --> SaaS
    D --> SaaS
    SaaS -->|外网加密长连 / 状态同步与核验开门| H1
    SaaS -.->|云云协议按需对接| H2`;

  const model = parseMermaidLight(arch);
  assert.ok(model && model.kind === 'flowchart');
  assert.equal(model.subgraphs.length, 4);
  assert.equal(model.nodes.length, 12);

  const sgTouch = model.subgraphs.find((s) => s.id === 'Touch')!;
  const sgAccess = model.subgraphs.find((s) => s.id === 'Access')!;
  const sgSaaS = model.subgraphs.find((s) => s.id === 'SaaS')!;
  const sgHardware = model.subgraphs.find((s) => s.id === 'Hardware')!;

  // Strict top-to-bottom vertical separation between all 4 architecture layers
  assert.ok(sgTouch.y + sgTouch.height < sgAccess.y, 'Touch must sit strictly above Access');
  assert.ok(sgAccess.y + sgAccess.height < sgSaaS.y, 'Access must sit strictly above SaaS');
  assert.ok(sgSaaS.y + sgSaaS.height < sgHardware.y, 'SaaS must sit strictly above Hardware');

  // Subgraph-level edges preserved intact with orthogonal waypoints
  const toSaaS = model.edges.filter((e) => e.to === 'SaaS' && e.toIsSubgraph);
  const fromSaaS = model.edges.filter((e) => e.from === 'SaaS' && e.fromIsSubgraph);
  assert.equal(toSaaS.length, 2);
  assert.equal(fromSaaS.length, 2);
  for (const e of model.edges) {
    assert.ok(e.waypoints && e.waypoints.length >= 2, 'every edge must have orthogonal waypoints');
  }

  // Zero orphaned closing parenthesis on any wrapped line
  for (const n of model.nodes) {
    for (const ln of n.lines) {
      assert.ok(!/^[)）]+$/.test(ln.trim()), `Node ${n.id} must not orphan closing paren: ${JSON.stringify(n.lines)}`);
    }
  }
});
