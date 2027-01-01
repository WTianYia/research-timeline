import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bucket} from '../app/convex.js'
import {selected} from '../app/convex-worker.js'

test('catalogue bucket names and evidence filters match the publisher', () => {
  assert.equal(bucket('pff00000000000000'), 'pf')
  assert.equal(bucket('qaf00000000000000'), 'qa3')
  const paper = ['pi', 'A Proximal algorithm', 'Doe', 2021, '期刊论文', '', '10.1111/abc', '', 2, 1, '', ['A1']]
  assert.ok(selected(paper, ['proximal','doe'], { year:'2021', method:'A1', tier:'relevant' }))
  assert.ok(!selected(paper, ['2022'], {}))
  assert.ok(!selected(paper, [], { method:'B1' }))
  assert.ok(!selected(paper, [], { tier:'4' }))
  paper[8] = 4
  assert.ok(!selected(paper, [], { tier:'relevant' }))
})
