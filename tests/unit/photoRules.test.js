import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validatePhotoFile, applyPhotoOrder, reorderPhotoItems } from '../../src/features/media/domain/photoRules.js';

const limits = { maxPhotoBytes: 1024, maxPhotos: 2 };

describe('media/domain/photoRules', () => {
  it('validatePhotoFile 校验空文件、非图片类型与大小上限', () => {
    assert.throws(() => validatePhotoFile(null, limits), /图片文件为空/);
    assert.throws(() => validatePhotoFile({ size: 0 }, limits), /图片文件为空/);
    assert.throws(() => validatePhotoFile({ size: 10, type: 'video/mp4', name: 'a.mp4' }, limits), /不是图片文件/);
    assert.throws(() => validatePhotoFile({ size: 1025, type: 'image/jpeg' }, limits), /单张图片不能超过 1MB/);
    assert.doesNotThrow(() => validatePhotoFile({ size: 1024, type: 'image/png' }, limits));
    assert.doesNotThrow(() => validatePhotoFile({ size: 10, type: '', name: 'a.jpg' }, limits));
  });

  it('applyPhotoOrder 按保存顺序重排并保留未出现在顺序表中的记录', () => {
    const records = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    assert.equal(applyPhotoOrder(records, null), records);
    assert.equal(applyPhotoOrder(records, []), records);
    assert.deepEqual(applyPhotoOrder(records, ['Unknown']).map((r) => r.id), ['a', 'b', 'c', 'd']);
    assert.deepEqual(applyPhotoOrder(records, ['c', 'a', 'c', 5]).map((r) => r.id), ['c', 'a', 'b', 'd']);
    assert.deepEqual(records.map((r) => r.id), ['a', 'b', 'c', 'd']);
  });

  it('reorderPhotoItems 返回新数组：按目标顺序排列并追加缺失项、忽略未知 id', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const next = reorderPhotoItems(items, ['c', 'x', 'a']);
    assert.deepEqual(next.map((i) => i.id), ['c', 'a', 'b']);
    assert.deepEqual(items.map((i) => i.id), ['a', 'b', 'c']);
    assert.notEqual(next, items);
    assert.deepEqual(reorderPhotoItems(items, []).map((i) => i.id), ['a', 'b', 'c']);
  });
});
