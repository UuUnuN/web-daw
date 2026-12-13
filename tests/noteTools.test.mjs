// Run with Node 22.18+ using node --test tests/noteTools.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { transform } from '../src/utils/noteTools.ts';

const note = (pitch, start = 0, length = 1) => Object.freeze({
  pitch, start, length, id: pitch + '-' + start, velocity: 90
});
const triad = [note(60), note(64), note(67)];
const pitches = notes => notes.map(n => n.pitch);
const arp = {kind:'arp', step:.25, direction:'bounce', gate:80};

test('chord generation respects protected pitches and MIDI range', () => {
  const tool = {kind:'chord', chord:'大三和弦'};
  assert.deepEqual(pitches(transform([note(60)],tool,[note(64)])), [60,67]);
  assert.deepEqual(pitches(transform([note(123)],tool)), [123,127]);
  assert.deepEqual(pitches(transform([note(60)],{...tool,chord:'小七和弦'})), [60,63,67,70]);
});
test('bounce and descending sequences respect gate and partial final step', () => {
  const out = transform(triad,arp);
  assert.deepEqual(pitches(out),[60,64,67,64]);
  assert.equal(out[0].length,.2);
  const down = transform(triad.concat(note(70,.6)),{...arp,direction:'down'});
  assert.deepEqual(pitches(down),[67,64,60,70]);
  assert.equal(down[2].start + down[2].length,.6);
  assert.equal(down[3].length,1);
});
test('arpeggiation rejects collisions and excessive output', () => {
  assert.throws(()=>transform(triad,arp,[note(64,.25)]),/重合/);
  assert.throws(()=>transform(triad,{...arp,step:.00001}),/过长/);
});
test('legato treats simultaneous notes as a group and keeps last length', () => {
  assert.deepEqual(transform(triad.concat(note(71,2)),{kind:'legato'}).map(n=>n.length),[2,2,2,1]);
});
test('reverse preserves offset and durations and is reversible', () => {
  const input = [note(61,3,.5),note(66,5,1)];
  const tool = {kind:'reverse'};
  const out = transform(input,tool);
  assert.deepEqual(out.map(n=>n.start),[5.5,3]);
  assert.deepEqual(transform(out,tool),input);
});
test('velocity curves follow time instead of note index', () => {
  const tool = {kind:'velocity',from:110,to:30};
  const out = transform([...triad,note(66,1),note(60,4)],tool);
  assert.deepEqual(out.map(n=>n.velocity),[110,110,110,90,30]);
  assert.equal(transform(triad,tool)[1].velocity,110);
});
