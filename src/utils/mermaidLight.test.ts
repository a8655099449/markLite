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
