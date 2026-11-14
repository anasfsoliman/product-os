import test from 'node:test';
import assert from 'node:assert/strict';
import { prioritySorted } from '../lib/task-priority.ts';
test('priority display orders P1 first, preserves ties and does not mutate manual order', () => {
 const tasks = [{id:1,priority:''},{id:2,priority:'P3'},{id:3,priority:'P1'},{id:4,priority:'P2'},{id:5,priority:'P1'},{id:6,priority:'P10'}];
 assert.deepEqual(prioritySorted(tasks).map(t=>t.id),[3,5,4,2,6,1]);
 assert.deepEqual(tasks.map(t=>t.id),[1,2,3,4,5,6]);
});
test('supports mapped priorities and keeps unknown priorities last',()=>{
 assert.deepEqual(prioritySorted([{priority:'Other'},{priority:'Normal'},{priority:'Urgent'},{priority:'Minor'}],{High:'Urgent',Medium:'Normal',Low:'Minor'}).map(t=>t.priority),['Urgent','Normal','Minor','Other']);
});
