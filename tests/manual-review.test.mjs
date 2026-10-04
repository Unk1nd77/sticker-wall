import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('final manual classics decisions are applied without losing archival definitions',async()=>{
 const read=async name=>JSON.parse(await readFile('public/'+name));
 const active=await read('catalog.json'),retired=await read('retired-catalog.json');
 const report=await read('curation-report.json');
 const batch=report.manualClassicsReview;
 assert.equal(batch.source,'review-decisions (3).json');
 assert.equal(batch.kept,11);assert.equal(batch.retired,446);
 const approved=active.filter(s=>s.manualReviewSource===batch.source);
 const rejected=retired.filter(s=>s.manualReviewSource===batch.source);
 assert.equal(approved.length,batch.kept);assert.equal(rejected.length,batch.retired);
 assert.ok(approved.every(s=>s.manualReviewDecision==='KEEP'));
 assert.ok(rejected.every(s=>s.retired&&s.manualReviewDecision==='REJECT'&&s.collectionId===''));
 const added=report.iconicExpansion?.added||0;
 assert.equal(active.length+retired.length,25025+added);
 assert.equal(active.filter(s=>!s.caseExcluded).length,batch.available+added);
});
