import assert from 'node:assert/strict';
import { displayProviderName, displayRelayModelName } from '../src/views/aid/aimanage/providerCategory.ts';

assert.equal(displayProviderName('视觉 AID 官方中转站'), '官方中转');
assert.equal(displayProviderName('视觉·AID'), '官方中转');
assert.equal(displayProviderName('AID Tools'), 'AID Tools');
assert.equal(displayRelayModelName('AID 视频高清'), '视频高清');
assert.equal(displayRelayModelName('自定义高清视频模型'), '自定义高清视频模型');
