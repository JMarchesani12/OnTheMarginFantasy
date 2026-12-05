import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,settle,nodes,text} from './helpers/leagueContextHarness.ts';

async function renderTransaction(changes:any={}) {
 const h=fixture();
 const transaction={id:1,leagueId:10,weekId:100,weekNumber:3,type:'FREE_AGENT',status:'PENDING_APPLY',
  createdAt:'2026-12-01',memberFromId:11,memberToId:null,fromTeamIds:[1],toTeamIds:[2],...changes};
 const Panel=h.load('src/components/League/PendingTransactionsPanel.tsx',{
  '../../api/transaction':{getPendingTradesAndAddDrop:async()=>[transaction]},
 }).default;
 const props={leagueId:10,isCurrent:()=>true,members:[{id:11,teamName:'My squad'},{id:12,teamName:'Other squad'}],teamNameLookup:{1:'Dropped team',2:'Added team'}};
 h.render(Panel,props);await settle();h.render(Panel,props);
 return {h,article:nodes(h.tree).find(n=>n.type==='article')};
}

test('free agent requests show Add/Drop, the owner and explicit adding/dropping directions',async()=>{
 const {h,article}=await renderTransaction();
 assert.match(text(article),/Add\/Drop/);assert.match(text(article),/My squad/);
 const sections=nodes(article).filter(n=>n.props?.className==='trade-requests__teams-section');
 assert.match(text(sections.find(n=>text(n).includes('Dropping'))),/Dropped team/);
 assert.match(text(sections.find(n=>text(n).includes('Adding'))),/Added team/);
 assert.doesNotMatch(text(article),/Unassigned|From Member|To Member/);
 h.dispose();
});

test('trades identify both owners and what each sends',async()=>{
 const {h,article}=await renderTransaction({type:'TRADE',memberToId:12});
 assert.match(text(article),/Trade/);
 const sections=nodes(article).filter(n=>n.props?.className==='trade-requests__teams-section');
 assert.match(text(sections[0]),/My squad.*Sends.*Dropped team/);
 assert.match(text(sections[1]),/Other squad.*Sends.*Added team/);
 assert.doesNotMatch(text(article),/Dropping|Adding/);
 h.dispose();
});

test('add-only and drop-only requests show None for the unused direction',async()=>{
 for(const [changes,emptyLabel] of [[{fromTeamIds:[]},'Dropping'],[{toTeamIds:[]},'Adding']] as const){
  const {h,article}=await renderTransaction(changes);
  const section=nodes(article).find(n=>n.props?.className==='trade-requests__teams-section'&&text(n).includes(emptyLabel));
  assert.match(text(section),/None/);assert.match(text(article),/Add\/Drop/);h.dispose();
 }
});
