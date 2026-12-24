import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSmartColumnProfiles,
  deleteTableColAt,
  deleteTableRowAt,
  insertTableColAt,
  insertTableRowAt,
  parseGfmTableRaw,
  serializeGfmTable,
  setTableColAlignment,
  updateTableCell,
} from './markdownTableModel';

test('parseGfmTableRaw and serializeGfmTable round-trip escaped pipes, inline code pipes, and <br> multi-line cells cleanly', () => {
  const raw = [
    '| 字段 | 类型 | 说明 |',
    '| :--- | :---: | :--- |',
    '| `projectId` | `Long \\| String` | 绑定项目 ID<br>启动时必传 |',
    '| `businessType` | `Integer / String` | 0-平铺 \\| 1-标准预约 |',
  ].join('\n');

  const model = parseGfmTableRaw(raw);
  assert.deepEqual(model.headers, ['字段', '类型', '说明']);
  assert.deepEqual(model.alignments, ['left', 'center', 'left']);
  assert.equal(model.rows[0][0], '`projectId`');
  assert.equal(model.rows[0][1], '`Long \\| String`');
  assert.equal(model.rows[0][2], '绑定项目 ID\n启动时必传');
  assert.equal(model.rows[1][2], '0-平铺 | 1-标准预约');

  // Edit cell with bare pipe and multiline newline -> safely serialized
  const edited = updateTableCell(
    model,
    0,
    2,
    '绑定项目 ID\n支持 A | B 两种模式'
  );
  const serialized = serializeGfmTable(edited);
  assert.ok(
    serialized.includes('绑定项目 ID<br>支持 A \\| B 两种模式'),
    `Expected <br> and escaped pipe in serialized output:\n${serialized}`
  );

  const reparsed = parseGfmTableRaw(serialized);
  assert.equal(reparsed.rows[0][2], '绑定项目 ID\n支持 A | B 两种模式');
});

test('row, column, and alignment mutators preserve rectangular GFM integrity', () => {
  const initial = parseGfmTableRaw(
    '| 字段 | 说明 |\n| :--- | :--- |\n| `spaceId` | 空间 ID |'
  );

  const { model: withRow, insertedRowIndex } = insertTableRowAt(initial, 0, 'below');
  assert.equal(insertedRowIndex, 1);
  assert.equal(withRow.rows.length, 2);
  assert.deepEqual(withRow.rows[1], ['', '']);

  const { model: withCol, insertedColIndex } = insertTableColAt(
    withRow,
    0,
    'right',
    '类型'
  );
  assert.equal(insertedColIndex, 1);
  assert.deepEqual(withCol.headers, ['字段', '类型', '说明']);
  assert.equal(withCol.rows[0].length, 3);

  const aligned = setTableColAlignment(withCol, 1, 'center');
  assert.equal(aligned.alignments[1], 'center');
  assert.ok(serializeGfmTable(aligned).includes(':---:'));

  const { model: colDeleted } = deleteTableColAt(aligned, 1);
  assert.deepEqual(colDeleted.headers, ['字段', '说明']);

  const { model: rowDeleted } = deleteTableRowAt(colDeleted, 1);
  assert.equal(rowDeleted.rows.length, 1);
  assert.equal(rowDeleted.rows[0][0], '`spaceId`');
});

test('computeSmartColumnProfiles marks short identifier/type columns compact nowrap and description columns prose', () => {
  const apiTable = parseGfmTableRaw(
    [
      '| 字段 | 类型 | 说明 |',
      '| --- | --- | --- |',
      '| `projectId` | `Long / String` | 绑定项目 ID |',
      '| `faceRecognition` | `Integer / String` | 空间业务类型（0 为平铺/并发空间模式，会触发满员状态二次查询；1 为标准预约模式） |',
    ].join('\n')
  );

  const profiles = computeSmartColumnProfiles(apiTable);
  assert.equal(profiles[0].kind, 'compact');
  assert.equal(profiles[0].nowrap, true);
  assert.equal(profiles[1].kind, 'compact');
  assert.equal(profiles[1].nowrap, true);
  assert.equal(profiles[2].kind, 'prose');
  assert.equal(profiles[2].nowrap, false);
});
